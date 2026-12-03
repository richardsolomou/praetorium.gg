import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { rosters } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { normalisedRosterWriter, productionRosterReader } from './productionRosterSsh'

describe.skipIf(!process.env.DATABASE_URL)('the production roster scripts', () => {
  const revision = { definitions: 'abc', points: 'def' }
  const picks = [{ entryId: 'squad', spreads: { troopers: { rifle: 4, gunner: 1 } } }]
  const rewritten = [{ entryId: 'squad', spreads: { troopers: { rifle: 3, gunner: 1 } } }]
  const fields = { catalogueId: 'cat', detachmentIds: ['detachment'], borrowedDetachmentId: null }
  const row = {
    id: 'roster',
    userId: 'owner',
    name: 'Mine',
    catalogueId: 'cat',
    detachmentId: '["detachment"]',
    limit: 2000,
    picks: JSON.stringify(picks),
    tags: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    visibility: 'private',
    source: 'editable',
    createdAt: 1n,
    updatedAt: 10n,
    locked: false,
    unitCount: 1,
  }
  const request = { id: 'roster', updatedAt: 10, expected: { ...fields, picks }, write: { ...fields, picks: rewritten }, unitCount: 1 }
  let fresh: Awaited<ReturnType<typeof freshDatabase>>

  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh.close())
  beforeEach(() => fresh.database.delete(rosters))

  const stored = async () => (await fresh.database.select().from(rosters).where(eq(rosters.id, 'roster')))[0]

  /** Runs a script as it runs in the production web container, with its catalogue revision. */
  async function run(program: string, input = '', catalogueRevision: object = revision) {
    const directory = await mkdtemp(path.join(tmpdir(), 'roster-writer-'))
    await writeFile(path.join(directory, 'revision.json'), JSON.stringify(catalogueRevision))
    try {
      return await new Promise<{ stdout: string; stderr: string }>((resolve) => {
        const running = execFile(
          process.execPath,
          ['-e', program],
          { env: { ...process.env, DATABASE_URL: fresh.url, CATALOGUE_DIR: directory, APP_URL: 'https://praetorium.gg' } },
          (_, stdout, stderr) => resolve({ stdout, stderr }),
        )
        running.stdin!.end(input)
      })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
  const write = async (catalogueRevision?: object) => {
    const { stdout, stderr } = await run(normalisedRosterWriter, JSON.stringify({ revision, rosters: [request] }), catalogueRevision)
    return {
      outcomes: stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      stderr: stderr.trim(),
    }
  }

  it('reads every roster as the snapshot shape', async () => {
    await fresh.database.insert(rosters).values(row)
    const snapshot = JSON.parse((await run(productionRosterReader)).stdout)
    expect(snapshot.rosters).toEqual([
      expect.objectContaining({ id: 'roster', detachmentIds: ['detachment'], picks, createdAt: 1, updatedAt: 10 }),
    ])
  })

  it('writes the rewrite one millisecond after the version it read', async () => {
    await fresh.database.insert(rosters).values(row)
    expect((await write()).outcomes).toEqual([{ id: 'roster', outcome: 'written', reason: null }])
    expect([JSON.parse((await stored())!.picks), (await stored())!.updatedAt]).toEqual([rewritten, 11n])
  })

  it('keeps every other saved field of the roster', async () => {
    await fresh.database.insert(rosters).values(row)
    await write()
    expect(await stored()).toMatchObject({ name: 'Mine', userId: 'owner', detachmentId: '["detachment"]', visibility: 'private' })
  })

  it('reports a roster that already holds the rewrite as current', async () => {
    await fresh.database.insert(rosters).values({ ...row, picks: JSON.stringify(rewritten), updatedAt: 11n })
    expect((await write()).outcomes[0]?.outcome).toBe('current')
  })

  it('skips a roster the player edited since the snapshot', async () => {
    await fresh.database.insert(rosters).values({ ...row, updatedAt: 12n })
    expect((await write()).outcomes[0]).toEqual({ id: 'roster', outcome: 'skipped', reason: 'changed since the snapshot' })
  })

  it('skips a locked roster', async () => {
    await fresh.database.insert(rosters).values({ ...row, locked: true })
    expect((await write()).outcomes[0]?.reason).toBe('locked')
  })

  it('skips a deleted roster', async () => {
    expect((await write()).outcomes[0]?.reason).toBe('deleted')
  })

  it('writes nothing when production runs another catalogue revision', async () => {
    await fresh.database.insert(rosters).values(row)
    const { outcomes, stderr } = await write({ definitions: 'other' })
    expect([outcomes.length, stderr, (await stored())!.updatedAt]).toEqual([
      0,
      'Production catalogue revision differs from the one these rewrites were checked against',
      10n,
    ])
  })
})

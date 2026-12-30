import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { eq, inArray } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import type { Roster } from '../src/core/battle'
import { account as authAccount, user } from '../src/db/authSchema'
import { freshDatabase } from '../src/db/testDatabase'
import { AccountRepository } from '../src/server/accountRepository'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { isEntryPoint } from './lib/entryPoint'
import { PREVIEW_ACCOUNTS, PREVIEW_EMAIL, seedPreview } from './seedPreview'

it('is the entry point when run through a symlink', () => {
  const directory = mkdtempSync('/tmp/praetorium-seed-entry-')
  const script = path.join(import.meta.dirname, 'seedPreview.ts')
  const entry = path.join(directory, 'seed.ts')
  symlinkSync(script, entry)
  const [, run] = process.argv
  try {
    process.argv[1] = entry
    expect(isEntryPoint(pathToFileURL(script).href)).toBe(true)
  } finally {
    process.argv[1] = run!
    rmSync(directory, { recursive: true })
  }
})

it('refuses to seed without the preview flag', async () => {
  vi.stubEnv('PRAETORIUM_SEED_PREVIEW', 'false')
  try {
    await expect(seedPreview()).rejects.toThrow('Refusing to seed a database without the preview flag')
  } finally {
    vi.unstubAllEnvs()
  }
})

/** A sealable army per seeded roster, so the seed runs without a catalogue: one unit, its Warlord. */
const snapshots = new Map(
  PREVIEW_ACCOUNTS.flatMap((account) =>
    account.rosters.map((saved) => {
      const snapshot: Roster = {
        id: saved.id,
        name: saved.name,
        text: `${saved.limit} pts`,
        built: {
          catalogueId: saved.catalogueId,
          revision: 'preview-test',
          limit: saved.limit,
          detachment: null,
          disposition: saved.disposition,
          units: [
            {
              key: `${saved.id}-character`,
              name: `${saved.name} character`,
              points: 100,
              models: 1,
              group: 'character',
              warlord: true,
              warlordEligible: true,
            },
          ],
        },
      }
      return [saved.id, snapshot] as const
    }),
  ),
)

it.skipIf(!process.env.DATABASE_URL)('seeds an empty database, then finds everything on a second run', { timeout: 180_000 }, async () => {
  const fresh = await freshDatabase()
  try {
    vi.stubEnv('DATABASE_URL', fresh.url)
    vi.stubEnv('APP_URL', 'http://127.0.0.1:8799')
    vi.stubEnv('AUTH_SECRET', 'praetorium-disposable-preview-secret')
    vi.stubEnv('AUTH_RATE_LIMIT', 'off')
    vi.stubEnv('PRAETORIUM_SEED_PREVIEW', 'true')
    await seedPreview(snapshots)
    await seedPreview(snapshots)
    const { database } = fresh
    const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))
    const [preview] = await database.select({ id: user.id, role: user.role }).from(user).where(eq(user.email, PREVIEW_EMAIL))
    if (!preview) throw new Error('Preview account missing')
    expect(preview.role).toBe('admin')
    expect((await repository.adminUsers({ query: PREVIEW_EMAIL })).users.find((row) => row.id === preview.id)?.rosterCount).toBe(41)
    expect((await repository.sealedEventByToken('preview-group-game-doubles', preview.id))?.entries).toHaveLength(4)
    expect((await repository.battleByToken('preview-group-league-battle'))?.players).toHaveLength(2)
    const practice = ['practice-opponent-1', 'practice-opponent-2', 'practice-opponent-3']
    expect(await database.select({ userId: authAccount.userId }).from(authAccount).where(inArray(authAccount.userId, practice))).toEqual([])
  } finally {
    vi.unstubAllEnvs()
    await fresh.close()
  }
})

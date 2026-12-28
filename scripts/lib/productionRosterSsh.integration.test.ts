import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rosters } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { productionRosterReader } from './productionRosterSsh'

describe.skipIf(!process.env.DATABASE_URL)('the production roster script', () => {
  const picks = [{ entryId: 'squad', spreads: { troopers: { rifle: 4, gunner: 1 } } }]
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
  let fresh: Awaited<ReturnType<typeof freshDatabase>>

  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh.close())

  it('reads every roster as the snapshot shape', async () => {
    await fresh.database.insert(rosters).values(row)
    const { stdout } = await promisify(execFile)(process.execPath, ['-e', productionRosterReader], {
      env: { ...process.env, DATABASE_URL: fresh.url, APP_URL: 'https://praetorium.gg' },
    })
    const snapshot = JSON.parse(stdout)
    expect(snapshot.rosters).toEqual([
      expect.objectContaining({ id: 'roster', detachmentIds: ['detachment'], picks, source: 'editable', createdAt: 1, updatedAt: 10 }),
    ])
  })
})

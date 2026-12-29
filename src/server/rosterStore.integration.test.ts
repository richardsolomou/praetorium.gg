import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Signals } from './product/runtime'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { AccountRepository } from './accountRepository'
import { RosterService } from './services/rosterService'
import { type FrozenPick, frozenPickKey, servedFrozenPick } from '../core/frozenPicks'
import type { RosterPick } from '../core/roster'
import { picksAfterSetupChange } from '../core/rosterSetup'
import { callProduct } from './product/dispatch'
import { LOCKED_ROSTER_MESSAGE } from '../core/rosterLock'
import { eq, sql } from 'drizzle-orm'
import { rosterPrices, rosters } from '../db/schema'
import { pricingFingerprint } from './pricingFingerprint'
import { rosterFromRow } from './rosterPersistence'
import { rosterSave } from './rosterSave.fixtures'
import { seedAccounts } from './service.fixtures'
import { encodeSimulatorState, simulatorPairing } from '../contracts/simulatorState'

describe.skipIf(!process.env.DATABASE_URL)('roster store', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let store: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    store = new ProductOperator(fresh.database)
  })
  afterAll(() => fresh?.close())

  /** The lists Discover answers, public ones on any book unless `changed` says otherwise. */
  const discover = (changed: Partial<Parameters<ProductOperator['discoverRosters']>[0]> = {}) =>
    store.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before: null,
      limit: 50,
      ...changed,
    })

  /** A device's queued save of a list, written against `expectedVersion`, from an editor that read `expectedRevision`. */
  const syncSave = (row: object, expectedVersion: number | null, expectedRevision?: string | null) =>
    store.syncRoster({
      row: JSON.stringify(row),
      operationId: randomUUID(),
      fingerprint: 'b'.repeat(64),
      expectedVersion,
      deleted: false,
      ...(expectedRevision === undefined ? {} : { expectedRevision }),
    })

  it('counts a list summary from the picks of its latest save', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const input = rosterSave({ id, userId, picks: '[{"entryId":"a"}]' })
    await store.saveRoster(input)
    await store.saveRoster({ ...input, picks: '[{"entryId":"a"},{"entryId":"b"},{"entryId":"c","attachedTo":0}]', now: input.now + 1 })
    expect((await store.rosterSummariesByUser(userId))[0]?.unitCount).toBe(2)
  })

  it('knows a revision that moved no points mark as an earlier one, so a rollback to it stores nothing', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const now = Date.now()
    await store.saveRoster(rosterSave({ id, userId, now }))
    const mark = (points: number) => ({ rosterId: id, userId, revision: `prices-${points}`, updatedAt: now, points })
    const [unmoved, corrected] = [randomUUID(), randomUUID()]
    await store.replaceRosterPointsMarks(unmoved, [])
    await store.replaceRosterPointsMarks(corrected, [mark(1_010)])
    const rolledBack = await store.replaceRosterPointsMarks(unmoved, [mark(1_000)])
    expect([rolledBack, await store.replaceRosterPointsMarks(corrected, [mark(1_010)])]).toEqual([[], [mark(1_010)]])
  })

  it('keeps roster writes atomic and owned', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const input = rosterSave({ id, userId })
    expect((await store.saveRoster(input))?.outcome).toBe('inserted')
    expect((await store.roster(id))?.userId).toBe(userId)
    expect(await store.homeRostersByUser(userId)).toMatchObject({ count: 1, rows: [{ id }] })
    expect(await store.saveRoster({ ...input, userId: 'other', name: 'stolen' })).toBeNull()
    expect((await store.roster(id))?.name).toBe('Proof roster')
    expect((await store.saveRoster({ ...input, name: 'Updated', now: input.now + 1 }))?.outcome).toBe('updated')
    expect(await store.publicRostersByUser(userId, 10)).toEqual([])
    expect(await store.setRosterVisibility(id, 'other', 'public', input.now + 2)).toBe(false)
    expect(await store.setRosterVisibility(id, userId, 'public', input.now + 2)).toBe(true)
    expect((await store.publicRostersByUser(userId, 10)).map((row) => row.id)).toEqual([id])
    await store.deleteRoster(id, 'other')
    expect(await store.roster(id)).toBeTruthy()
    await store.deleteRoster(id, userId)
    expect(await store.roster(id)).toBeUndefined()
  })

  it('deletes the army summary of a roster made private or deleted, and keeps a racing write from bringing it back', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const now = Date.now()
    await store.saveRoster(rosterSave({ id, userId, catalogueId: 'old~catalogue-proof', visibility: 'public', now }))
    const row = {
      key: id,
      userId,
      battleId: null,
      fingerprint: 'priced',
      catalogueId: 'old~catalogue-proof',
      points: 0,
      problem: null,
      fielded: [],
    }
    const stored = async () => (await store.armySummaries([{ key: id, userId }])).length
    await store.storeArmySummaries([row])
    expect(await stored()).toBe(1)
    await store.setRosterVisibility(id, userId, 'private', now + 1)
    await store.storeArmySummaries([row])
    expect(await stored()).toBe(0)
    await store.setRosterVisibility(id, userId, 'public', now + 2)
    await store.storeArmySummaries([row])
    expect(await stored()).toBe(1)
    await store.deleteRoster(id, userId)
    await store.storeArmySummaries([row])
    expect(await stored()).toBe(0)
  })

  it('lists a roster for discovery only while its owner keeps it public', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const catalogueId = `catalogue-${randomUUID()}`
    const now = Date.now()
    const discovered = async () => (await discover({ catalogueIds: [catalogueId] })).rows.map((row) => row.id)
    const input = rosterSave({ id, userId, catalogueId, now })
    await store.saveRoster(input)
    expect(await discovered()).toEqual([])
    await store.setRosterVisibility(id, userId, 'unlisted', now + 1)
    expect(await discovered()).toEqual([])
    await store.setRosterVisibility(id, userId, 'public', now + 2)
    expect(await discovered()).toEqual([id])
    await store.setRosterVisibility(id, userId, 'private', now + 3)
    expect(await discovered()).toEqual([])
    await store.setRosterVisibility(id, userId, 'public', now + 4)
    await store.deleteRoster(id, userId)
    expect(await discovered()).toEqual([])
  })

  it('walks the same rosters in the same order as discovery, and leaves out one unshared or deleted meanwhile', async () => {
    const now = Date.now()
    const save = async (name: string, visibility: 'public' | 'unlisted' | 'private', at: number, picks: unknown[] = []) => {
      const id = randomUUID()
      const userId = randomUUID()
      await store.saveRoster(
        rosterSave({
          id,
          userId,
          name,
          catalogueId: 'walked',
          picks: JSON.stringify(picks),
          visibility,
          customUnits: true,
          now: at,
        }),
      )
      return { id, userId }
    }
    const first = await save('Bravo', 'public', now + 10_000)
    const second = await save('Alpha', 'public', now + 7_000)
    const last = await save('Zulu', 'public', now + 5_000)
    const kept = [
      await save('Hidden', 'private', now + 9_000),
      await save('Linked', 'unlisted', now + 9_000),
      await save('Custom', 'public', now + 9_000, [{ entryId: 'captain', custom: { abilities: [{ name: 'Champion', description: '' }] } }]),
    ]
    const discovered = await discover()
    const listed = await store.discoverableRosterVersions()
    const ids = listed.map((row) => row.id)
    expect(ids.slice(0, 50)).toEqual(discovered.rows.map((row) => row.id))
    expect(ids.slice(0, 3)).toEqual([first.id, second.id, last.id])
    const read = async () => (await store.discoverableRostersByIds([first, last, second, ...kept].map(({ id }) => id))).map((row) => row.id)
    expect(await read()).toEqual([first.id, last.id, second.id])
    // A release's translations rewrite a roster's picks at the same `updatedAt`.
    await fresh.database.update(rosters).set({ picks: '[]' }).where(eq(rosters.id, last.id))
    const versions = new Map((await store.discoverableRosterVersions()).map((row) => [row.id, row.version]))
    const moved = listed.filter((row) => versions.get(row.id) !== row.version).map((row) => row.id)
    expect(moved).toEqual([last.id])
    await store.setRosterVisibility(first.id, first.userId, 'private', now + 20_000)
    await store.deleteRoster(second.id, second.userId)
    expect(await read()).toEqual([last.id])
  })

  it('keeps a public list with a custom unit out of discovery and its counts until its customisation is gone', async () => {
    const id = randomUUID()
    const userId = randomUUID()
    const catalogueId = `catalogue-${randomUUID()}`
    const now = Date.now()
    const discovered = async () => {
      const { rows, groups } = await discover({ catalogueIds: [catalogueId], tally: true })
      const counted = (groups ?? []).filter((group) => group.catalogueId === catalogueId).reduce((sum, group) => sum + group.count, 0)
      return { rows: rows.map((row) => row.id), counted }
    }
    const save = (picks: unknown[], at: number) =>
      store.saveRoster(
        rosterSave({ id, userId, catalogueId, picks: JSON.stringify(picks), visibility: 'public', customUnits: true, now: at }),
      )
    await save([{ entryId: 'squad' }, { entryId: 'captain', custom: { abilities: [{ name: 'Champion', description: '' }] } }], now)
    expect(await discovered()).toEqual({ rows: [], counted: 0 })
    // A customisation that changes nothing is no custom unit.
    await save([{ entryId: 'squad' }, { entryId: 'captain', custom: { points: 0, units: { captain: {} } } }], now + 1)
    expect(await discovered()).toEqual({ rows: [id], counted: 1 })
    await save([{ entryId: 'squad', custom: { points: 5 } }], now + 2)
    expect(await discovered()).toEqual({ rows: [], counted: 0 })
    // As a list an agent customised before the column existed, which the migration that adds it marks.
    await fresh.database.update(rosters).set({ hasCustomUnits: null }).where(eq(rosters.id, id))
    expect(await discovered()).toEqual({ rows: [id], counted: 1 })
    const migration = await readFile('drizzle/0018_roster_custom_units.sql', 'utf8')
    for (const statement of migration.split('--> statement-breakpoint').filter((part) => part.includes('UPDATE')))
      await fresh.database.execute(sql.raw(statement))
    expect(await discovered()).toEqual({ rows: [], counted: 0 })
  })

  /** One player's lists on a catalogue of their own, saved at `now`, and the stored prices to write for them. */
  const pricedLists = () => {
    const userId = randomUUID()
    const catalogueId = `catalogue-${randomUUID()}`
    const now = Date.now()
    // What each saved list prices from, which a stored price must carry to be kept.
    const inputs = new Map<string, string>()
    const save = async (id: string, at = now, rest: { limit?: number; pointsBudget?: number; visibility?: 'public' | 'private' } = {}) => {
      await store.saveRoster(
        rosterSave({
          id,
          userId,
          name: id,
          catalogueId,
          limit: rest.limit ?? 1_000,
          pointsBudget: rest.pointsBudget,
          visibility: rest.visibility ?? 'public',
          now: at,
        }),
      )
      inputs.set(id, pricingFingerprint(rosterFromRow((await store.roster(id))!), null))
      return id
    }
    const price = (rosterId: string, points: number | null, revision = 'current') => ({
      rosterId,
      userId,
      updatedAt: now,
      catalogueId,
      input: inputs.get(rosterId) ?? 'never saved',
      revision,
      points,
      problem: null,
    })
    return { userId, catalogueId, now, save, price }
  }

  it('leaves a public list out of the points range only by a stored price at its version under its catalogue revision', async () => {
    const { catalogueId, now, save, price } = pricedLists()
    const suffix = randomUUID()
    const named = (name: string) => `${name}-${suffix}`
    for (const name of ['short', 'floor', 'ceiling', 'over', 'unpriceable', 'budget', 'stale', 'unpriced', 'resaved', 'repicked'].map(
      named,
    ))
      await save(name, now, name === named('budget') ? { limit: 2_000, pointsBudget: 1_500 } : {})
    await store.storeRosterPrices([
      price(named('short'), 899),
      price(named('floor'), 900),
      price(named('ceiling'), 1_100),
      price(named('over'), 1_101),
      price(named('unpriceable'), null),
      // In range of its 2,000-point size, but not of the 1,500 points it may spend.
      price(named('budget'), 2_000),
      price(named('stale'), 10, 'earlier'),
      price(named('resaved'), 10),
      price(named('repicked'), 10),
    ])
    await save(named('resaved'), now + 1)
    // A release without this table rewrites a roster's picks at the same version, as its translations do.
    await fresh.database
      .update(rosters)
      .set({ picks: JSON.stringify([{ entryId: 'translated-entry' }]) })
      .where(eq(rosters.id, named('repicked')))
    const discovered = async (inPointsRangeUnder?: Record<string, string>) =>
      (await discover({ catalogueIds: [catalogueId], inPointsRangeUnder })).rows.map((row) => row.id).sort()
    expect(await discovered({ [catalogueId]: 'current' })).toEqual(
      ['ceiling', 'floor', 'repicked', 'resaved', 'stale', 'unpriced'].map(named).sort(),
    )
    expect(await discovered({})).toHaveLength(10)
    expect(await discovered()).toHaveLength(10)
  })

  it("reads a stored price only at its roster's version, and a private roster's only for its owner", async () => {
    const { userId, now, save, price } = pricedLists()
    const [open, hidden, resaved] = await Promise.all([
      save(randomUUID()),
      save(randomUUID(), now, { visibility: 'private' }),
      save(randomUUID()),
    ])
    await store.storeRosterPrices([price(open, 1_000), price(hidden, 1_000), price(resaved, 1_000)])
    await save(resaved, now + 1)
    const read = async (viewerId: string | null) =>
      (await store.rosterPrices({ ids: [open, hidden, resaved], viewerId })).map((row) => row.rosterId).sort()
    expect(await read(null)).toEqual([open])
    expect(await read(randomUUID())).toEqual([open])
    expect(await read(userId)).toEqual([open, hidden].sort())
  })

  it("stores no price for another player's roster, other picks, or a deleted roster, and deletes a roster's price with it", async () => {
    const { save, price } = pricedLists()
    const id = await save(randomUUID())
    const kept = async () => (await fresh.database.select().from(rosterPrices).where(eq(rosterPrices.rosterId, id))).length
    await store.storeRosterPrices([{ ...price(id, 1_000), userId: randomUUID() }])
    expect(await kept()).toBe(0)
    // As a price of the picks before keepRosterTranslations rewrote them at the same version would arrive.
    await store.storeRosterPrices([{ ...price(id, 1_000), input: 'picks before their translations' }])
    expect(await kept()).toBe(0)
    await store.storeRosterPrices([price(id, 1_000)])
    expect(await kept()).toBe(1)
    await store.deleteRoster(id, price(id, 0).userId)
    expect(await kept()).toBe(0)
    await store.storeRosterPrices([price(id, 1_000)])
    expect(await kept()).toBe(0)
  })

  it('deletes only the stored prices whose roster is gone', async () => {
    const { save, price } = pricedLists()
    const id = await save(randomUUID())
    const orphan = randomUUID()
    await store.storeRosterPrices([price(id, 1_000)])
    // As a release without this table's cleanup leaves a row when it deletes the roster.
    await fresh.database.insert(rosterPrices).values({ ...price(orphan, 1_000), updatedAt: 1n })
    const held = async (rosterId: string) =>
      (await fresh.database.select().from(rosterPrices).where(eq(rosterPrices.rosterId, rosterId))).length
    expect(await store.deleteOrphanRosterPrices()).toBeGreaterThanOrEqual(1)
    expect([await held(id), await held(orphan)]).toEqual([1, 0])
  })

  it('walks the rosters whose stored price is missing, moved, or on a catalogue the revisions no longer name', async () => {
    const { catalogueId, save, price } = pricedLists()
    // Sorted after every other test's roster, so one walk from the prefix reads only these.
    const prefix = `zzzz-${randomUUID()}`
    const named = (name: string) => `${prefix}-${name}`
    for (const name of ['current', 'missing', 'moved', 'folded']) await save(named(name))
    await store.storeRosterPrices([
      price(named('current'), 1_000),
      price(named('moved'), 1_000, 'older'),
      { ...price(named('folded'), 1_000), catalogueId: 'folded-book' },
    ])
    const walked = await store.unpricedRosters({ revisions: { [catalogueId]: 'current' }, publicOnly: true, after: prefix, limit: 100 })
    // Walked in ID order.
    expect(walked.rows.map((row) => row.id)).toEqual(['folded', 'missing', 'moved'].map(named))
  })

  /** One player's lists, each in `baseRosterId`'s variant group, saved `at` milliseconds after `now`. */
  const variants =
    (userId: string, now: number) =>
    (id: string, baseRosterId: string | null = null, at = 0) =>
      rosterSave({ id, userId, baseRosterId, now: now + at })

  it('keeps roster variants in one flat group owned by one player', async () => {
    const userId = randomUUID()
    const [base, variant, nested, stolen] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const now = Date.now()
    const input = variants(userId, now)
    await store.saveRoster(input(base, null, 1))
    await store.saveRoster(input(variant, base, 2))
    expect((await store.saveRoster(input(nested, variant, 3)))?.outcome).toBe('inserted')
    expect((await store.roster(nested))?.baseRosterId).toBe(base)
    expect(await store.saveRoster({ ...input(stolen, base), userId: 'other' })).toBeNull()
    expect(await store.roster(stolen)).toBeUndefined()
    await store.saveRoster({ ...input(variant, null, 4), name: 'Renamed' })
    expect((await store.rosterSummariesByUser(userId)).find((row) => row.id === variant)?.baseRosterId).toBe(base)
    expect((await store.rosterGroupByUser(userId, base)).map((row) => row.id)).toEqual([base, variant, nested])
    expect(await store.rosterGroupByUser('other', base)).toEqual([])
    expect((await store.rostersByIds(userId, [nested, base, randomUUID()])).map((row) => row.id)).toEqual([nested, base])
    expect(await store.rostersByIds('other', [base])).toEqual([])
  })

  it('hands a variant group to its oldest remaining list when its base splits off', async () => {
    const userId = randomUUID()
    const [base, first, second] = [randomUUID(), randomUUID(), randomUUID()]
    const now = Date.now()
    const input = variants(userId, now)
    await store.saveRoster(input(base, null, 1))
    await store.saveRoster(input(first, base, 2))
    await store.saveRoster(input(second, base, 3))
    expect(await store.splitRosterVariant(base, 'other', now + 4)).toBe(false)
    expect(await store.splitRosterVariant(base, userId, now + 4)).toBe(true)
    expect((await store.rosterGroupByUser(userId, base)).map((row) => row.id)).toEqual([base])
    expect((await store.rosterGroupByUser(userId, first)).map((row) => row.id)).toEqual([first, second])
    expect(await store.splitRosterVariant(second, userId, now + 5)).toBe(true)
    expect((await store.roster(second))?.baseRosterId).toBeNull()
    expect((await store.rosterGroupByUser(userId, first)).map((row) => row.id)).toEqual([first])
  })

  it('keeps a variant group open to its owner after its base is deleted', async () => {
    const userId = randomUUID()
    const [base, variant, joined, stolen] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const now = Date.now()
    const input = variants(userId, now)
    await store.saveRoster(input(base, null, 1))
    await store.saveRoster(input(variant, base, 2))
    await store.deleteRoster(base, userId)
    expect((await store.saveRoster(input(joined, base, 3)))?.outcome).toBe('inserted')
    expect((await store.rosterGroupByUser(userId, base)).map((row) => row.id)).toEqual([variant, joined])
    expect(await store.saveRoster({ ...input(stolen, base), userId: 'other' })).toBeNull()
  })

  describe('versions', () => {
    const session = (id: string, startedAt: number, at = startedAt) => ({ id, startedAt, at })
    const history = async (rosterId: string, userId: string) =>
      (await store.rosterRevisions(rosterId, userId))!.revisions.map((row) => ({ kind: row.kind, name: JSON.parse(row.content).name }))

    it('keeps one version a session, and starts another for another session or after it sits idle', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const input = rosterSave({ userId, name: 'First', now })
      await store.saveRoster({ ...input, session: session('a', now) })
      await store.saveRoster({ ...input, name: 'First edit', session: session('a', now, now + 1_000), now: now + 1_000 })
      expect(await history(input.id, userId)).toEqual([{ kind: 'edit', name: 'First edit' }])
      await store.saveRoster({ ...input, name: 'Second', session: session('b', now + 2_000), now: now + 2_000 })
      const idle = now + 2_000 + 31 * 60 * 1_000
      await store.saveRoster({ ...input, name: 'Third', session: session('b', now + 2_000, idle), now: idle })
      expect(await history(input.id, userId)).toEqual([
        { kind: 'edit', name: 'Third' },
        { kind: 'edit', name: 'Second' },
        { kind: 'edit', name: 'First edit' },
      ])
    })

    it('takes the next save of a session whose answer was lost, and refuses another session on the version it read', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const input = rosterSave({ userId, name: 'First', now })
      await store.saveRoster({ ...input, session: session('a', now) })
      const opened = await store.headRosterRevision(input.id, userId)
      await store.saveRoster({ ...input, name: 'Second', expectedRevision: opened, session: session('b', now + 1), now: now + 1 })
      // The editor never heard back, so it still sends the version it opened.
      const retried = { ...input, name: 'Third', expectedRevision: opened, session: session('b', now + 1, now + 2), now: now + 2 }
      expect((await store.saveRoster(retried))?.outcome).toBe('updated')
      const other = { ...input, name: 'Other', expectedRevision: opened, session: session('c', now + 3), now: now + 3 }
      expect((await store.saveRoster(other))?.outcome).toBe('stale')
      expect((await store.roster(input.id))?.name).toBe('Third')
    })

    it('restores a version in one write, keeps the sharing and the list as it was, and refuses a stale editor', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const input = rosterSave({ userId, name: 'First', now })
      await store.saveRoster({ ...input, session: session('a', now) })
      const read = (await store.roster(input.id))!.updatedAt
      await store.saveRoster({ ...input, name: 'Second', session: session('b', now + 1), now: now + 1 })
      await store.setRosterVisibility(input.id, userId, 'public', now + 2)
      const { revisions } = (await store.rosterRevisions(input.id, userId))!
      const [second, first] = revisions
      expect(await store.restoreRosterRevision(first!.id, 'other', read, now + 3)).toEqual({ outcome: 'missing' })
      // Chosen over a list read before its last save, nothing is restored.
      expect(await store.restoreRosterRevision(first!.id, userId, read, now + 3)).toEqual({ outcome: 'stale' })
      expect((await store.roster(input.id))?.name).toBe('Second')
      const current = (await store.roster(input.id))!.updatedAt
      expect(await store.restoreRosterRevision(first!.id, userId, current, now + 4)).toMatchObject({ outcome: 'restored' })
      expect(await store.roster(input.id)).toMatchObject({ name: 'First', visibility: 'public' })
      expect(await history(input.id, userId)).toEqual([
        { kind: 'restore', name: 'First' },
        { kind: 'edit', name: 'Second' },
        { kind: 'edit', name: 'First' },
      ])
      const restored = await store.headRosterRevision(input.id, userId)
      // An editor still on the version before the restore, or one that sends no version, reloads instead of undoing it.
      expect((await store.saveRoster({ ...input, name: 'Stale', expectedRevision: second!.id, now: now + 5 }))?.outcome).toBe('stale')
      expect((await store.saveRoster({ ...input, name: 'Unversioned', now: now + 5 }))?.outcome).toBe('stale')
      expect((await store.roster(input.id))?.name).toBe('First')
      expect((await store.saveRoster({ ...input, name: 'Fresh', expectedRevision: restored, now: now + 6 }))?.outcome).toBe('updated')
      await store.setRosterLocked(input.id, userId, true, now + 7)
      const locked = (await store.roster(input.id))!.updatedAt
      expect(await store.restoreRosterRevision(second!.id, userId, locked, now + 8)).toEqual({ outcome: 'locked' })
      expect((await store.roster(input.id))?.name).toBe('Fresh')
    })

    /** A list saved twice, restored to its first version, then edited once more: the versions and the edit after. */
    const restoredThenEdited = async (userId: string, now: number) => {
      const input = rosterSave({ userId, name: 'First', now })
      await store.saveRoster({ ...input, session: session('a', now) })
      const opened = await store.headRosterRevision(input.id, userId)
      await store.saveRoster({ ...input, name: 'Second', session: session('b', now + 1), now: now + 1 })
      const [, first] = (await store.rosterRevisions(input.id, userId))!.revisions
      await store.restoreRosterRevision(first!.id, userId, (await store.roster(input.id))!.updatedAt, now + 2)
      const restored = await store.headRosterRevision(input.id, userId)
      await store.saveRoster({ ...input, name: 'After', expectedRevision: restored, session: session('c', now + 3), now: now + 3 })
      return { input, opened, restored, version: (await store.roster(input.id))!.updatedAt }
    }

    it('refuses an editor from before versions on a list restored since, though an edit came after the restore', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const { input } = await restoredThenEdited(userId, now)
      expect((await store.saveRoster({ ...input, name: 'Unversioned', now: now + 4 }))?.outcome).toBe('stale')
      // An agent that leaves out the version it read asked to save over whatever is stored.
      expect((await store.saveRoster({ ...input, name: 'Agent', session: session('agent', now + 5), now: now + 5 }))?.outcome).toBe(
        'updated',
      )
      expect((await store.roster(input.id))?.name).toBe('Agent')
    })

    it('refuses a queued save from an editor that read the list before a restore, though the device holds the restore', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const { input, opened, restored, version } = await restoredThenEdited(userId, now)
      expect(await syncSave({ ...input, name: 'Stale tab', now: now + 4 }, version, opened)).toMatchObject({
        outcome: 'conflict',
        cause: 'stale',
      })
      expect((await store.roster(input.id))?.name).toBe('After')
      // An editor that read the restore, or a queue from before versions that sends no version, still saves.
      expect(await syncSave({ ...input, name: 'Seen', now: now + 5 }, version, restored)).toMatchObject({ outcome: 'applied' })
      const seen = (await store.roster(input.id))!.updatedAt
      expect(await syncSave({ ...input, name: 'Old queue', now: now + 6 }, seen)).toMatchObject({ outcome: 'applied' })
      expect((await store.roster(input.id))?.name).toBe('Old queue')
    })

    it('answers the version its own write stored', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const input = rosterSave({ userId, name: 'First', now })
      const saved = await store.saveRoster({ ...input, session: session('a', now) })
      expect(saved?.updatedAt).toBe((await store.roster(input.id))!.updatedAt)
      expect((await store.saveRoster({ ...input, name: 'Stale', expectedUpdatedAt: 0, now: now + 1 }))?.updatedAt).toBeNull()
    })
    it('keeps a variant in its group through a save and a restore; a split or a base’s delete leaves its versions', async () => {
      const userId = randomUUID()
      const now = Date.now()
      const input = variants(userId, now)
      const [base, variant, other] = [randomUUID(), randomUUID(), randomUUID()]
      await store.saveRoster({ ...input(base, null, 1), session: session('a', now + 1) })
      await store.saveRoster({ ...input(variant, base, 2), name: 'First', session: session('a', now + 2) })
      await store.saveRoster({ ...input(other, base, 2), name: 'Other', session: session('c', now + 2) })
      await store.saveRoster({ ...input(variant, null, 3), name: 'Second', session: session('b', now + 3) })
      const [, first] = (await store.rosterRevisions(variant, userId))!.revisions
      const read = (await store.roster(variant))!.updatedAt
      expect(await store.restoreRosterRevision(first!.id, userId, read, now + 4)).toMatchObject({ outcome: 'restored' })
      expect(await store.roster(variant)).toMatchObject({ name: 'First', baseRosterId: base })
      const versions = [
        { kind: 'restore', name: 'First' },
        { kind: 'edit', name: 'Second' },
        { kind: 'edit', name: 'First' },
      ]
      expect(await history(variant, userId)).toEqual(versions)
      // A split writes no version and leaves the ones it had.
      expect(await store.splitRosterVariant(variant, userId, now + 5)).toBe(true)
      expect((await store.roster(variant))?.baseRosterId).toBeNull()
      expect(await history(variant, userId)).toEqual(versions)
      // A deleted base takes only its own versions; its other variant keeps its group and its versions.
      await store.deleteRoster(base, userId)
      expect(await store.rosterRevisions(base, userId)).toBeNull()
      expect((await store.rosterGroupByUser(userId, base)).map((row) => row.id)).toEqual([other])
      expect(await history(other, userId)).toEqual([{ kind: 'edit', name: 'Other' }])
    })
  })

  const lockedInput = (userId: string, id = randomUUID(), now = Date.now()) =>
    rosterSave({
      id,
      userId,
      name: 'Finished list',
      automaticName: false,
      detachmentId: '["detachment-proof"]',
      picks: '[{"entryId":"unit-proof"}]',
      baseRosterId: null,
      // Saved by this server, which starts a choice on its printed default.
      printedDefaults: true,
      now,
    })

  it('refuses a save written against an older version of the roster and leaves the roster as it is', async () => {
    const userId = randomUUID()
    const input = lockedInput(userId)
    // A roster not saved yet takes any expected version.
    expect((await store.saveRoster({ ...input, expectedUpdatedAt: 0 }))?.outcome).toBe('inserted')
    const read = (await store.roster(input.id))!.updatedAt
    // The player's own save sends none, as the app's do.
    expect((await store.saveRoster({ ...input, name: 'Player edit', now: input.now + 1 }))?.outcome).toBe('updated')
    expect((await store.saveRoster({ ...input, name: 'Agent edit', expectedUpdatedAt: read, now: input.now + 2 }))?.outcome).toBe('stale')
    expect((await store.roster(input.id))?.name).toBe('Player edit')
    const current = (await store.roster(input.id))!.updatedAt
    expect((await store.saveRoster({ ...input, name: 'Agent edit', expectedUpdatedAt: current, now: input.now + 3 }))?.outcome).toBe(
      'updated',
    )
    expect((await store.roster(input.id))?.name).toBe('Agent edit')
  })

  it('refuses direct content saves to a locked roster while visibility and deletion stay available', async () => {
    const userId = randomUUID()
    const input = lockedInput(userId)
    await store.saveRoster(input)
    expect(await store.setRosterLocked(input.id, 'other', true, input.now + 1)).toBe(false)
    expect(await store.setRosterLocked(input.id, userId, true, input.now + 1)).toBe(true)
    expect({
      edit: (await store.saveRoster({ ...input, picks: '[]', now: input.now + 2 }))?.outcome,
      rename: (await store.saveRoster({ ...input, name: 'Renamed', now: input.now + 2 }))?.outcome,
      visibility: (await store.saveRoster({ ...input, visibility: 'unlisted', now: input.now + 3 }))?.outcome,
      shared: await store.setRosterVisibility(input.id, userId, 'public', input.now + 4),
      stored: await store
        .roster(input.id)
        .then((row) => row && { name: row.name, picks: row.picks, locked: row.locked, visibility: row.visibility }),
      summary: (await store.rosterSummariesByUser(userId))[0]?.locked,
    }).toEqual({
      edit: 'locked',
      rename: 'locked',
      visibility: 'updated',
      shared: true,
      stored: { name: 'Finished list', picks: input.picks, locked: true, visibility: 'public' },
      summary: true,
    })
    await store.deleteRoster(input.id, userId)
    expect(await store.roster(input.id)).toBeUndefined()
  })

  it('refuses queued edits to a locked roster from stale and current devices', async () => {
    const userId = randomUUID()
    const input = lockedInput(userId)
    await store.saveRoster(input)
    const before = (await store.roster(input.id))!.updatedAt
    await store.setRosterLocked(input.id, userId, true, input.now + 1)
    const locked = (await store.roster(input.id))!.updatedAt
    expect({
      lockedVersionAdvanced: locked > before,
      stale: await syncSave({ ...input, picks: '[]', now: input.now + 2 }, before),
      current: await syncSave({ ...input, picks: '[]', now: input.now + 2 }, locked),
      picks: (await store.roster(input.id))?.picks,
    }).toEqual({
      lockedVersionAdvanced: true,
      stale: { outcome: 'refused', cause: 'locked', message: LOCKED_ROSTER_MESSAGE },
      current: { outcome: 'refused', cause: 'locked', message: LOCKED_ROSTER_MESSAGE },
      picks: input.picks,
    })
  })

  it('saves edits again once unlocked and starts copies of a locked roster unlocked', async () => {
    const userId = randomUUID()
    const input = lockedInput(userId)
    const copy = randomUUID()
    await store.saveRoster(input)
    await store.setRosterLocked(input.id, userId, true, input.now + 1)
    expect((await store.saveRoster({ ...lockedInput(userId, copy, input.now + 2), baseRosterId: input.id }))?.outcome).toBe('inserted')
    expect((await store.saveRoster({ ...lockedInput(userId, copy, input.now + 3), picks: '[]' }))?.outcome).toBe('updated')
    await store.setRosterLocked(input.id, userId, false, input.now + 4)
    expect((await store.saveRoster({ ...input, picks: '[]', now: input.now + 5 }))?.outcome).toBe('updated')
    expect({ original: (await store.roster(input.id))?.locked, copy: (await store.roster(copy))?.locked ?? null }).toEqual({
      original: false,
      copy: false,
    })
  })

  describe('kept translations', () => {
    const kept = [{ entryId: 'unit-proof', vs: { models: { 'host.unit-proof': 1 }, options: {} } }]
    /** Runs against a fresh locked list, so a write that skipped the lock shows, given the list as read. */
    async function held(run: (input: ReturnType<typeof lockedInput>, read: { picks: string; updatedAt: number }) => Promise<unknown>) {
      const input = lockedInput(randomUUID())
      await store.saveRoster(input)
      await store.setRosterLocked(input.id, input.userId, true, input.now + 1)
      return await run(input, (await store.roster(input.id))!)
    }

    it('are stored past the lock', async () => {
      const outcome = await held(async (input, read) => {
        await store.keepRosterTranslations(input.id, input.userId, kept, read)
        return store.roster(input.id).then((row) => row && { picks: row.picks, locked: row.locked })
      })
      expect(outcome).toEqual({ picks: JSON.stringify(kept), locked: true })
    })

    it('keep the version they were stored at', async () => {
      const outcome = await held(async (input, read) => {
        await store.keepRosterTranslations(input.id, input.userId, kept, read)
        return (await store.roster(input.id))?.updatedAt === read.updatedAt
      })
      expect(outcome).toBe(true)
    })

    it('are not stored once the picks changed since they were read', async () => {
      const outcome = await held(async (input, read) => {
        await store.keepRosterTranslations(input.id, input.userId, kept, read)
        return store.keepRosterTranslations(input.id, input.userId, [], read)
      })
      expect(outcome).toBe(false)
    })

    it('are not stored once the list moved on since it was read', async () => {
      const outcome = await held(async (input, read) => {
        await store.setRosterVisibility(input.id, input.userId, 'unlisted', input.now + 2)
        return {
          call: await store.keepRosterTranslations(input.id, input.userId, kept, read),
          picks: (await store.roster(input.id))?.picks,
        }
      })
      expect(outcome).toEqual({ call: false, picks: lockedInput('').picks })
    })
  })

  it('signals public roster changes', async () => {
    const published: Signals[] = []
    const signalling = new ProductOperator(fresh.database, (signals: Signals) => published.push(signals))
    const id = randomUUID()
    const userId = randomUUID()
    const input = rosterSave({ id, userId, visibility: 'public' })
    const saved = (await signalling.saveRoster(input))?.outcome
    // Read before the counts are taken, since a read publishes its own empty signals.
    const read = (await signalling.roster(id))!
    const afterSave = published.splice(0).flatMap((signals) => (signals.public.size ? [signals.public.has('rosters')] : []))
    // Keeping translations can move a public list into Discover's points range at the same version.
    const translated = [{ entryId: 'unit-proof', vs: { models: { 'host.unit-proof': 1 }, options: {} } }]
    await signalling.keepRosterTranslations(id, userId, translated, read)
    const afterTranslations = published.splice(0).map((signals) => signals.public.has('rosters'))
    await signalling.deleteRoster(id, userId)
    expect({ saved, afterSave, afterTranslations, afterDelete: published.map((signals) => signals.public.has('rosters')) }).toEqual({
      saved: 'inserted',
      afterSave: [true],
      afterTranslations: [true],
      afterDelete: [true],
    })
  })

  it('keeps collection and favourites idempotent and scoped to one user', async () => {
    const userId = randomUUID()
    const entryId = randomUUID()
    const catalogueId = randomUUID()
    const detachmentId = randomUUID()
    const now = Date.now()
    await store.addToCollection({ userId, entryId, now })
    await store.addToCollection({ userId, entryId, now: now + 1 })
    await store.addFavouriteFaction({ userId, catalogueId, now })
    await store.addFavouriteFaction({ userId, catalogueId, now: now + 1 })
    await store.addFavouriteDetachment({ userId, catalogueId, detachmentId, now })
    await store.addFavouriteDetachment({ userId, catalogueId, detachmentId, now: now + 1 })
    await store.addFavouriteDatasheet({ userId, entryId, now })
    await store.addFavouriteDatasheet({ userId, entryId, now: now + 1 })
    expect(await store.collectionByUser(userId)).toEqual([
      { userId, entryId, at: now, models: 1, built: 0, painted: 0, countsAs: [], photoShows: {} },
    ])
    expect(await store.favouriteFactionsByUser(userId)).toEqual([{ userId, catalogueId, at: now }])
    expect(await store.favouriteDetachmentsByUser(userId)).toEqual([{ userId, catalogueId, detachmentId, at: now }])
    expect(await store.favouriteDatasheetsByUser(userId)).toEqual([{ userId, entryId, at: now }])
    expect(await store.favouriteDatasheetsByUser('other')).toEqual([])
    expect(await store.collectionByUser('other')).toEqual([])
    await store.removeFromCollection(userId, entryId)
    await store.removeFavouriteFaction(userId, catalogueId)
    await store.removeFavouriteDetachment(userId, catalogueId, detachmentId)
    await store.removeFavouriteDatasheet(userId, entryId)
    expect(await store.collectionByUser(userId)).toEqual([])
  })

  it('saves a list once per player and removes it once', async () => {
    const userId = randomUUID()
    const list = { source: 'played' as const, id: randomUUID(), playerId: randomUUID() }
    expect(await store.saveList(userId, list)).toBe('saved')
    expect(await store.saveList(userId, list)).toBe('already')
    expect(await store.saveList('other', list)).toBe('saved')
    const [saved, ...more] = await store.savedListsByUser(userId)
    expect(more).toEqual([])
    expect(JSON.parse(saved!.list)).toEqual(list)
    expect(await store.unsaveList(userId, saved!.listKey)).toBe(true)
    expect(await store.unsaveList(userId, saved!.listKey)).toBe(false)
    expect(await store.savedListsByUser(userId)).toEqual([])
    expect(await store.savedListsByUser('other')).toHaveLength(1)
  })

  it('replaces and removes favourites and recent pairings saved under an earlier rules version’s IDs by the current ones they read as', async () => {
    const userId = randomUUID()
    const now = Date.now()
    // Space Marines and its Gladius Task Force, saved on MFM 1.6, which players see as the current book.
    const [earlier, current, detachmentId] = ['mfm-1-6~e0af-67df-9d63-8fb7', 'e0af-67df-9d63-8fb7', 'd2dc-693e-b491-b16d']
    const side = (catalogueId: string) => ({ catalogueId, pick: { entryId: 'unit' }, rules: {} })
    const link = (catalogueId: string) =>
      encodeSimulatorState({ v: 1, sides: [side(catalogueId), side('private-faction')], swapped: false })
    await store.addFavouriteFaction({ userId, catalogueId: earlier, now })
    await store.addFavouriteDetachment({ userId, catalogueId: earlier, detachmentId, now })
    await store.rememberMatchup({
      userId,
      pairing: simulatorPairing(link(earlier))!,
      shared: link(earlier),
      attacker: 'A',
      defender: 'D',
      now,
    })
    // Reopened, it's remembered under the current IDs in place of the earlier row, not beside it.
    await store.rememberMatchup({
      userId,
      pairing: simulatorPairing(link(`mfm-1-7~${current}`))!,
      shared: link(`mfm-1-7~${current}`),
      attacker: 'A',
      defender: 'D',
      now: now + 1,
    })
    expect((await store.recentMatchupsByUser(userId)).map((row) => row.shared)).toEqual([link(`mfm-1-7~${current}`)])
    await store.removeFavouriteFaction(userId, current)
    await store.removeFavouriteDetachment(userId, current, detachmentId)
    expect(await store.forgetMatchup(userId, simulatorPairing(link(current))!)).toBe(true)
    expect([
      await store.favouriteFactionsByUser(userId),
      await store.favouriteDetachmentsByUser(userId),
      await store.recentMatchupsByUser(userId),
    ]).toEqual([[], [], []])
  })

  it('moves a saved loadout off a retired rules version only while it stores what the conversion read', async () => {
    const userId = randomUUID()
    const [kept, moved] = [randomUUID(), randomUUID()]
    const loadout = { name: 'Plasma squad', catalogueId: 'retired~cat', pick: { entryId: 'squad', models: 10 } }
    await store.saveUnitLoadout(kept, userId, loadout, 1)
    await store.saveUnitLoadout(moved, userId, loadout, 1)
    const row = (loadoutId: string, pick: string) => ({
      loadoutId,
      userId,
      read: { catalogueId: 'retired~cat', pick, joined: null },
      catalogueId: 'cat',
      pick: '{"entryId":"squad","models":10,"rulesVersion":"retired"}',
      joined: null,
    })
    const batch = JSON.stringify([row(kept, '{"entryId":"saved-since"}'), row(moved, JSON.stringify(loadout.pick))])
    const send = () => callProduct(fresh.database, () => {}, 'convert_retired_loadouts', [batch])
    expect({ first: await send(), again: await send(), stored: await store.unitLoadoutsByUser(userId) }).toEqual({
      first: { converted: 1, skipped: 1 },
      again: { converted: 0, skipped: 2 },
      stored: expect.arrayContaining([
        { id: kept, ...loadout, createdAt: 1 },
        { id: moved, ...loadout, catalogueId: 'cat', pick: { ...loadout.pick, rulesVersion: 'retired' }, createdAt: 1 },
      ]),
    })
  })

  it('keeps saved loadouts to their owner and removes them with the account', async () => {
    const userId = randomUUID()
    const id = randomUUID()
    const loadout = { name: 'Plasma squad', catalogueId: 'cat', pick: { entryId: 'squad', models: 10, choices: { weapon: 'plasma' } } }
    expect(await store.saveUnitLoadout(id, userId, loadout, 1)).toBe('saved')
    expect(await store.saveUnitLoadout(id, 'other', loadout, 2)).toBe('refused')
    expect(await store.unitLoadoutsByUser(userId)).toEqual([{ id, ...loadout, createdAt: 1 }])
    expect(await store.unitLoadoutsByUser('other')).toEqual([])
    expect(await store.deleteUnitLoadout(id, 'other')).toBe(false)
    expect(await store.renameUnitLoadout(id, 'other', 'Taken')).toBe(false)
    expect(await store.renameUnitLoadout(id, userId, 'Melta squad')).toBe(true)
    expect(await store.unitLoadoutsByUser(userId)).toEqual([{ id, ...loadout, name: 'Melta squad', createdAt: 1 }])
    await store.deleteUserData(userId)
    expect(await store.unitLoadoutsByUser(userId)).toEqual([])
  })

  it('keeps ability alerts to their owner and removes them with the account', async () => {
    const userId = randomUUID()
    const alert = {
      key: 'datasheet:lightning',
      ability: 'Living Lightning',
      description: '',
      timings: [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }],
    }
    expect(await store.saveAbilityReminder(userId, alert, 1)).toBe('saved')
    expect(await store.abilityRemindersByUser(userId)).toEqual([alert])
    expect(await store.abilityRemindersByUser('other')).toEqual([])
    await store.deleteAbilityReminder('other', alert.key)
    expect(await store.abilityRemindersByUser(userId)).toEqual([alert])
    await store.deleteUserData(userId)
    expect(await store.abilityRemindersByUser(userId)).toEqual([])
  })

  it('records a model count without duplicating the collection entry', async () => {
    const userId = randomUUID()
    const entryId = randomUUID()
    const now = Date.now()
    await store.setCollectionModels({ userId, entryId, models: 3, now })
    await store.addToCollection({ userId, entryId, now: now + 1 })
    await store.setCollectionModels({ userId, entryId, models: 12, now: now + 2 })
    expect(await store.collectionByUser(userId)).toMatchObject([{ userId, entryId, at: now, models: 12 }])
    expect(await store.collectionByUser('other')).toEqual([])
  })

  it('stores a queued save from an older app floored and one from this app as it arrives', async () => {
    const userId = randomUUID()
    const { printedDefaults: _older, ...older } = lockedInput(userId)
    const current = lockedInput(userId, randomUUID())
    await syncSave(older, null)
    await syncSave(current, null)
    expect([(await store.roster(older.id))?.picks, (await store.roster(current.id))?.picks]).toEqual([
      '[{"entryId":"unit-proof","floor":true}]',
      current.picks,
    ])
  })

  it("keeps each unit's customisation through saves from an older app, which can't read it, and a locked list stays saveable", async () => {
    const userId = randomUUID()
    const champion = { points: 20, abilities: [{ name: 'Crucible Champion', description: 'Fights first.' }] }
    const veteran = { points: -10 }
    const squad = (models: number, custom?: object) => ({
      entryId: 'squad',
      vs: { models: { trooper: models }, options: {} },
      ...(custom ? { custom } : {}),
    })
    const input = {
      ...lockedInput(userId),
      customUnits: true,
      picks: JSON.stringify([{ entryId: 'captain', custom: champion }, squad(5, veteran), squad(10)]),
    }
    await store.saveRoster(input)
    const { customUnits: _reads, ...older } = input
    const stored = async () =>
      (JSON.parse((await store.roster(input.id))!.picks) as RosterPick[]).map((pick) => [pick.entryId, pick.custom ?? null])

    // Reordered, with the Captain duplicated: the older app sends no customisation, so each copy keeps the stored one.
    const reordered = [squad(5), squad(10), { entryId: 'captain' }, { entryId: 'captain' }]
    expect((await store.saveRoster({ ...older, picks: JSON.stringify(reordered), now: input.now + 1 }))?.outcome).toBe('updated')
    expect(await stored()).toEqual([
      ['squad', veteran],
      ['squad', null],
      ['captain', champion],
      ['captain', null],
    ])

    // The duplicate and the plain squad removed.
    expect(
      (await store.saveRoster({ ...older, picks: JSON.stringify([squad(5), { entryId: 'captain' }]), now: input.now + 2 }))?.outcome,
    ).toBe('updated')
    expect(await stored()).toEqual([
      ['squad', veteran],
      ['captain', champion],
    ])

    // Locked, the same list saved again from the older app is no edit of it.
    expect(await store.setRosterLocked(input.id, userId, true, input.now + 3)).toBe(true)
    expect(
      (await store.saveRoster({ ...older, picks: JSON.stringify([squad(5), { entryId: 'captain' }]), now: input.now + 4 }))?.outcome,
    ).toBe('updated')
    expect(await stored()).toEqual([
      ['squad', veteran],
      ['captain', champion],
    ])
    expect(await store.setRosterLocked(input.id, userId, false, input.now + 5)).toBe(true)

    // Moved to another rules version of its book, which names that version's book on every pick.
    const book = `mfm-14~${input.catalogueId}`
    const moved = [squad(5), { entryId: 'captain' }].map((pick) => ({ ...pick, catalogueId: book }))
    expect((await store.saveRoster({ ...older, catalogueId: book, picks: JSON.stringify(moved), now: input.now + 6 }))?.outcome).toBe(
      'updated',
    )
    expect(await stored()).toEqual([
      ['squad', veteran],
      ['captain', champion],
    ])

    // A save from this app that leaves a customisation out removes it.
    expect(
      (
        await store.saveRoster({
          ...input,
          picks: JSON.stringify([squad(5), { entryId: 'captain', custom: champion }]),
          now: input.now + 7,
        })
      )?.outcome,
    ).toBe('updated')
    expect(await stored()).toEqual([
      ['squad', null],
      ['captain', champion],
    ])
  })

  // An app from before Combat Patrols shows one as a list of a single unavailable unit at 0 points.
  it('keeps what a Combat Patrol fields through a save from an app that can’t read one, and takes its new name', async () => {
    const id = 'combat-patrol:necrons.amonhotekhs-guard'
    const patrol = {
      ...lockedInput(randomUUID()),
      combatPatrols: true,
      detachmentId: JSON.stringify([id]),
      limit: 0,
      picks: JSON.stringify([{ entryId: id, vs: { models: {}, options: {}, enhancement: 'necrons.amonhotekhs-guard.metalline-might' } }]),
    }
    await store.saveRoster(patrol)
    const { combatPatrols: _reads, ...older } = patrol
    const taken = { ...older, name: 'Renamed', detachmentId: '["awakened-dynasty"]', limit: 2_000, picks: '[{"entryId":"warriors"}]' }
    expect((await store.saveRoster({ ...taken, now: patrol.now + 1 }))?.outcome).toBe('updated')
    const stored = (await store.roster(patrol.id))!
    expect([stored.name, stored.detachmentId, stored.limit, stored.picks]).toEqual(['Renamed', patrol.detachmentId, 0, patrol.picks])
    // This app's own save changes the Enhancement.
    const picks = patrol.picks.replace('metalline-might', 'unblemished-legions')
    expect((await store.saveRoster({ ...patrol, picks, now: patrol.now + 2 }))?.outcome).toBe('updated')
    expect((await store.roster(patrol.id))!.picks).toBe(picks)
  })

  it('keeps a public Combat Patrol out of Discover and shows it to its owner’s friends', async () => {
    const [userId, friendId] = [randomUUID(), randomUUID()]
    await store.requestFriend(userId, friendId, Date.now())
    await store.acceptFriend(userId, friendId, Date.now())
    const input = { ...lockedInput(userId), combatPatrols: true, detachmentId: '["combat-patrol:necrons.amonhotekhs-guard"]', limit: 0 }
    await store.saveRoster({ ...input, visibility: 'public' })
    const found = async (audience: 'public' | 'friends') =>
      (await discover({ audience, viewerId: friendId, catalogueIds: [input.catalogueId] })).rows.some((row) => row.id === input.id)
    expect([await found('public'), await found('friends')]).toEqual([false, true])
    // What Discover's counts read.
    const listed = (await store.discoverableRosterVersions()).some((row) => row.id === input.id)
    expect([listed, await store.discoverableRostersByIds([input.id])]).toEqual([false, []])
  })

  it('keeps the abilities a customisation takes away through saves from an app that reads the rest of it', async () => {
    const removed = [{ id: 'core-ability:deep-strike', name: 'Deep Strike' }]
    const picks = (captain?: object, squad?: object) =>
      JSON.stringify([
        { entryId: 'captain', ...(captain ? { custom: captain } : {}) },
        { entryId: 'squad', ...(squad ? { custom: squad } : {}) },
      ])
    const input = {
      ...lockedInput(randomUUID()),
      customUnits: true,
      removedAbilities: true,
      picks: picks({ points: 20, removed }, { removed }),
    }
    await store.saveRoster(input)
    const { removedAbilities: _reads, ...older } = input
    const stored = async () => (JSON.parse((await store.roster(input.id))!.picks) as RosterPick[]).map((pick) => pick.custom ?? null)

    // It changes the Captain's points, and reads the squad as customised in nothing.
    expect((await store.saveRoster({ ...older, picks: picks({ points: 30 }, {}), now: input.now + 1 }))?.outcome).toBe('updated')
    expect(await stored()).toEqual([{ points: 30, removed }, { removed }])
    // A page of this app opened on a copy that one left takes another away.
    const stealth = { id: 'core-ability:stealth', name: 'Stealth' }
    expect((await store.saveRoster({ ...older, picks: picks({ points: 30 }, { removed: [stealth] }), now: input.now + 2 }))?.outcome).toBe(
      'updated',
    )
    expect(await stored()).toEqual([{ points: 30, removed }, { removed: [...removed, stealth] }])
    // Its Remove customisation takes the Captain's off whole.
    expect((await store.saveRoster({ ...older, picks: picks(), now: input.now + 3 }))?.outcome).toBe('updated')
    expect(await stored()).toEqual([null, { removed: [...removed, stealth] }])
    // This app puts the squad's back.
    expect((await store.saveRoster({ ...input, picks: picks(), now: input.now + 4 }))?.outcome).toBe('updated')
    expect(await stored()).toEqual([null, null])
  })

  it('keeps where units start in reserves, and who sees it, through saves from an app that can’t read either', async () => {
    const planned = [
      { entryId: 'squad', startsIn: 'strategic-reserves' },
      { entryId: 'squad' },
      { entryId: 'rhino', startsIn: 'strategic-reserves' },
    ]
    const input = { ...lockedInput(randomUUID()), startingPlans: true, startingPlanShown: true, picks: JSON.stringify(planned) }
    await store.saveRoster(input)
    const { startingPlans: _reads, startingPlanShown: _shown, ...older } = input
    const stored = async () => {
      const row = (await store.roster(input.id))!
      return [row.startingPlanShown, (JSON.parse(row.picks) as RosterPick[]).map((pick) => pick.startsIn ?? pick.embarkedIn ?? null)]
    }
    // Its own units, dropped of what it can't read and with one more added.
    const plain = [{ entryId: 'squad' }, { entryId: 'squad' }, { entryId: 'rhino' }]
    await store.saveRoster({ ...older, picks: JSON.stringify([...plain, { entryId: 'captain' }]), now: input.now + 1 })
    expect(await stored()).toEqual([true, ['strategic-reserves', null, 'strategic-reserves', null]])
    // It can embark a unit or join it to another, and each starts in one place only.
    await store.saveRoster({
      ...older,
      picks: JSON.stringify([{ entryId: 'squad', embarkedIn: 2 }, ...plain.slice(1)]),
      now: input.now + 2,
    })
    expect(await stored()).toEqual([true, [2, null, 'strategic-reserves']])
    // One that says outright it can't read them is an older app's too.
    const unread = { ...older, startingPlans: false, picks: JSON.stringify(plain) }
    expect((await store.saveRoster({ ...unread, now: input.now + 2 }))?.outcome).toBe('updated')
    expect(await stored()).toEqual([true, [null, null, 'strategic-reserves']])
    // This app's own save clears both.
    await store.saveRoster({ ...input, startingPlanShown: false, picks: JSON.stringify(plain), now: input.now + 3 })
    expect(await stored()).toEqual([false, [null, null, null]])
  })

  it('stores one start for each unit of a new roster, and none of its own for a character who joined one', async () => {
    const picks = [
      { entryId: 'squad', embarkedIn: 2, startsIn: 'strategic-reserves' },
      { entryId: 'captain', attachedTo: 0, startsIn: 'deep-strike' },
      { entryId: 'rhino', startsIn: 'strategic-reserves' },
    ]
    const input = { ...lockedInput(randomUUID()), startingPlans: true, picks: JSON.stringify(picks) }
    expect((await store.saveRoster(input))?.outcome).toBe('inserted')
    const stored = JSON.parse((await store.roster(input.id))!.picks) as RosterPick[]
    expect(stored.map((pick) => [pick.embarkedIn, pick.startsIn])).toEqual([
      [2, undefined],
      [undefined, undefined],
      [undefined, 'strategic-reserves'],
    ])
  })

  it('keeps a squad its own start in reserves when an older app deletes or moves another of its datasheet', async () => {
    const [first, second] = [
      { entryId: 'squad', nickname: 'First' },
      { entryId: 'squad', nickname: 'Second' },
    ]
    const planned = JSON.stringify([first, { ...second, startsIn: 'strategic-reserves' }])
    const input = { ...lockedInput(randomUUID()), startingPlans: true, picks: planned }
    await store.saveRoster(input)
    const { startingPlans: _reads, ...older } = input
    const savedAs = async (picks: object[], now: number) => {
      await store.saveRoster({ ...older, picks: JSON.stringify(picks), now })
      return (JSON.parse((await store.roster(input.id))!.picks) as RosterPick[]).map((pick) => [pick.nickname, pick.startsIn])
    }
    expect(await savedAs([second, first], input.now + 1)).toEqual([
      ['Second', 'strategic-reserves'],
      ['First', undefined],
    ])
    await store.saveRoster({ ...input, now: input.now + 2 })
    expect(await savedAs([second], input.now + 3)).toEqual([['Second', 'strategic-reserves']])
  })

  it('answers where units start to the roster’s owner alone until they show it', async () => {
    const [userId, reader, borrower] = [randomUUID(), randomUUID(), randomUUID()]
    const service = new RosterService(new ProductRepository(new AccountRepository(fresh.database), store), Date.now)
    const picks = [
      { entryId: 'squad', embarkedIn: 1 },
      { entryId: 'rhino', startsIn: 'strategic-reserves' },
    ]
    const input = { ...lockedInput(userId), startingPlans: true, visibility: 'public' as const, picks: JSON.stringify(picks) }
    await store.saveRoster(input)
    const starts = async (viewer: string | null) => {
      const access = await service.rosterAccess(input.id, viewer)
      return access?.roster.picks.map((pick) => pick.startsIn ?? pick.embarkedIn ?? null)
    }
    const read = async () => Promise.all([starts(userId), starts(reader), starts(null)])
    const [plan, none] = [
      [1, 'strategic-reserves'],
      [null, null],
    ]
    expect(await read()).toEqual([plan, none, none])

    // A change to the plan alone tells a reader nothing but that the roster was edited.
    const told = async () => {
      const { updatedAt: _edited, ...roster } = (await service.rosterAccess(input.id, reader))!.roster
      return { roster, units: await service.deploymentPlanUnits(reader, input.id) }
    }
    const before = await told()
    await store.saveRoster({ ...input, picks: '[{"entryId":"squad"},{"entryId":"rhino"}]', now: input.now + 1 })
    expect(await told()).toEqual(before)

    // Lent rather than published, the friend reads and fields it without the plan too.
    await seedAccounts(fresh.database, { Owner: userId, Borrower: borrower })
    await store.saveRoster({ ...input, visibility: 'private', now: input.now + 2 })
    await store.requestFriend(userId, borrower, input.now)
    await store.acceptFriend(userId, borrower, input.now)
    await store.lendRoster(input.id, userId, borrower, input.now)
    const lent = async () => {
      const usable = (await service.usableRoster(borrower, input.id))!
      return [usable.lentBy?.id, usable.roster.picks.map((pick) => pick.startsIn ?? pick.embarkedIn ?? null)]
    }
    expect([await starts(reader), await starts(borrower), await lent()]).toEqual([undefined, none, [userId, none]])
    await store.saveRoster({ ...input, visibility: 'private', startingPlanShown: true, now: input.now + 3 })
    expect([await starts(reader), await starts(borrower), await lent()]).toEqual([undefined, plan, [userId, plan]])

    await store.saveRoster({ ...input, startingPlanShown: true, now: input.now + 4 })
    expect(await read()).toEqual([plan, plan, plan])
  })

  it("keeps each unit's customisation through a device's queued save that can't read it, past a locked list's check", async () => {
    const userId = randomUUID()
    const champion = { points: 20, abilities: [{ name: 'Crucible Champion', description: 'Fights first.' }] }
    const input = { ...lockedInput(userId), customUnits: true, picks: JSON.stringify([{ entryId: 'captain', custom: champion }]) }
    await store.saveRoster(input)
    expect(await store.setRosterLocked(input.id, userId, true, input.now + 1)).toBe(true)
    const { customUnits: _reads, ...unread } = input
    const synced = await syncSave(
      { ...unread, picks: JSON.stringify([{ entryId: 'captain' }]), now: input.now + 2 },
      (await store.roster(input.id))!.updatedAt,
    )
    expect({ outcome: synced.outcome, picks: JSON.parse((await store.roster(input.id))!.picks) }).toEqual({
      outcome: 'applied',
      picks: [{ entryId: 'captain', custom: champion }],
    })
  })

  it('stores a save on a folded rules version with the IDs the maps give, as stored rosters read as stored', async () => {
    // An older device's MFM 1.5 Ultramarines list: its book folds into a retired book ID the retired-ID map moves again.
    const model = 'space-marines.captain-on-bike-legends.captain-on-bike'
    const vs = { models: { [model]: 1 }, options: {}, warlord: model }
    const input = {
      ...lockedInput(randomUUID()),
      catalogueId: 'legacy-profiles~a603-5039-f08d-e841',
      // Blade of Ultramar, and Assault Brethren as the borrowed Detachment.
      detachmentId: '["profile-detachment-option-a603-5039-f08d-e841-4699-0367-67ff-7a60"]',
      borrowedDetachmentId: 'profile-detachment-option-a603-5039-f08d-e841-f261-3980-2765-e3be',
      // A retired datasheet, and Captain on Bike [Legends] by the VS Data ID it was offered under, with its VS loadout.
      picks: JSON.stringify([
        { entryId: 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff', note: 'Kept' },
        { entryId: 'vs:space-marines.captain-on-bike-legends', vs },
      ]),
    }
    await store.saveRoster(input)
    const stored = await store.roster(input.id)
    expect({
      catalogueId: stored?.catalogueId,
      detachmentId: stored?.detachmentId,
      borrowedDetachmentId: stored?.borrowedDetachmentId,
      picks: stored && JSON.parse(stored.picks),
    }).toEqual({
      catalogueId: '4029-9237-e8db-af55',
      detachmentId: '["6d9d-6462-1738-6bb3"]',
      borrowedDetachmentId: '549e-86b2-b786-c802',
      picks: [
        { entryId: '287a-5c60-5a7e-80a8', note: 'Kept' },
        { entryId: '3497-256c-f286-a424', vs },
      ],
    })
  })

  it('refuses a save whose mapped picks would not read, and still deletes and replays the same list by sync', async () => {
    // The Kill Tank's old rokkit launcha choice, which roster-migrations.json counts as two of an option the pick already
    // holds 60 of: mapped, the spread passes the 60 the reader takes.
    const key = 'bede-984a-c688-c3ca/db6a-f4c0-ff50-0154'
    const input = lockedInput(randomUUID())
    const overflowing = {
      ...input,
      picks: JSON.stringify([
        { entryId: '331d-9059-d87-480', choices: { [key]: '5113-76ee-1ef7-8ade' }, spreads: { [key]: { 'f2d6-b5c8-52d4-ed95': 60 } } },
      ]),
      now: input.now + 1,
    }
    const operationId = randomUUID()
    const sync = (deleted: boolean, expectedVersion: number) =>
      store.syncRoster({ row: JSON.stringify(overflowing), operationId, fingerprint: 'd'.repeat(64), expectedVersion, deleted })
    await store.saveRoster(input)
    const version = (await store.roster(input.id))!.updatedAt
    await expect(store.saveRoster(overflowing)).rejects.toThrow('Invalid roster')
    const kept = (await store.roster(input.id))?.picks
    const deleted = await sync(true, version)
    expect({ kept, deleted, replayed: await sync(true, version), stored: await store.roster(input.id) }).toEqual({
      kept: input.picks,
      deleted: { outcome: 'applied', version: overflowing.now, deleted: true, lifecycle: 'deleted' },
      replayed: { outcome: 'applied', version: overflowing.now, deleted: true, lifecycle: null },
      stored: undefined,
    })
  })

  /**
   * A stored roster on a retired book, and what `rewrite_roster_ids` answered each time its rewrite to current IDs was
   * sent, with what it published. `read` is the picks the rewrite says it read; `between` runs after the read and before
   * the first send, as a save since the copy would.
   */
  async function rewritten({
    read = (saved) => saved.picks,
    between,
    sends = 1,
  }: {
    read?: (saved: { picks: string }) => string
    between?: (input: ReturnType<typeof rosterSave>) => Promise<unknown>
    sends?: number
  } = {}) {
    const id = randomUUID()
    const userId = randomUUID()
    const input = rosterSave({
      id,
      userId,
      catalogueId: 'retired-book',
      detachmentId: '["retired-detachment"]',
      picks: '[{"entryId":"retired-unit"}]',
      borrowedDetachmentId: 'retired-borrowed',
    })
    await store.saveRoster(input)
    const saved = (await store.roster(id))!
    await between?.(input)
    const published: Signals[] = []
    const batch = JSON.stringify([
      {
        rosterId: id,
        userId,
        updatedAt: saved.updatedAt,
        read: {
          catalogueId: saved.catalogueId,
          detachmentId: saved.detachmentId,
          borrowedDetachmentId: saved.borrowedDetachmentId,
          picks: read(saved),
        },
        catalogueId: 'current-book',
        detachmentIds: ['current-detachment'],
        borrowedDetachmentId: 'current-borrowed',
        picks: '[{"entryId":"current-unit"}]',
      },
    ])
    const answers = []
    for (let sent = 0; sent < sends; sent++)
      answers.push(await callProduct(fresh.database, (signals) => void published.push(signals), 'rewrite_roster_ids', [batch]))
    const after = (await store.roster(id))!
    const conversion = await callProduct(fresh.database, () => {}, 'roster_conversion_for', [id, userId])
    return { answers, saved, after, conversion, published }
  }

  it('leaves a stored roster that no longer stores what the rewrite read', async () => {
    const { answers, saved, after } = await rewritten({ read: () => '[{"entryId":"saved-since"}]' })
    expect({ answers, after }).toEqual({ answers: [{ rewritten: 0, sealed: 0, skipped: 1 }], after: saved })
  })

  it('leaves a stored roster saved since the read even where its IDs are still byte-equal, as after a rename', async () => {
    const { answers, after } = await rewritten({
      between: (input) => store.saveRoster({ ...input, name: 'Renamed', now: input.now + 1 }),
    })
    expect({ answers, catalogueId: after.catalogueId, name: after.name }).toEqual({
      answers: [{ rewritten: 0, sealed: 0, skipped: 1 }],
      catalogueId: 'retired-book',
      name: 'Renamed',
    })
  })

  it('rewrites a stored roster to current IDs at its own version, with no conversion record and no update sent', async () => {
    const { answers, saved, after, conversion, published } = await rewritten()
    expect({
      answers,
      ids: {
        catalogueId: after.catalogueId,
        detachmentId: after.detachmentId,
        borrowedDetachmentId: after.borrowedDetachmentId,
        picks: after.picks,
      },
      updatedAt: after.updatedAt,
      conversion,
      sent: published.flatMap((signals) => [...signals.users.keys(), ...signals.public]),
    }).toEqual({
      answers: [{ rewritten: 1, sealed: 0, skipped: 0 }],
      ids: {
        catalogueId: 'current-book',
        detachmentId: '["current-detachment"]',
        borrowedDetachmentId: 'current-borrowed',
        picks: '[{"entryId":"current-unit"}]',
      },
      updatedAt: saved.updatedAt,
      conversion: null,
      sent: [],
    })
  })

  it('rewrites nothing when the same batch is sent again', async () => {
    const { answers } = await rewritten({ sends: 2 })
    expect(answers).toEqual([
      { rewritten: 1, sealed: 0, skipped: 0 },
      { rewritten: 0, sealed: 0, skipped: 1 },
    ])
  })

  it('tags a variant group by the id of its deleted base', async () => {
    const userId = randomUUID()
    const [base, variant] = [randomUUID(), randomUUID()]
    const now = Date.now()
    const input = variants(userId, now)
    await store.saveRoster(input(base, null, 1))
    await store.saveRoster(input(variant, base, 2))
    await store.deleteRoster(base, userId)
    // The variant keeps the deleted base's id as its group, which the library's pickers send.
    await store.changeRosterTags(userId, { kind: 'add', rosterIds: [base], names: ['GT'] }, now + 3)
    expect((await store.rosterTags(userId)).tagged).toEqual({ [base]: ['GT'] })
  })

  it('refuses a tag on a roster the player does not have', async () => {
    const userId = randomUUID()
    const roster = randomUUID()
    await store.saveRoster(rosterSave({ id: roster, userId }))
    await expect(store.changeRosterTags(userId, { kind: 'add', rosterIds: [randomUUID()], names: ['GT'] }, Date.now())).rejects.toThrow(
      'That roster is not yours, or was deleted.',
    )
    expect((await store.rosterTags(userId)).tagged).toEqual({})
  })

  describe('a record as last built through a save', () => {
    // A unit allied in from another book on a preview rules version.
    const allied: RosterPick = {
      entryId: 'captain-entry',
      catalogueId: 'preview~allied-book',
      choices: { 'wargear-choice': 'relic-blade' },
      floor: true,
    }
    const record = (pick: RosterPick): FrozenPick => ({
      key: frozenPickKey(pick),
      rulesVersion: 'preview',
      capturedAt: 1,
      name: 'Captain',
      points: 80,
      models: 1,
      wargear: [{ name: 'Relic blade', count: 1 }],
      enhancements: [],
      upgrades: [],
      errors: [],
      combat: null,
    })

    /** The capture's write of a record on each pick of a stored list, at the version it reads. */
    async function captureOn(id: string, userId: string) {
      const read = (await store.roster(id))!
      const picks = JSON.stringify((JSON.parse(read.picks) as RosterPick[]).map((pick) => ({ ...pick, frozen: record(pick) })))
      const rewrite = {
        rosterId: id,
        userId,
        updatedAt: read.updatedAt,
        catalogueId: read.catalogueId,
        detachmentIds: read.detachmentId?.startsWith('[')
          ? (JSON.parse(read.detachmentId) as string[])
          : read.detachmentId
            ? [read.detachmentId]
            : [],
        borrowedDetachmentId: null,
        picks,
      }
      const sent = {
        ...rewrite,
        read: {
          catalogueId: read.catalogueId,
          detachmentId: read.detachmentId,
          borrowedDetachmentId: read.borrowedDetachmentId ?? null,
          picks: read.picks,
        },
      }
      expect(await callProduct(fresh.database, () => {}, 'rewrite_roster_ids', [JSON.stringify([sent])])).toMatchObject({ rewritten: 1 })
    }

    /** A player's saved list, and the capture's write of a record on each of its picks, at the version it reads. */
    async function savedList() {
      const repository = new ProductRepository(new AccountRepository(fresh.database), store)
      const service = new RosterService(repository, Date.now)
      const userId = randomUUID()
      const list = {
        name: 'Kept',
        catalogueId: 'preview~home-book',
        detachmentIds: [] as string[],
        disposition: null,
        limit: 1_000,
        picks: [allied],
        prep: null,
        visibility: 'private' as const,
        source: 'editable' as const,
      }
      const { id } = await service.saveRoster(userId, list)
      const capture = () => captureOn(id, userId)
      const stored = async () => rosterFromRow((await store.roster(id))!)
      return { service, repository, userId, list: { ...list, id }, capture, stored }
    }

    it('keeps the record a capture writes after the save read the list', async () => {
      const { service, repository, userId, list, capture, stored } = await savedList()
      const save = repository.saveRoster.bind(repository)
      // The capture lands after the save read the list's records and before its own transaction.
      vi.spyOn(repository, 'saveRoster').mockImplementationOnce(async (row) => {
        await capture()
        return save(row)
      })

      await service.saveRoster(userId, { ...list, name: 'Renamed' })
      const after = await stored()
      expect({ name: after.name, picks: after.picks }).toEqual({ name: 'Renamed', picks: [{ ...allied, frozen: record(allied) }] })
    })

    it('keeps the record of a unit a restored version holds, though the list no longer holds it', async () => {
      const { service, userId, list, capture, stored } = await savedList()
      await capture()
      await service.saveRoster(userId, { ...list, picks: [] })
      const { revisions } = (await store.rosterRevisions(list.id, userId))!
      const held = revisions.find((row) => (JSON.parse(row.content) as { picks: string }).picks.includes('"frozen"'))
      const read = (await store.roster(list.id))!.updatedAt
      expect(await store.restoreRosterRevision(held!.id, userId, read, Date.now() + 1)).toMatchObject({ outcome: 'restored' })
      expect((await stored()).picks).toEqual([{ ...allied, frozen: record(allied) }])
    })

    it('keeps the record when its list moves to another rules version', async () => {
      const { service, userId, list, capture, stored } = await savedList()
      await capture()
      const read = await stored()
      const next = { catalogueId: 'home-book', detachmentIds: [] }
      const picks = picksAfterSetupChange(read.picks, [], read, next)

      await service.saveRoster(userId, { ...list, ...next, picks })
      const [moved] = (await stored()).picks
      expect(moved?.catalogueId).toBe('allied-book')
      expect(servedFrozenPick(moved!)).toEqual(record(allied))
    })

    it('refuses a save whose records, stored after the read, take its picks past the limit, and keeps the list as stored', async () => {
      const { service, repository, userId, list, capture, stored } = await savedList()
      // As many copies of the unit as the limit takes without records; each one's record would take them past it.
      const copies = Array.from({ length: Math.floor(999_000 / (JSON.stringify(allied).length + 1)) }, () => allied)
      const save = repository.saveRoster.bind(repository)
      vi.spyOn(repository, 'saveRoster').mockImplementationOnce(async (row) => {
        await capture()
        return save(row)
      })

      await expect(service.saveRoster(userId, { ...list, picks: copies })).rejects.toThrow('Invalid roster')
      expect((await stored()).picks).toEqual([{ ...allied, frozen: record(allied) }])
    })

    it('syncs a locked list unchanged from a device that read it before the capture, keeping the record', async () => {
      const userId = randomUUID()
      const input = lockedInput(userId)
      await store.saveRoster(input)
      await store.setRosterLocked(input.id, userId, true, input.now + 1)
      const version = (await store.roster(input.id))!.updatedAt
      await captureOn(input.id, userId)

      const synced = await syncSave({ ...input, now: input.now + 2 }, version)
      expect({ outcome: synced.outcome, picks: rosterFromRow((await store.roster(input.id))!).picks }).toEqual({
        outcome: 'applied',
        picks: [{ entryId: 'unit-proof', frozen: record({ entryId: 'unit-proof' }) }],
      })
    })

    it('stores only the record the list holds for each build, whatever a written row brings', async () => {
      const userId = randomUUID()
      const input = lockedInput(userId)
      await store.saveRoster(input)
      await captureOn(input.id, userId)
      const kept = { entryId: 'unit-proof' }
      const added = { entryId: 'unit-added' }

      const picks = [
        { ...kept, frozen: { ...record(kept), points: 5 } },
        { ...added, frozen: record(added) },
      ]
      await store.saveRoster({ ...input, picks: JSON.stringify(picks), now: input.now + 2 })
      expect(rosterFromRow((await store.roster(input.id))!).picks).toEqual([{ ...kept, frozen: record(kept) }, added])
    })
  })
})

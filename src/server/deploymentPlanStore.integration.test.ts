import { hash, randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEPLOYMENT_PLANS_MAX } from '../contracts/deploymentPlans'
import { picksSchema } from '../contracts/schemas'
import { deploymentPlans } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { callProduct } from './product/dispatch'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('deployment plan store', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  const TWO_UNITS = '[{"entryId":"a"},{"entryId":"b"}]'
  const saveRoster = (store: ProductOperator, userId: string, id: string, edit: { name?: string; picks?: string } = {}) =>
    store.saveRoster({
      id,
      userId,
      name: edit.name ?? 'Planned',
      catalogueId: 'catalogue-proof',
      detachmentId: null,
      disposition: null,
      limit: 1_000,
      picks: edit.picks ?? TWO_UNITS,
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      visibility: 'unlisted',
      source: 'editable',
      now: Date.now(),
    })
  const roster = async (store: ProductOperator, userId: string) => {
    const id = randomUUID()
    await saveRoster(store, userId, id)
    return id
  }
  const plan = (rosterId: string) => ({
    rosterId,
    layoutId: 'layout-a',
    layoutFingerprint: 'board-1',
    side: 'attacker',
    placements: {
      units: [
        { pick: 1, models: [{ x: 10.25, y: 4, base: 'o60x35.5' }] },
        {
          pick: 0,
          models: [
            { x: 3, y: 2.5, base: 'r32' },
            { x: 4.5, y: 2.5, base: 'stand-in' },
          ],
        },
      ],
    },
  })

  /** The same plan with its first unit moved, which tells one save from another. */
  const movedTo = (saved: ReturnType<typeof plan>, x: number) => ({
    ...saved,
    placements: { units: [{ pick: 1, models: [{ x, y: 4, base: 'o60x35.5' }] }], lineup: ['5 a', '10 b'] },
  })
  const read = (store: ProductOperator, userId: string, { rosterId, layoutId }: { rosterId: string; layoutId: string }) =>
    store.deploymentPlan(userId, rosterId, layoutId)

  it('keeps one plan per player, roster and layout, which each save writes over', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, other] = [randomUUID(), randomUUID()]
    const saved = plan(await roster(store, owner))
    expect(await store.saveDeploymentPlan(owner, saved)).toBe('created')
    expect(await read(store, owner, saved)).toMatchObject({ side: 'attacker', placements: saved.placements, unitsChanged: false })
    expect(await read(store, other, saved)).toBeNull()

    expect(await store.saveDeploymentPlan(owner, movedTo(saved, 20))).toBe('saved')
    expect(await store.saveDeploymentPlan(other, movedTo(saved, 30))).toBe('created')
    expect(await store.saveDeploymentPlan(owner, { ...movedTo(saved, 40), layoutId: 'layout-b' })).toBe('created')
    expect(await read(store, owner, saved)).toMatchObject({ placements: movedTo(saved, 20).placements })
    expect(await read(store, other, saved)).toMatchObject({ placements: movedTo(saved, 30).placements })
    expect(await fresh.database.select().from(deploymentPlans).where(eq(deploymentPlans.userId, owner))).toHaveLength(2)
  })

  it('opens the newest of several plans saved by name, saves over it, and leaves the others stored', async () => {
    const store = new ProductOperator(fresh.database)
    const owner = randomUUID()
    const saved = plan(await roster(store, owner))
    const named = (id: string, x: number, savedAt: bigint) => ({
      id,
      userId: owner,
      rosterId: saved.rosterId,
      rosterUnits: 'units',
      layoutId: saved.layoutId,
      side: 'attacker',
      name: id,
      placements: JSON.stringify(movedTo(saved, x).placements),
      createdAt: 1n,
      savedAt,
    })
    const [older, newer] = [randomUUID(), randomUUID()]
    await fresh.database.insert(deploymentPlans).values([named(newer, 20, 3n), named(older, 10, 2n)])
    expect(await read(store, owner, saved)).toMatchObject({ placements: movedTo(saved, 20).placements, layoutFingerprint: null })

    expect(await store.saveDeploymentPlan(owner, movedTo(saved, 30))).toBe('saved')
    expect(await read(store, owner, saved)).toMatchObject({ placements: movedTo(saved, 30).placements, layoutFingerprint: 'board-1' })
    const rows = await fresh.database.select().from(deploymentPlans).where(eq(deploymentPlans.userId, owner))
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.id === older)).toMatchObject(named(older, 10, 2n))
    expect(rows.find((row) => row.id === newer)).toMatchObject({ name: newer })
  })

  it('reopens a roster on the layout its player last saved a plan on', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    // Saves a millisecond apart, so each is the newest when it lands.
    const save = async (userId: string, saved: ReturnType<typeof plan>) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(await store.saveDeploymentPlan(userId, saved)).toMatch(/^(created|saved)$/)
    }
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBeNull()
    const first = plan(rosterId)
    await save(owner, first)
    await save(owner, { ...plan(rosterId), layoutId: 'layout-b' })
    await save(reader, { ...plan(rosterId), layoutId: 'layout-c' })
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBe('layout-b')
    await save(owner, movedTo(first, 20))
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBe('layout-a')
    expect(await store.lastDeploymentPlanLayout(reader, rosterId)).toBe('layout-c')
    expect(await store.lastDeploymentPlanLayout(owner, await roster(store, owner))).toBeNull()
  })

  it('keeps circles and added units a save leaves out, but not ones it says are gone', async () => {
    const store = new ProductOperator(fresh.database)
    const owner = randomUUID()
    const old = plan(await roster(store, owner))
    const circles = [{ x: 20, y: 30, range: 6 as const }]
    const added = [{ name: 'Spore Mines', models: [{ x: 30, y: 20, base: 'r25' }] }]
    const save = async (placements: object, layoutFingerprint = 'board-1') => {
      await store.saveDeploymentPlan(owner, { ...old, layoutFingerprint, placements: { ...old.placements, ...placements } })
      const saved = (await read(store, owner, old))!.placements
      return [saved.circles, saved.added]
    }
    expect(await save({ circles, added })).toEqual([circles, added])
    expect(await save({})).toEqual([circles, added])
    expect(await save({ circles: [] })).toEqual([[], added])
    // Those of another battlefield stand nowhere on this one.
    expect(await save({}, 'board-2')).toEqual([undefined, undefined])
  })

  it('refuses placements its schema doesn’t accept', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const saved = plan(await roster(store, userId))
    const twice = { units: [saved.placements.units[0]!, saved.placements.units[0]!] }
    const call = (placements: unknown) =>
      callProduct(fresh.database, () => {}, 'save_deployment_plan', [randomUUID(), userId, JSON.stringify({ ...saved, placements }), '[]'])
    await expect(call(twice)).rejects.toThrow('Invalid deployment plan')
    await expect(call({ units: [{ pick: 0, models: [{ x: 1e9, y: 0, base: 'r32' }] }] })).rejects.toThrow('Invalid deployment plan')
    expect(await read(store, userId, saved)).toBeNull()
  })

  it('deletes every player’s plans of a roster with the roster', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const own = plan(rosterId)
    await store.saveDeploymentPlan(owner, own)
    await store.saveDeploymentPlan(reader, own)
    await store.deleteRoster(rosterId, owner)
    expect(await read(store, owner, own)).toBeNull()
    expect(await read(store, reader, own)).toBeNull()
  })

  it('deletes an account’s plans, and every reader’s plans of its rosters, with the account', async () => {
    const store = new ProductOperator(fresh.database)
    const [leaving, reader] = [randomUUID(), randomUUID()]
    const [theirs, readers] = [await roster(store, leaving), await roster(store, reader)]
    const [own, onReaders] = [plan(theirs), plan(readers)]
    await store.saveDeploymentPlan(leaving, own)
    await store.saveDeploymentPlan(reader, own)
    await store.saveDeploymentPlan(leaving, onReaders)
    await store.deleteUserData(leaving)
    expect(await read(store, reader, own)).toBeNull()
    expect(await read(store, leaving, onReaders)).toBeNull()
    expect(await read(store, leaving, own)).toBeNull()
  })

  it('marks a plan stale once its roster’s units change, and never for a lock, rename, note or where units start', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const saved = plan(rosterId)
    await store.saveDeploymentPlan(reader, saved)
    const changed = async () => (await read(store, reader, saved))?.unitsChanged
    await store.setRosterLocked(rosterId, owner, true, Date.now())
    await store.setRosterLocked(rosterId, owner, false, Date.now())
    await saveRoster(store, owner, rosterId, { name: 'Renamed' })
    expect(await changed()).toBe(false)
    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"a","note":"Hold the ruins"},{"entryId":"b"}]' })
    expect(await changed()).toBe(false)
    // Nor can a reader tell from it that the owner changed where units start.
    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"a","embarkedIn":1},{"entryId":"b"}]' })
    expect(await changed()).toBe(false)

    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"b"},{"entryId":"a"}]' })
    expect(await changed()).toBe(true)
    // A plan made on the units before the reorder is kept with their lineup, by which it finds them again when it is read.
    expect(await store.saveDeploymentPlan(reader, movedTo(saved, 20))).toBe('saved')
    expect(await read(store, reader, saved)).toMatchObject({ placements: movedTo(saved, 20).placements, unitsChanged: false })
  })

  it('still matches an owner’s plan saved when its units’ fingerprint held where they start, and tells nobody else', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const embarked = '[{"entryId":"a","embarkedIn":1},{"entryId":"b"}]'
    const saved = plan(rosterId)
    await store.saveDeploymentPlan(owner, saved)
    await store.saveDeploymentPlan(reader, saved)
    await saveRoster(store, owner, rosterId, { picks: embarked })
    // As a release from before stored it, of the picks as the roster's row holds them, their embark included.
    const stored = picksSchema.parse(JSON.parse((await store.roster(rosterId))!.picks))
    expect(stored[0]).toMatchObject({ embarkedIn: 1 })
    const earlier = hash('sha256', JSON.stringify(stored), 'base64url')
    await fresh.database.update(deploymentPlans).set({ rosterUnits: earlier }).where(eq(deploymentPlans.rosterId, rosterId))
    const changed = async (userId: string) => (await read(store, userId, saved))?.unitsChanged
    expect([await changed(owner), await changed(reader)]).toEqual([false, true])
    // The reader is answered the same once the units start elsewhere.
    await saveRoster(store, owner, rosterId)
    expect([await changed(owner), await changed(reader)]).toEqual([true, true])
  })

  it('counts the layouts a player has planned towards the limit, not each plan of one or those on hidden rosters', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const [open, hidden] = [plan(await roster(store, userId)), plan(await roster(store, userId))]
    const stored = (rosterId: string, layoutId: string) => ({
      id: randomUUID(),
      userId,
      rosterId,
      rosterUnits: 'units',
      layoutId,
      side: 'attacker',
      name: '',
      placements: '{"units":[]}',
      createdAt: 1n,
      savedAt: 1n,
    })
    const full = Array.from({ length: DEPLOYMENT_PLANS_MAX - 1 }, (_, at) => stored(hidden.rosterId, `planned-${at}`))
    await fresh.database.insert(deploymentPlans).values([...full, stored(hidden.rosterId, 'planned-0')])
    expect(await store.saveDeploymentPlan(userId, open)).toBe('created')
    expect(await store.saveDeploymentPlan(userId, { ...open, layoutId: 'layout-b' })).toBe('full')
    expect(await store.saveDeploymentPlan(userId, open)).toBe('saved')
    expect(await store.deploymentPlanRosters(userId)).toEqual(expect.arrayContaining([open.rosterId, hidden.rosterId]))
    expect(await store.saveDeploymentPlan(userId, { ...open, layoutId: 'layout-b' }, [hidden.rosterId])).toBe('created')
  })

  // The service checks access before the store's transaction: a deletion landing in between must still leave no plan.
  it('stores no plan for a roster deleted after the save was checked', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    await store.deleteRoster(rosterId, owner)
    expect(await store.saveDeploymentPlan(reader, plan(rosterId))).toBe('refused')
    expect(await read(store, reader, plan(rosterId))).toBeNull()
  })

  it('stores no plan for an account whose deletion has begun', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, leaving] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    await store.deleteUserData(leaving)
    await expect(store.saveDeploymentPlan(leaving, plan(rosterId))).rejects.toThrow(/Invalid user ID$/)
    expect(await read(store, leaving, plan(rosterId))).toBeNull()
  })
})

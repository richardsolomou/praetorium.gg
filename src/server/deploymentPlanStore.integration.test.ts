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
  // The fingerprint the planner reads for a roster of TWO_UNITS, which every plan here is saved against.
  let twoUnits: string
  beforeAll(async () => {
    fresh = await freshDatabase()
    const store = new ProductOperator(fresh.database)
    twoUnits = (await store.deploymentPlanUnits(await roster(store, randomUUID())))!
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
    id: randomUUID(),
    rosterId,
    rosterUnits: twoUnits,
    layoutId: 'layout-a',
    side: 'attacker',
    name: 'Hold the left',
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

  it('keeps each plan to its own player', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, other] = [randomUUID(), randomUUID()]
    const saved = plan(await roster(store, owner))
    expect(await store.saveDeploymentPlan(owner, saved)).toBe('saved')

    expect(await store.deploymentPlan(saved.id, owner)).toMatchObject({ name: saved.name, placements: saved.placements })
    expect(await store.deploymentPlansByRoster(owner, saved.rosterId, 'layout-a')).toMatchObject([{ id: saved.id }])
    expect(await store.deploymentPlansByRoster(owner, saved.rosterId, 'layout-b')).toEqual([])
    expect(await store.deploymentPlan(saved.id, other)).toBeNull()
    expect(await store.deploymentPlansByRoster(other, saved.rosterId, 'layout-a')).toEqual([])
    expect(await store.saveDeploymentPlan(other, { ...saved, name: 'Taken' })).toBe('refused')
    // A plan stays on the roster and layout it was made for, even for its own player.
    expect(await store.saveDeploymentPlan(owner, { ...saved, layoutId: 'layout-b' })).toBe('refused')
    expect(await store.saveDeploymentPlan(owner, { ...saved, rosterId: await roster(store, owner) })).toBe('refused')
    expect(await store.deleteDeploymentPlan(saved.id, other)).toBe(false)
    expect(await store.deploymentPlan(saved.id, owner)).toMatchObject({ name: saved.name })

    expect(await store.deleteDeploymentPlan(saved.id, owner)).toBe(true)
    expect(await store.deploymentPlan(saved.id, owner)).toBeNull()
  })

  it('reopens a roster on the layout its player last saved a plan on', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    // Saves a millisecond apart, so each is the newest when it lands.
    const save = async (userId: string, saved: ReturnType<typeof plan>) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(await store.saveDeploymentPlan(userId, saved)).toBe('saved')
    }
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBeNull()
    const first = plan(rosterId)
    await save(owner, first)
    await save(owner, { ...plan(rosterId), layoutId: 'layout-b' })
    await save(reader, { ...plan(rosterId), layoutId: 'layout-c' })
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBe('layout-b')
    await save(owner, { ...first, name: 'Hold the right' })
    expect(await store.lastDeploymentPlanLayout(owner, rosterId)).toBe('layout-a')
    expect(await store.lastDeploymentPlanLayout(reader, rosterId)).toBe('layout-c')
    expect(await store.lastDeploymentPlanLayout(owner, await roster(store, owner))).toBeNull()
  })

  it('keeps the battlefield a plan was placed on, and none for a plan saved without one', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const rosterId = await roster(store, userId)
    const placed = { ...plan(rosterId), layoutFingerprint: 'board-1' }
    // Saved as a release from before fingerprints were stored saves it.
    const unplaced = plan(rosterId)
    expect(await store.saveDeploymentPlan(userId, placed)).toBe('saved')
    expect(await store.saveDeploymentPlan(userId, unplaced)).toBe('saved')
    const listed = async () =>
      Object.fromEntries(
        (await store.deploymentPlansByRoster(userId, rosterId, 'layout-a')).map((each) => [each.id, each.layoutFingerprint]),
      )
    expect(await listed()).toEqual({ [placed.id]: 'board-1', [unplaced.id]: null })
    expect(await store.deploymentPlan(unplaced.id, userId)).toMatchObject({ layoutFingerprint: null })
    // Saving it again on a fingerprinted board keeps that board.
    expect(await store.saveDeploymentPlan(userId, { ...unplaced, layoutFingerprint: 'board-2' })).toBe('saved')
    expect(await store.deploymentPlan(unplaced.id, userId)).toMatchObject({ layoutFingerprint: 'board-2' })
    expect(await listed()).toEqual({ [placed.id]: 'board-1', [unplaced.id]: 'board-2' })
  })

  it('refuses placements its schema doesn’t accept', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const saved = plan(await roster(store, userId))
    const twice = { units: [saved.placements.units[0]!, saved.placements.units[0]!] }
    const call = (placements: unknown) =>
      callProduct(fresh.database, () => {}, 'save_deployment_plan', [userId, JSON.stringify({ ...saved, placements }), '[]'])
    await expect(call(twice)).rejects.toThrow('Invalid deployment plan')
    await expect(call({ units: [{ pick: 0, models: [{ x: 1e9, y: 0, base: 'r32' }] }] })).rejects.toThrow('Invalid deployment plan')
    expect(await store.deploymentPlansByRoster(userId, saved.rosterId, 'layout-a')).toEqual([])
  })

  it('deletes every player’s plans of a roster with the roster', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const [own, read] = [plan(rosterId), plan(rosterId)]
    await store.saveDeploymentPlan(owner, own)
    await store.saveDeploymentPlan(reader, read)
    await store.deleteRoster(rosterId, owner)
    expect(await store.deploymentPlan(own.id, owner)).toBeNull()
    expect(await store.deploymentPlan(read.id, reader)).toBeNull()
  })

  it('deletes an account’s plans, and every reader’s plans of its rosters, with the account', async () => {
    const store = new ProductOperator(fresh.database)
    const [leaving, reader] = [randomUUID(), randomUUID()]
    const [theirs, readers] = [await roster(store, leaving), await roster(store, reader)]
    const [own, read, onReaders] = [plan(theirs), plan(theirs), plan(readers)]
    await store.saveDeploymentPlan(leaving, own)
    await store.saveDeploymentPlan(reader, read)
    await store.saveDeploymentPlan(leaving, onReaders)
    await store.deleteUserData(leaving)
    expect(await store.deploymentPlan(read.id, reader)).toBeNull()
    expect(await store.deploymentPlan(onReaders.id, leaving)).toBeNull()
    expect(await store.deploymentPlan(own.id, leaving)).toBeNull()
  })

  it('marks a plan stale once its roster’s units change, and never for a lock, rename, note or where units start', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const saved = plan(rosterId)
    await store.saveDeploymentPlan(reader, saved)
    const changed = async () => [
      (await store.deploymentPlan(saved.id, reader))?.unitsChanged,
      (await store.deploymentPlansByRoster(reader, rosterId, 'layout-a'))[0]?.unitsChanged,
    ]
    await store.setRosterLocked(rosterId, owner, true, Date.now())
    await store.setRosterLocked(rosterId, owner, false, Date.now())
    await saveRoster(store, owner, rosterId, { name: 'Renamed' })
    expect(await changed()).toEqual([false, false])
    // Readers read the fingerprint, so the owner's notes stay out of it.
    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"a","note":"Hold the ruins"},{"entryId":"b"}]' })
    expect(await changed()).toEqual([false, false])
    expect(await store.deploymentPlanUnits(rosterId)).toBe(twoUnits)
    // Nor can a reader tell from it that the owner changed where units start.
    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"a","embarkedIn":1},{"entryId":"b"}]' })
    expect(await changed()).toEqual([false, false])
    expect(await store.deploymentPlanUnits(rosterId)).toBe(twoUnits)

    await saveRoster(store, owner, rosterId, { picks: '[{"entryId":"b"},{"entryId":"a"}]' })
    expect(await changed()).toEqual([true, true])
    // Placements made on the units before the reorder would put each on the other unit: the save is refused.
    expect(await store.saveDeploymentPlan(reader, { ...saved, name: 'Swapped' })).toBe('changed')
    expect(await store.deploymentPlan(saved.id, reader)).toMatchObject({ name: saved.name, unitsChanged: true })
    // Saved again from the units as they are now, the plan fits them.
    const reordered = (await store.deploymentPlanUnits(rosterId))!
    expect(reordered).not.toBe(twoUnits)
    expect(await store.saveDeploymentPlan(reader, { ...saved, rosterUnits: reordered })).toBe('saved')
    expect(await changed()).toEqual([false, false])
    expect(await store.deploymentPlanUnits(randomUUID())).toBeNull()
  })

  it('still matches an owner’s plan saved when its units’ fingerprint held where they start, and tells nobody else', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    const embarked = '[{"entryId":"a","embarkedIn":1},{"entryId":"b"}]'
    const [own, theirs] = [plan(rosterId), plan(rosterId)]
    await store.saveDeploymentPlan(owner, own)
    await store.saveDeploymentPlan(reader, theirs)
    await saveRoster(store, owner, rosterId, { picks: embarked })
    // As a release from before stored it, of the picks as the roster's row holds them, their embark included.
    const stored = picksSchema.parse(JSON.parse((await store.roster(rosterId))!.picks))
    expect(stored[0]).toMatchObject({ embarkedIn: 1 })
    const earlier = hash('sha256', JSON.stringify(stored), 'base64url')
    for (const { id } of [own, theirs])
      await fresh.database.update(deploymentPlans).set({ rosterUnits: earlier }).where(eq(deploymentPlans.id, id))
    const changed = async (userId: string, { id }: { id: string }) => [
      (await store.deploymentPlansByRoster(userId, rosterId, 'layout-a'))[0]?.unitsChanged,
      (await store.deploymentPlan(id, userId))?.unitsChanged,
    ]
    expect([await changed(owner, own), await changed(reader, theirs)]).toEqual([
      [false, false],
      [true, true],
    ])
    // The reader is answered the same once the units start elsewhere.
    await saveRoster(store, owner, rosterId)
    expect([await changed(owner, own), await changed(reader, theirs)]).toEqual([
      [true, true],
      [true, true],
    ])
  })

  it('saves a plan for a player with plans on more hidden rosters than the limit allows', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const hidden = Array.from({ length: DEPLOYMENT_PLANS_MAX + 1 }, () => randomUUID())
    expect(await store.saveDeploymentPlan(userId, plan(await roster(store, userId)), hidden)).toBe('saved')
  })

  // The service checks access before the store's transaction: a deletion landing in between must still leave no plan.
  it('stores no plan for a roster deleted after the save was checked', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    await store.deleteRoster(rosterId, owner)
    expect(await store.saveDeploymentPlan(reader, plan(rosterId))).toBe('refused')
    expect(await store.deploymentPlansByRoster(reader, rosterId, 'layout-a')).toEqual([])
  })

  it('stores no plan for an account whose deletion has begun', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, leaving] = [randomUUID(), randomUUID()]
    const rosterId = await roster(store, owner)
    await store.deleteUserData(leaving)
    await expect(store.saveDeploymentPlan(leaving, plan(rosterId))).rejects.toThrow(/Invalid user ID$/)
    expect(await store.deploymentPlansByRoster(leaving, rosterId, 'layout-a')).toEqual([])
  })
})

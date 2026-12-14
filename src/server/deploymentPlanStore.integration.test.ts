import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { callProduct } from './product/dispatch'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('deployment plan store', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  const roster = async (store: ProductOperator, userId: string) => {
    const id = randomUUID()
    await store.saveRoster({
      id,
      userId,
      name: 'Planned',
      catalogueId: 'catalogue-proof',
      detachmentId: null,
      disposition: null,
      limit: 1_000,
      picks: '[{"entryId":"a"},{"entryId":"b"}]',
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      visibility: 'unlisted',
      source: 'editable',
      now: Date.now(),
    })
    return { id, version: (await store.roster(id))!.updatedAt }
  }
  const plan = ({ id: rosterId, version }: { id: string; version: number }) => ({
    id: randomUUID(),
    rosterId,
    rosterVersion: version,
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
    expect(await store.deploymentPlan(saved.id, other)).toBeNull()
    expect(await store.deploymentPlansByRoster(other, saved.rosterId, 'layout-a')).toEqual([])
    expect(await store.saveDeploymentPlan(other, { ...saved, name: 'Taken' })).toBe('refused')
    expect(await store.deleteDeploymentPlan(saved.id, other)).toBe(false)
    expect(await store.deploymentPlan(saved.id, owner)).toMatchObject({ name: saved.name })

    expect(await store.deleteDeploymentPlan(saved.id, owner)).toBe(true)
    expect(await store.deploymentPlan(saved.id, owner)).toBeNull()
  })

  it('refuses placements its schema doesn’t accept', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const saved = plan(await roster(store, userId))
    const twice = { units: [saved.placements.units[0]!, saved.placements.units[0]!] }
    const call = (placements: unknown) =>
      callProduct(fresh.database, () => {}, 'save_deployment_plan', [userId, JSON.stringify({ ...saved, placements })])
    await expect(call(twice)).rejects.toThrow('Invalid deployment plan')
    await expect(call({ units: [{ pick: 0, models: [{ x: 1e9, y: 0, base: 'r32' }] }] })).rejects.toThrow('Invalid deployment plan')
    expect(await store.deploymentPlansByRoster(userId, saved.rosterId, 'layout-a')).toEqual([])
  })

  it('deletes every player’s plans of a roster with the roster', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const planned = await roster(store, owner)
    const [own, read] = [plan(planned), plan(planned)]
    await store.saveDeploymentPlan(owner, own)
    await store.saveDeploymentPlan(reader, read)
    await store.deleteRoster(planned.id, owner)
    expect(await store.deploymentPlan(own.id, owner)).toBeNull()
    expect(await store.deploymentPlan(read.id, reader)).toBeNull()
  })

  // The service checks access and version before the store's transaction: a deletion or an edit landing in between
  // must still leave no plan.
  it('stores no plan for a roster deleted or edited after the save was checked', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, reader] = [randomUUID(), randomUUID()]
    const edited = await roster(store, owner)
    await store.setRosterLocked(edited.id, owner, true, Date.now())
    expect(await store.saveDeploymentPlan(reader, plan(edited))).toBe('changed')
    const deleted = await roster(store, owner)
    await store.deleteRoster(deleted.id, owner)
    expect(await store.saveDeploymentPlan(reader, plan(deleted))).toBe('refused')
    expect(await store.deploymentPlansByRoster(reader, deleted.id, 'layout-a')).toEqual([])
  })

  it('stores no plan for an account whose deletion has begun', async () => {
    const store = new ProductOperator(fresh.database)
    const [owner, leaving] = [randomUUID(), randomUUID()]
    const planned = await roster(store, owner)
    await store.deleteUserData(leaving)
    await expect(store.saveDeploymentPlan(leaving, plan(planned))).rejects.toThrow(/Invalid user ID$/)
    expect(await store.deploymentPlansByRoster(leaving, planned.id, 'layout-a')).toEqual([])
  })
})

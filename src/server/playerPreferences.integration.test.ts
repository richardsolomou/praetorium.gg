import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('player preferences', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
  })
  afterAll(() => fresh?.close())

  it('derives onboarding from product facts', async () => {
    const userId = randomUUID()
    const friendId = randomUUID()
    const now = Date.now()
    expect(await operator.onboardingProgress(userId)).toEqual({ completedTasks: [] })
    expect((await operator.updateOnboardingProgress(userId, { operation: 'complete', task: 'reference' })).completedTasks).toEqual([
      'reference',
    ])
    await operator.requestFriend(userId, friendId, now)
    await operator.acceptFriend(userId, friendId, now + 1)
    expect((await operator.onboardingProgress(userId)).completedTasks).toEqual(['friend', 'reference'])
  })

  it('starts rosters public, keeps a chosen default and forgets it with the account', async () => {
    const userId = randomUUID()
    const views = { pinned: ['status'], views: [{ name: 'Done', address: { status: 'finished' } }] }
    await operator.setListFilterPreferences(userId, 'battles:mine', views, Date.now())
    await operator.setListFilterPreferences(userId, 'battles:mine', { ...views, pinned: null }, Date.now())
    expect(await operator.listFilterPreferences(userId)).toEqual({ 'battles:mine': { ...views, pinned: null } })
    await expect(operator.setListFilterPreferences(userId, 'unknown' as 'battles:mine', views, Date.now())).rejects.toThrow()
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'public', battleSize: 2000 })
    await operator.setPlayerDefaults(userId, { rosterVisibility: 'private', battleSize: 1000 }, Date.now())
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'private', battleSize: 1000 })
    await expect(operator.setPlayerDefaults(userId, { rosterVisibility: 'public', battleSize: 1500 }, Date.now())).rejects.toThrow()
    await operator.deleteUserData(userId)
    expect(await operator.listFilterPreferences(userId)).toEqual({})
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'public', battleSize: 2000 })
  })
})

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { encodeSimulatorState } from '../contracts/simulatorState'
import { syncReceipts } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { app } from './app'
import { AccountRepository } from './accountRepository'
import { offlineContext } from './offlineContext'
import { productActions } from './productActions'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PreferencesService } from './services/preferencesService'

vi.mock('./app', () => ({ app: vi.fn() }))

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

  it('records a recent simulation removal once across retries and no-ops, including old sync receipts', async () => {
    const owner = randomUUID()
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const preferencesService = new PreferencesService(repository, Date.now)
    const events: unknown[] = []
    vi.mocked(app).mockReturnValue({
      service: { preferencesService },
      telemetry: { posthog: { capture: (event: unknown) => events.push(event) } },
    } as never)
    const side = (entryId: string) => ({ catalogueId: 'private-faction', pick: { entryId }, rules: {} })
    const shared = encodeSimulatorState({ v: 1, sides: [side('private-unit'), side('private-target')], swapped: false })
    const matchup = { shared, attacker: 'Private unit', defender: 'Private target' }
    await productActions.rememberMatchup(owner, matchup)
    const savedAction = { id: randomUUID(), owner, fingerprint: 'a'.repeat(64), createdAt: Date.now() }
    const remove = () => productActions.forgetMatchup(owner, { shared })
    const oldAction = { ...savedAction, id: randomUUID() }
    await fresh.database.insert(syncReceipts).values({
      ...oldAction,
      createdAt: BigInt(oldAction.createdAt),
      result: 'null',
      outcome: 'applied',
      message: '',
    })
    await offlineContext.run({ ...oldAction, identifiers: {}, wrote: false }, remove)
    expect(await preferencesService.recentMatchups(owner)).toEqual([matchup])

    await offlineContext.run({ ...savedAction, identifiers: {}, wrote: false }, remove)
    await offlineContext.run({ ...savedAction, identifiers: {}, wrote: false }, remove)
    await remove()

    expect(await preferencesService.recentMatchups(owner)).toEqual([])
    expect(events).toEqual([{ distinctId: owner, event: 'combat_simulator_recent_removed', properties: { delivery: 'sync' } }])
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

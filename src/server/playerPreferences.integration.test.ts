import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { encodeSimulatorState } from '../contracts/simulatorState'
import { listFilterPreferences, syncReceipts } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import type { App } from './app'
import { AccountRepository } from './accountRepository'
import { offlineContext } from './offlineContext'
import { productActions } from './productActions'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PreferencesService } from './services/preferencesService'

const { appFixture } = vi.hoisted(() => ({
  appFixture: vi.fn<
    () => {
      service: Pick<App['service'], 'preferencesService'>
      telemetry: { posthog: Pick<App['telemetry']['posthog'], 'capture'> }
    }
  >(),
}))
vi.mock('./app', () => ({ app: appFixture }))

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

  function recordPreferenceEvents() {
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const preferencesService = new PreferencesService(repository, Date.now)
    const events: unknown[] = []
    appFixture.mockReturnValue({
      service: { preferencesService },
      telemetry: {
        posthog: {
          capture: (event) => {
            events.push(event)
          },
        },
      },
    })
    return { events, preferencesService }
  }

  const side = (entryId: string) => ({ catalogueId: 'private-faction', pick: { entryId }, rules: {} })
  const shared = encodeSimulatorState({ v: 1, sides: [side('private-unit'), side('private-target')], swapped: false })
  const matchup = { shared, attacker: 'Private unit', defender: 'Private target' }
  const actionFor = (owner: string) => ({ id: randomUUID(), owner, fingerprint: 'a'.repeat(64), createdAt: Date.now() })

  it('replays an older removal receipt without touching the current matchup or reporting a removal', async () => {
    const owner = randomUUID()
    const { events, preferencesService } = recordPreferenceEvents()
    await productActions.rememberMatchup(owner, matchup)
    const oldAction = actionFor(owner)
    await fresh.database.insert(syncReceipts).values({
      ...oldAction,
      createdAt: BigInt(oldAction.createdAt),
      result: 'null',
      outcome: 'applied',
      message: '',
    })
    await offlineContext.run({ ...oldAction, identifiers: {}, wrote: false }, () => productActions.forgetMatchup(owner, { shared }))
    expect(await preferencesService.recentMatchups(owner)).toEqual([matchup])
    expect(events).toEqual([])
  })

  it('records a committed recent simulation removal once across an offline retry and a later no-op', async () => {
    const owner = randomUUID()
    const { events, preferencesService } = recordPreferenceEvents()
    await productActions.rememberMatchup(owner, matchup)
    const savedAction = actionFor(owner)
    const remove = () => productActions.forgetMatchup(owner, { shared })
    await offlineContext.run({ ...savedAction, identifiers: {}, wrote: false }, remove)
    await offlineContext.run({ ...savedAction, identifiers: {}, wrote: false }, remove)
    await remove()

    expect(await preferencesService.recentMatchups(owner)).toEqual([])
    expect(events).toEqual([{ distinctId: owner, event: 'combat_simulator_recent_removed', properties: { delivery: 'sync' } }])
  })

  it('records a removal committed without a sync operation as direct', async () => {
    const owner = randomUUID()
    const { events, preferencesService } = recordPreferenceEvents()
    await productActions.rememberMatchup(owner, matchup)
    await productActions.forgetMatchup(owner, { shared })

    expect(await preferencesService.recentMatchups(owner)).toEqual([])
    expect(events).toEqual([{ distinctId: owner, event: 'combat_simulator_recent_removed', properties: { delivery: 'direct' } }])
  })

  it('starts rosters public, keeps a chosen default and forgets it with the account', async () => {
    const userId = randomUUID()
    const pinned = { pinned: ['status'] }
    await operator.setListFilterPreferences(userId, 'battles:mine', pinned, Date.now())
    await operator.setListFilterPreferences(userId, 'battles:mine', { pinned: null }, Date.now())
    // Rows an older version stored, and writes an older client still sends, carry the saved views the bar no longer offers.
    const kept = { pinned: ['status'], views: [{ name: 'Done', address: { status: 'finished' } }] }
    await fresh.database.insert(listFilterPreferences).values({
      id: `${userId}:rosters:mine`,
      userId,
      scope: 'rosters:mine',
      preferences: JSON.stringify(kept),
      at: BigInt(Date.now()),
    })
    await operator.setListFilterPreferences(userId, 'battles:friends', kept, Date.now())
    expect(await operator.listFilterPreferences(userId)).toEqual({
      'battles:mine': { pinned: null },
      'battles:friends': { pinned: ['status'] },
      'rosters:mine': { pinned: ['status'] },
    })
    await expect(operator.setListFilterPreferences(userId, 'unknown' as 'battles:mine', pinned, Date.now())).rejects.toThrow()
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'public', battleSize: 2000 })
    await operator.setPlayerDefaults(userId, { rosterVisibility: 'private', battleSize: 1000 }, Date.now())
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'private', battleSize: 1000 })
    await expect(operator.setPlayerDefaults(userId, { rosterVisibility: 'public', battleSize: 1500 }, Date.now())).rejects.toThrow()
    await operator.deleteUserData(userId)
    expect(await operator.listFilterPreferences(userId)).toEqual({})
    expect(await operator.playerDefaults(userId)).toEqual({ rosterVisibility: 'public', battleSize: 2000 })
  })
})

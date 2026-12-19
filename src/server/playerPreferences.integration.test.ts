import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { decodeSimulatorState, encodeSimulatorState } from '../contracts/simulatorState'
import { listFilterPreferences, syncReceipts } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import type { App } from './app'
import { AccountRepository } from './accountRepository'
import { offlineContext } from './offlineContext'
import { productActions } from './productActions'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PreferencesService } from './services/preferencesService'
import { RosterService } from './services/rosterService'

const { appFixture } = vi.hoisted(() => ({
  appFixture: vi.fn<
    () => {
      service: Pick<App['service'], 'preferencesService' | 'rosterService'>
      telemetry: { posthog: Pick<App['telemetry']['posthog'], 'capture'> }
      factionsFor: () => Promise<{ factions: { id: string; isDefault: boolean; edition: { status: string } }[] }>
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

  it('accepts a queued completion of a retired tour without counting it', async () => {
    const userId = randomUUID()
    expect((await operator.updateOnboardingProgress(userId, { operation: 'complete', task: 'battle-replay' })).completedTasks).toEqual([])
  })

  function recordPreferenceEvents(factions: { id: string; isDefault: boolean; edition: { status: string } }[] = []) {
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const preferencesService = new PreferencesService(repository, Date.now)
    const events: unknown[] = []
    appFixture.mockReturnValue({
      service: { preferencesService, rosterService: new RosterService(repository, Date.now) },
      factionsFor: async () => ({ factions }),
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

  it('keeps the default rules version’s favourites and recent simulations when the same ones on a preview are saved or removed', async () => {
    const owner = randomUUID()
    // Space Marines on the default rules and on a preview served beside them, which players see as two factions.
    const [current, preview, gladius] = ['mfm-1-7~e0af-67df-9d63-8fb7', 'mfm-1-8~e0af-67df-9d63-8fb7', 'd2dc-693e-b491-b16d']
    recordPreferenceEvents([
      { id: current, isDefault: true, edition: { status: 'released' } },
      { id: preview, isDefault: false, edition: { status: 'preview' } },
    ])
    const pairing = (catalogueId: string) => ({
      ...matchup,
      shared: encodeSimulatorState({
        v: 1,
        sides: [{ catalogueId, pick: { entryId: 'unit' }, rules: {} }, side('private-target')],
        swapped: false,
      }),
    })
    const save = async (catalogueId: string) => {
      await productActions.setFavouriteFaction(owner, { catalogueId, favourite: true })
      await productActions.setFavouriteDetachment(owner, { catalogueId, detachmentId: gladius, favourite: true })
      await productActions.rememberMatchup(owner, pairing(catalogueId))
    }
    const remove = async (catalogueId: string) => {
      await productActions.setFavouriteFaction(owner, { catalogueId, favourite: false })
      await productActions.setFavouriteDetachment(owner, { catalogueId, detachmentId: gladius, favourite: false })
      await productActions.forgetMatchup(owner, { shared: pairing(catalogueId).shared })
    }
    const stored = async () => [
      (await operator.favouriteFactionsByUser(owner)).map((row) => row.catalogueId).toSorted(),
      (await operator.favouriteDetachmentsByUser(owner)).map((row) => row.catalogueId).toSorted(),
      (await operator.recentMatchupsByUser(owner)).map((row) => decodeSimulatorState(row.shared)?.sides[0]?.catalogueId ?? '').toSorted(),
    ]

    await save(current)
    await save(preview)
    expect(await stored()).toEqual([
      [current, preview],
      [current, preview],
      [current, preview],
    ])
    await remove(preview)
    expect(await stored()).toEqual([[current], [current], [current]])
    await save(preview)
    await remove(current)
    expect(await stored()).toEqual([[preview], [preview], [preview]])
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

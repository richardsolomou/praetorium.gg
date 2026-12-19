import { beforeEach, expect, it, vi } from 'vitest'
import { offlineActionSchemas, type OfflineActionKind } from '../contracts/offlineActions'
import { saveRosterSchema } from '../contracts/schemas'
import { encodeSimulatorState } from '../contracts/simulatorState'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { offlineActions } from './offlineActions'
import { productActions } from './productActions'
import { offlineContext } from './offlineContext'

const mocks = vi.hoisted(() => ({ capture: vi.fn(), service: {} as Record<string, ReturnType<typeof vi.fn>> }))
const seal = sealedEventRosterFixture('released')
vi.mock('./app', () => ({
  app: () => ({
    repository: { abilityRemindersByUser: async () => [], ...mocks.service },
    service: {
      ...mocks.service,
      rosterService: mocks.service,
      preferencesService: mocks.service,
      socialService: mocks.service,
      sealedEventService: mocks.service,
    },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          mocks.capture(message.distinctId, message.event, message.properties),
      },
    },
    factionsFor: async () => null,
    catalogueFor: async () => seal.catalogue,
    rulesFor: async () => seal.rules,
  }),
}))

type Case = { kind: OfflineActionKind; input: unknown; result?: unknown; method?: string; events: [string, Record<string, unknown>?][] }
const sealedEvent = {
  token: 'private-sealed-event',
  name: 'Private sealed event',
  description: '',
  visibility: 'private',
  admission: 'approval',
  playerLimit: null,
}
const side = (entryId: string) => ({ catalogueId: 'private-faction', pick: { entryId }, rules: {} })
const matchup = encodeSimulatorState({ v: 1, sides: [side('private-unit'), side('private-target')], swapped: false })
const cases: Case[] = [
  { kind: 'setOwned', input: { entryId: 'private-unit', owned: true }, events: [['player_collection_updated', { owned: true }]] },
  { kind: 'setCollectionModels', input: { entryId: 'private-unit', models: 3 }, events: [['player_collection_counted', { models: 3 }]] },
  {
    kind: 'setCollectionProgress',
    input: { entryId: 'private-unit', built: 2, painted: 1 },
    events: [['player_collection_progressed', { built: 2, painted: 1 }]],
  },
  {
    kind: 'setCollectionCountsAs',
    input: { entryId: 'private-unit', countsAs: ['private-variant'] },
    events: [['player_collection_linked', { datasheets: 1 }]],
  },
  { kind: 'setCollectionWanted', input: { entryId: 'private-unit', wanted: 2 }, events: [['player_collection_wished', { wanted: 2 }]] },
  {
    kind: 'moveCollectionWishes',
    input: { entryId: 'private-unit', models: 2 },
    events: [['player_collection_wish_moved', { models: 2 }]],
  },
  {
    kind: 'setFavouriteFaction',
    input: { catalogueId: 'private-faction', favourite: true },
    events: [['favourite_faction_updated', { favourite: true }]],
  },
  {
    kind: 'setFavouriteDetachment',
    input: { catalogueId: 'private-faction', detachmentId: 'private-detachment', favourite: true },
    events: [['favourite_detachment_updated', { favourite: true }]],
  },
  {
    kind: 'setFavouriteDatasheet',
    input: { entryId: 'private-unit', favourite: false },
    events: [['favourite_datasheet_updated', { favourite: false }]],
  },
  {
    kind: 'changeRosterTags',
    input: { kind: 'add', rosterIds: ['list'], names: ['Events'] },
    result: { tagged: { list: ['Events'] } },
    events: [['roster_tags_changed', { change: 'add', tags: 1, tagged: 1 }]],
  },
  {
    kind: 'setPlayerDefaults',
    input: { rosterVisibility: 'private', battleSize: 2000 },
    result: { rosterVisibility: 'public', battleSize: 1000 },
    events: [['player_defaults_set', { roster_visibility: 'public', battle_size: 1000 }]],
  },
  {
    kind: 'setPushNotifications',
    method: 'setPushEnabled',
    input: { enabled: true },
    result: false,
    events: [['push_notifications_updated', { enabled: false }]],
  },
  { kind: 'rememberMatchup', input: { shared: matchup, attacker: 'Private unit', defender: 'Private target' }, events: [] },
  {
    kind: 'setAbilityReminder',
    input: {
      key: 'datasheet:private',
      ability: 'Private',
      description: '',
      timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
    },
    events: [['ability_reminder_set', { timings: 1 }]],
  },
  {
    kind: 'removeAbilityReminder',
    method: 'deleteAbilityReminder',
    input: { key: 'datasheet:private' },
    events: [['ability_reminder_removed', {}]],
  },
  {
    kind: 'updateOnboardingProgress',
    input: { operation: 'complete', task: 'reference' },
    events: [['onboarding_task_completed', { task: 'reference' }]],
  },
  { kind: 'requestFriend', input: { userId: 'private-person' }, events: [['friend_request_sent']] },
  { kind: 'acceptFriend', input: { userId: 'private-person' }, events: [['friend_request_accepted']] },
  { kind: 'rejectFriend', input: { userId: 'private-person' }, events: [['friend_request_rejected']] },
  { kind: 'removeFriend', input: { userId: 'private-person' }, events: [['friendship_removed']] },
  { kind: 'acceptFriendInvite', input: { token: 'private-invite' }, events: [['friend_invite_accepted']] },
  { kind: 'createFriendInvite', input: {}, result: 'private-invite', events: [['friend_invite_created']] },
  { kind: 'cancelFriendInvite', input: {}, events: [['friend_invite_cancelled']] },
  {
    kind: 'createSealedEvent',
    method: 'createTournament',
    input: { ...sealedEvent, format: '1v1', rosterLimit: 2000, ownerPlays: true },
    result: { token: 'private-created' },
    events: [
      ['tournament_created', { visibility: 'private', admission: 'approval', format: '1v1', roster_limit: 2000, owner_plays: true }],
    ],
  },
  {
    kind: 'joinSealedEvent',
    method: 'joinSealedEvent',
    input: { token: sealedEvent.token },
    result: 'pending',
    events: [['sealed_event_joined', { status: 'pending' }]],
  },
  {
    kind: 'addSealedEventEntrants',
    method: 'addSealedEventEntrants',
    input: { token: sealedEvent.token, userIds: ['private-person'] },
    result: { added: 1 },
    events: [['sealed_event_entrants_added', { count: 1 }]],
  },
  {
    kind: 'admitSealedEventEntries',
    method: 'admitSealedEventEntries',
    input: { token: sealedEvent.token, userIds: ['private-person', 'private-other'] },
    result: { admitted: ['private-person'] },
    events: [['sealed_event_entries_admitted', { count: 1 }]],
  },
  {
    kind: 'moderateSealedEventEntry',
    method: 'moderateSealedEventEntry',
    input: { token: sealedEvent.token, userId: 'private-person', status: 'accepted' },
    events: [['sealed_event_entry_moderated', { status: 'accepted' }]],
  },
  {
    kind: 'submitSealedEventRoster',
    method: 'submitSealedEventRoster',
    input: {
      token: sealedEvent.token,
      rosterId: seal.saved.id,
      capturedRoster: saveRosterSchema.parse(seal.saved),
      catalogueRevision: seal.catalogue.index.revision,
    },
    result: { format: '2v2', requiredLimit: 1000 },
    events: [['sealed_event_roster_submitted', { format: '2v2', required_limit: 1000 }]],
  },
  {
    kind: 'setSealedEventTeamDisposition',
    method: 'setSealedEventTeamDisposition',
    input: { token: sealedEvent.token, disposition: 'private-disposition' },
    events: [['sealed_event_team_disposition_set', {}]],
  },
  {
    kind: 'setSealedEventTeamWarlord',
    method: 'setSealedEventTeamWarlord',
    input: { token: sealedEvent.token, userId: 'private-person' },
    events: [['sealed_event_team_warlord_set', {}]],
  },
  {
    kind: 'revealSealedEvent',
    method: 'revealSealedEvent',
    input: { token: sealedEvent.token },
    events: [['sealed_event_rosters_revealed']],
  },
  {
    kind: 'unsealSealedEventRoster',
    method: 'unsealSealedEventRoster',
    input: { token: sealedEvent.token, userId: 'private-person' },
    events: [['sealed_event_roster_unsealed']],
  },
  {
    kind: 'assignSealedEventRosterRequirement',
    method: 'assignSealedEventRosterRequirement',
    input: { token: sealedEvent.token, userId: 'private-person', requiredLimit: 1000 },
    result: { requiredLimit: 2000 },
    events: [['sealed_event_roster_requirement_assigned', { required_limit: 2000 }]],
  },
  {
    kind: 'assignSealedEventTeam',
    method: 'assignSealedEventTeam',
    input: { token: sealedEvent.token, userIds: ['private-person'] },
    result: { teamSize: 2 },
    events: [['sealed_event_team_assigned', { team_size: 2 }]],
  },
  {
    kind: 'chooseSealedEventSide',
    method: 'chooseSealedEventSide',
    input: { token: sealedEvent.token, side: 'pair' },
    result: { side: 'pair' },
    events: [['sealed_event_side_chosen', { side: 'pair' }]],
  },
  {
    kind: 'updateSealedEvent',
    method: 'updateSealedEvent',
    input: { ...sealedEvent, rule: { format: '1v1', rosterLimit: 1000 } },
    result: { ruleChanged: true },
    events: [
      ['tournament_updated', { visibility: 'private', admission: 'approval', player_limit_set: false }],
      ['sealed_event_updated', { format: '1v1', roster_limit: 1000 }],
    ],
  },
  {
    kind: 'updateSealedEvent',
    method: 'updateSealedEvent',
    input: sealedEvent,
    result: { ruleChanged: false },
    events: [['tournament_updated', { visibility: 'private', admission: 'approval', player_limit_set: false }]],
  },
  {
    kind: 'updateSealedEvent',
    method: 'updateSealedEvent',
    input: { token: 'private-game', rule: { format: '1v1', rosterLimit: 1000 } },
    result: { ruleChanged: true },
    events: [['sealed_event_updated', { format: '1v1', roster_limit: 1000 }]],
  },
  { kind: 'deleteSealedEvent', method: 'deleteSealedEvent', input: { token: sealedEvent.token }, events: [['sealed_event_deleted']] },
  {
    kind: 'deleteBattle',
    input: { token: 'private-battle' },
    result: 'battle-id',
    events: [['battle_deleted', { battle_id: 'battle-id' }]],
  },
  {
    kind: 'createBattle',
    input: { limit: 2000, opponentId: 'private-opponent' },
    result: { battleId: 'battle-id', token: 'private-battle' },
    events: [['battle_created', { battle_id: 'battle-id', limit: 2000, player_count: 2, casual: false, manual: false }]],
  },
  {
    kind: 'createSealedEventBattle',
    method: 'createSealedEventBattle',
    input: { token: sealedEvent.token, opponentId: 'private-person' },
    result: { battleId: 'battle-id', token: 'private-battle', format: '1v1', requiredLimit: 2000 },
    events: [['sealed_event_battle_created', { battle_id: 'battle-id', format: '1v1', required_limit: 2000 }]],
  },
]

beforeEach(() => {
  vi.resetAllMocks()
  mocks.service = { usableRoster: vi.fn().mockResolvedValue({ roster: seal.saved, lentBy: null }) }
})

it('covers every queued operation outside the database-backed removal test', () => {
  // playerPreferences.integration.test.ts covers forgetMatchup against real sync receipts, and a folder change from an app
  // before tags is refused rather than captured.
  expect([...new Set(cases.map(({ kind }) => kind))].sort()).toEqual(
    Object.keys(offlineActionSchemas)
      .filter((kind) => kind !== 'forgetMatchup' && kind !== 'changeRosterFolders')
      .sort(),
  )
})

it('refuses a folder change an app from before tags sends, telling the player to update, and captures nothing', async () => {
  const refusal = await productActions
    .changeRosterFolders('actor', { kind: 'file', rosterIds: ['list'], folderId: null })
    .catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(Response)
  expect((refusal as Response).status).toBe(409)
  expect(await (refusal as Response).text()).toMatch(/Folders are now tags/)
  expect(mocks.capture).not.toHaveBeenCalled()
})

it.each(cases)('keeps the direct $kind event contract consistent', async ({ kind, input, result, method, events }) => {
  mocks.service[method ?? kind] = vi.fn().mockResolvedValue(result)
  await productActions[kind]('actor', input)
  expect(mocks.capture.mock.calls).toEqual(events.map(([event, properties]) => ['actor', event, { ...properties, delivery: 'direct' }]))
})

it.each(cases)('captures newly committed $kind using bounded properties', async ({ kind, input, result, method, events }) => {
  mocks.service[method ?? kind] = vi.fn(async () => {
    offlineContext.getStore()!.applied = true
    return result
  })
  await offlineContext.run(
    { id: crypto.randomUUID(), owner: 'actor', fingerprint: 'fingerprint', createdAt: 100, identifiers: {}, wrote: false },
    () => offlineActions[kind]('actor', input),
  )
  expect(mocks.capture.mock.calls).toEqual(events.map(([event, properties]) => ['actor', event, { ...properties, delivery: 'sync' }]))
})

it.each(cases)('does not recapture concurrent $kind receipts', async ({ kind, input, result, method }) => {
  mocks.service[method ?? kind] = vi.fn(async () => {
    offlineContext.getStore()!.applied = false
    return result
  })
  await offlineContext.run(
    { id: crypto.randomUUID(), owner: 'actor', fingerprint: 'fingerprint', createdAt: 100, identifiers: {}, wrote: false },
    () => offlineActions[kind]('actor', input),
  )
  expect(mocks.capture).not.toHaveBeenCalled()
})

it.each(cases)('does not capture a refused $kind', async ({ kind, input, method }) => {
  mocks.service[method ?? kind] = vi.fn().mockRejectedValue(new Error('write refused'))
  await offlineContext
    .run({ id: crypto.randomUUID(), owner: 'actor', fingerprint: 'fingerprint', createdAt: 100, identifiers: {}, wrote: false }, () =>
      offlineActions[kind]('actor', input),
    )
    .catch(() => {})
  expect(mocks.capture).not.toHaveBeenCalled()
})

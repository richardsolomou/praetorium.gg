import type { RosterPick } from '../../../src/core/roster'
import tournamentLists from '../../seedPreviewTournamentLists.json' with { type: 'json' }
import {
  PREVIEW_ALLY_NAME,
  PREVIEW_CROWD,
  PREVIEW_OPPONENT_NAME,
  PREVIEW_PLAYER_NAME,
  PREVIEW_RIVAL_NAME,
  previewFaker,
} from '../previewPeople'

export const PREVIEW_EMAIL = 'preview@praetorium.gg'
export const PREVIEW_PASSWORD = 'preview-preview-preview'
export const PREVIEW_USERS = {
  preview: PREVIEW_EMAIL,
  opponent: 'opponent@praetorium.gg',
  ally: 'ally@praetorium.gg',
  rival: 'rival@praetorium.gg',
  stranger: 'stranger@praetorium.gg',
  wanderer: 'wanderer@praetorium.gg',
}

export type PreviewRoster = {
  id: string
  name: string
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string
  limit: number
  picks: readonly RosterPick[]
}

const PREVIEW_PLAYER_ROSTERS: readonly PreviewRoster[] = [
  {
    id: 'preview-necrons-cursed-skyshroud',
    name: 'Cursed Skyshroud 2K',
    catalogueId: 'b654-a18a-ea1-3bf2',
    detachmentIds: ['c4ee-83c7-812c-5ff0', '51c2-e233-ea51-14df'],
    disposition: 'purge-the-foe',
    limit: 2000,
    picks: [
      { entryId: '166f-78e9-3ef-63a0' },
      { entryId: '166f-78e9-3ef-63a0' },
      { entryId: '8948-9f32-ab71-f41e' },
      { entryId: '8948-9f32-ab71-f41e' },
      { entryId: '2b97-4d0b-44dd-ad6b' },
      { entryId: '2b97-4d0b-44dd-ad6b' },
      { entryId: '77cf-f4ac-7e36-6464', models: 3 },
      { entryId: '77cf-f4ac-7e36-6464', models: 6 },
      { entryId: 'd8f0-1727-fcdd-7ee9', models: 6 },
      { entryId: 'd8f0-1727-fcdd-7ee9', models: 6 },
      { entryId: '821d-665-499f-e895', models: 10 },
      { entryId: '6733-60f-2fbe-e3bd', toggles: { '6f49-3919-b28c-3c0d': 1 } },
      { entryId: '5c25-2188-d5fe-ef0d', models: 10 },
    ],
  },
  {
    id: 'preview-space-marines-gladius',
    name: 'Tactical Brethren 1K',
    catalogueId: 'e0af-67df-9d63-8fb7',
    detachmentIds: ['ec44-c977-f09b-3f28'],
    disposition: 'priority-assets',
    limit: 1000,
    picks: [
      { entryId: '91e3-a419-8c58-98f5', toggles: { 'a89c-b01e-ffab-8ebb': 1 } },
      { entryId: '9770-3a56-619e-f390', attachedTo: 3 },
      { entryId: 'cd69-af58-774-d387', attachedTo: 4 },
      { entryId: '85b1-eb9a-17a6-e5be' },
      { entryId: 'c432-5254-8a25-6c8a' },
      { entryId: '4c8-e877-566b-a1ee' },
      { entryId: 'fcb6-80ca-22a-4771' },
      { entryId: 'efc9-2aff-c5b-6790' },
      { entryId: '13d8-1933-472c-80ed' },
    ],
  },
  {
    id: 'preview-astra-militarum-combined-arms',
    name: 'Combined Arms 2K',
    catalogueId: 'b0ae-12a5-c84-ea45',
    detachmentIds: ['67ce-ebd5-b428-e4f7'],
    disposition: 'take-and-hold',
    limit: 2000,
    picks: [
      { entryId: 'd2de-6903-46a-f02c' },
      { entryId: 'c43b-26b5-4c4-521c' },
      { entryId: '1a39-2529-3722-60d3' },
      { entryId: '7b5-9080-f871-aff9' },
      { entryId: '7b5-9080-f871-aff9' },
      { entryId: '7b5-9080-f871-aff9' },
      { entryId: '4fb3-5033-9135-e605' },
      { entryId: '3628-3edf-659e-6405' },
      { entryId: '39a7-1ea5-9552-d4ba' },
      { entryId: '9357-7f3f-56be-3129' },
      { entryId: '9357-7f3f-56be-3129' },
      { entryId: '4071-d276-4b66-b186' },
      { entryId: '805a-7234-cf45-24fb' },
      { entryId: 'aa89-8d18-ab88-85ef' },
      { entryId: '287e-ac22-3dc3-fac0' },
      { entryId: 'c7e0-68a4-64af-88e4' },
      { entryId: '77a1-a36b-5192-b450' },
      { entryId: 'f790-9b08-1134-58b3' },
      { entryId: 'df92-e0be-df8f-73fc' },
      { entryId: 'f86e-edef-7ce6-6ded' },
    ],
  },
  {
    id: 'preview-death-guard-virulent-vectorium',
    name: 'Champions of Contagion 1K',
    catalogueId: '5108-f98-63c2-53cb',
    detachmentIds: ['fd92-8b6d-0ef2-e14d'],
    disposition: 'take-and-hold',
    limit: 1000,
    picks: [
      { entryId: '10a1-5896-98da-8c7c', toggles: { '222-fc2-845f-6aa2': 1 } },
      { entryId: '7ff5-9b50-8c58-b32e' },
      { entryId: '7ff5-9b50-8c58-b32e' },
      { entryId: '87a0-216e-215b-d3c8' },
      { entryId: 'c5ce-7c31-b5a6-1bd' },
      { entryId: '76ab-697e-17ea-5edf' },
      { entryId: 'c935-4db0-a2f-1bd8' },
      { entryId: '6ccf-b8b-fa83-8476' },
      { entryId: 'a0fc-8a48-f51e-f81b' },
    ],
  },
]

const PREVIEW_OPPONENT_ROSTERS: readonly PreviewRoster[] = [
  {
    id: 'preview-opponent-orks',
    name: 'Taktikal Stompa 2K',
    catalogueId: 'a55f-b7b3-6c65-a05f',
    detachmentIds: ['fdd5-9868-a9ee-e9f1'],
    disposition: 'reconnaissance',
    limit: 2000,
    picks: [
      { entryId: '4dc0-5822-5cfb-6a02' },
      { entryId: '473e-73f9-493d-6a0a', toggles: { 'b963-64cd-ff80-9cb5': 1 } },
      { entryId: 'c5a3-4245-9b6a-fb8' },
      { entryId: '9af5-6820-1ff2-6c01' },
      { entryId: '6c12-6df4-9d3a-2cc' },
      { entryId: '6c12-6df4-9d3a-2cc' },
      { entryId: 'bd8-4180-6880-1f45' },
    ],
  },
  {
    id: 'preview-opponent-tyranids',
    name: 'Unending Swarm 1K',
    catalogueId: 'b984-7317-81cc-20f',
    detachmentIds: ['4cd9-313f-cd9b-c85a'],
    disposition: 'take-and-hold',
    limit: 1000,
    picks: [
      { entryId: 'd160-2a74-7d96-5e9f', toggles: { 'a2d3-5a18-5a14-26ac': 1 } },
      { entryId: '16f9-9c76-2e0e-dc49' },
      { entryId: '16f9-9c76-2e0e-dc49' },
      { entryId: '210a-cb5f-b323-6cbb' },
      { entryId: 'b2fd-5fa7-ea48-c851' },
      { entryId: '53a9-7a08-b3dd-1547' },
      { entryId: 'fe7f-7bff-cc64-ef7' },
      { entryId: 'b25f-20ce-a25a-1642' },
      { entryId: 'bb17-5e67-f80d-1479' },
      { entryId: 'b6ef-5582-5c2c-c917' },
      { entryId: '2022-800a-5f81-59c3' },
    ],
  },
  {
    id: 'preview-opponent-aeldari',
    name: 'Warhost 2K',
    catalogueId: '34a5-8c7e-f468-82d1',
    detachmentIds: ['3c31-6fac-9914-827a'],
    disposition: 'reconnaissance',
    limit: 2000,
    picks: [
      { entryId: '115d-8239-dc6c-9e5d' },
      { entryId: 'bc16-e600-5fe4-92e8', toggles: { '1f60-2b04-63dc-bf59': 1 } },
      { entryId: 'acc4-30c4-39c0-71e' },
      { entryId: 'db9e-df49-2d53-3dca' },
      { entryId: 'db9e-df49-2d53-3dca' },
      { entryId: 'a203-f251-2149-a253' },
      { entryId: '860c-99de-5711-8c0' },
      { entryId: '6080-9e99-1811-9186' },
      { entryId: '6080-9e99-1811-9186' },
      { entryId: '9392-ba80-6ec0-fba0' },
      { entryId: '5e87-dba1-7036-de2a' },
      { entryId: '95d-ae5a-5668-b5b' },
      { entryId: 'd4d2-fedf-140e-3f76' },
      { entryId: 'c302-5769-871e-853b' },
      { entryId: '883a-c454-765-a743' },
      { entryId: '90de-b0ab-de85-e40b' },
      { entryId: 'e98c-b305-1b4b-f54' },
      { entryId: '6e10-c7d2-905f-1f99' },
      { entryId: '2a7d-902-33d3-f639' },
    ],
  },
  {
    id: 'preview-opponent-world-eaters',
    name: 'Berzerker Warband 1K',
    catalogueId: 'df9a-59b2-f464-59ad',
    detachmentIds: ['3490-ec82-70b3-c5cf'],
    disposition: 'purge-the-foe',
    limit: 1000,
    picks: [
      { entryId: '1cfc-2dc0-2a7a-28fe', toggles: { '3578-501d-c196-f54d': 1 } },
      { entryId: 'b250-a2f9-7098-353d' },
      { entryId: '8568-71db-b833-93d5' },
      { entryId: '96aa-4baa-2cb2-da3d' },
      { entryId: 'e213-0676-347e-9292' },
      { entryId: '891d-f175-70de-994e' },
      { entryId: 'f867-cbc9-d166-18eb' },
      { entryId: '6afa-65ac-21df-090d' },
    ],
  },
]

function rosterCopy(source: PreviewRoster, id: string): PreviewRoster {
  return { ...source, id, picks: source.picks.map((pick) => ({ ...pick })) }
}

export const PREVIEW_ROSTERS: readonly PreviewRoster[] = [
  ...PREVIEW_PLAYER_ROSTERS,
  ...PREVIEW_OPPONENT_ROSTERS.map((roster) => rosterCopy(roster, roster.id.replace('preview-opponent-', 'preview-'))),
]

/** Browser tests leave them out: loading every faction's catalogue for them stalls the shared test server. */
export const PREVIEW_TOURNAMENT_ROSTERS: readonly PreviewRoster[] =
  // TypeScript gives each pick's `vs.models` the other picks' model keys as `undefined`, which a `Record<string, number>`
  // refuses.
  process.env.LOCAL_TEST_MODE === 'true' ? [] : (tournamentLists as unknown as readonly PreviewRoster[])

const PREVIEW_ALLY_ROSTERS: readonly PreviewRoster[] = [
  rosterCopy(PREVIEW_PLAYER_ROSTERS[3]!, 'preview-ally-death-guard'),
  rosterCopy(PREVIEW_PLAYER_ROSTERS[1]!, 'preview-ally-space-marines'),
  rosterCopy(PREVIEW_PLAYER_ROSTERS[2]!, 'preview-ally-astra-militarum'),
]

const PREVIEW_RIVAL_ROSTERS: readonly PreviewRoster[] = [
  rosterCopy(PREVIEW_OPPONENT_ROSTERS[3]!, 'preview-rival-world-eaters'),
  rosterCopy(PREVIEW_OPPONENT_ROSTERS[1]!, 'preview-rival-tyranids'),
  rosterCopy(PREVIEW_OPPONENT_ROSTERS[0]!, 'preview-rival-orks'),
]

/** They know each other but not the preview login, so its public feed has strangers in it. */
const PREVIEW_STRANGER_ROSTERS: readonly PreviewRoster[] = [
  rosterCopy(PREVIEW_OPPONENT_ROSTERS[2]!, 'preview-stranger-aeldari'),
  rosterCopy(PREVIEW_PLAYER_ROSTERS[0]!, 'preview-stranger-necrons'),
]

const PREVIEW_WANDERER_ROSTERS: readonly PreviewRoster[] = [
  rosterCopy(PREVIEW_OPPONENT_ROSTERS[0]!, 'preview-wanderer-orks'),
  rosterCopy(PREVIEW_PLAYER_ROSTERS[2]!, 'preview-wanderer-astra-militarum'),
]

const STRIKE_FORCE_ROSTERS = [...PREVIEW_PLAYER_ROSTERS, ...PREVIEW_OPPONENT_ROSTERS].filter((roster) => roster.limit === 2_000)
const PREVIEW_CROWD_ACCOUNTS = PREVIEW_CROWD.map((player, index) => ({
  ...player,
  rosters: [0, 1].map((at) => rosterCopy(previewFaker.helpers.arrayElement(STRIKE_FORCE_ROSTERS), `preview-crowd-${index + 1}-${at + 1}`)),
}))

/** Browser-test stacks skip the crowd: no test reads it, and its games double every shard's seed time. */
export const SEEDED_CROWD = process.env.LOCAL_TEST_MODE === 'true' ? [] : PREVIEW_CROWD_ACCOUNTS

export const PREVIEW_ACCOUNTS = [
  {
    email: PREVIEW_USERS.preview,
    password: PREVIEW_PASSWORD,
    name: PREVIEW_PLAYER_NAME,
    rosters: [...PREVIEW_ROSTERS, ...PREVIEW_TOURNAMENT_ROSTERS],
  },
  {
    email: PREVIEW_USERS.opponent,
    password: 'opponent-opponent-opponent',
    name: PREVIEW_OPPONENT_NAME,
    rosters: PREVIEW_OPPONENT_ROSTERS,
  },
  { email: PREVIEW_USERS.ally, password: 'ally-ally-ally-ally', name: PREVIEW_ALLY_NAME, rosters: PREVIEW_ALLY_ROSTERS },
  { email: PREVIEW_USERS.rival, password: 'rival-rival-rival-rival', name: PREVIEW_RIVAL_NAME, rosters: PREVIEW_RIVAL_ROSTERS },
  { email: PREVIEW_USERS.stranger, password: 'stranger-stranger-stranger', name: 'Kieran Vale', rosters: PREVIEW_STRANGER_ROSTERS },
  { email: PREVIEW_USERS.wanderer, password: 'wanderer-wanderer-wanderer', name: 'Sam Okafor', rosters: PREVIEW_WANDERER_ROSTERS },
  ...SEEDED_CROWD,
]

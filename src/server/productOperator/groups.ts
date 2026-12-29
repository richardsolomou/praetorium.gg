import { z } from 'zod'
import { TABLE_SHAPES } from '../../core/tableShape'
import { SEALED_EVENT_ENTRY_STATUSES, parseSealedEventAllowances } from '../../core/sealedEvent'
import { GROUP_ADMISSIONS, GROUP_MEMBER_STATUSES, GROUP_ROLES, GROUP_VISIBILITIES } from '../../core/group'
import { LIST_VARIETIES } from '../../core/leagueElimination'
import { sealedEventRosterSharingSchema } from '../../contracts/sealedEventRosterSharing'
import type { ProductBase } from './client'

const orNull = <S extends z.ZodType>(schema: S) => schema.nullish().transform((value) => value ?? null)

// Empty columns read as absent, so each optional field below parses absent as its empty value.
const eventPoints = z.number().int().nullable()
const eventSharedPoints = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false)

const sealedEvent = z.object({
  token: z.string(),
  format: z.enum(TABLE_SHAPES).nullable(),
  rosterLimit: z.number().int().nullable(),
  createdAt: z.number().int(),
  revealedAt: z.number().int().nullable(),
  revealedBy: z.string().nullable(),
  allowances: z
    .string()
    .nullable()
    .transform((value) => (value === null ? null : parseSealedEventAllowances(value))),
  pointsBudget: z.number().int().nullable(),
  soloPoints: eventPoints,
  allyPoints: eventPoints,
  sharedPoints: eventSharedPoints,
  clockLimitMinutes: orNull(z.number().int()),
  playsAt: z.number().int().nullable(),
  sealBy: z.number().int().nullable(),
  remindedAt: z.number().int().nullable(),
})
const eventHost = {
  token: z.string(),
  group: z.object({ token: z.string(), name: z.string() }),
  event: sealedEvent,
}
const roundPairing = z.object({
  key: z.string(),
  round: z.number().int(),
  table: z.number().int(),
  aId: z.string(),
  bId: z.string().nullable(),
  battleToken: z.string().nullable(),
})
const leagueFixture = roundPairing.extend({
  /** Which list each player of a list elimination fixture brought, once both have chosen. */
  lists: orNull(z.tuple([z.number().int(), z.number().int()])),
})
const sealedEventEntry = z.object({
  key: z.string(),
  eventId: z.string(),
  userId: z.string(),
  status: z.enum(SEALED_EVENT_ENTRY_STATUSES),
  joinedAt: z.number().int(),
  rosterId: z.string().nullable(),
  rosterName: z.string().nullable(),
  rosterSnapshot: z.string().nullable(),
  submittedAt: z.number().int().nullable(),
  requiredLimit: z.number().int().nullable(),
  teamId: z.string().nullable(),
  startingPlan: orNull(z.string()),
})
const sealedEventRecord = z.object({
  ...eventHost,
  // The only readers of a private group's game.
  privateTo: orNull(z.array(z.string())),
  organizerIds: z.array(z.string()),
  entries: z.array(sealedEventEntry),
  teams: z.array(z.object({ teamId: z.string(), disposition: z.string() })),
  teamWarlords: z.array(z.object({ teamId: z.string(), userId: z.string() })),
  battlefields: z.array(z.object({ round: z.number().int(), table: z.number().int(), patternId: z.string(), terrainLayoutId: z.string() })),
})
const sealedEventAddress = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('group'), groupToken: z.string() }),
  z.object({ kind: z.literal('league'), groupToken: z.string() }),
  z.object({ kind: z.literal('hidden-list-game'), groupToken: z.string(), token: z.string() }),
])
const visibleSealedEvent = z.object({
  ...eventHost,
  accepted: z.number().int(),
  ownEntry: sealedEventEntry.nullable(),
  pastAt: z.number().int().nullable(),
})
const sealedEventCandidate = z.object({ token: z.string(), name: z.string(), event: sealedEvent, entries: z.array(sealedEventEntry) })
const sealedEventRoster = z.object({
  event: sealedEvent,
  entry: sealedEventEntry,
  reader: sealedEventEntry.nullable(),
  planning: z.enum(['open', 'in-battle']).nullable(),
})
const friendSealedEventRoster = z.object({
  hostToken: z.string(),
  hostName: z.string(),
  eventToken: z.string(),
  userId: z.string(),
  rosterName: z.string(),
  catalogueId: z.string(),
  revealedAt: z.number(),
})
const outdatedSealedEventEntry = z.object({ token: z.string(), name: z.string(), group: z.object({ token: z.string() }) })

const group = z.object({
  id: z.string(),
  token: z.string(),
  ownerId: z.string(),
  name: z.string(),
  description: z.string(),
  visibility: z.enum(GROUP_VISIBILITIES),
  admission: z.enum(GROUP_ADMISSIONS),
  createdAt: z.number().int(),
})
const groupMember = z.object({
  userId: z.string(),
  status: z.enum(GROUP_MEMBER_STATUSES),
  role: z.enum(GROUP_ROLES),
  joinedAt: z.number().int(),
})
const battleGroup = group.pick({ id: true, token: true, name: true })
const hiddenListGame = z.object({
  token: z.string(),
  createdAt: z.number().int(),
  pastAt: z.number().int().nullable(),
  revealedAt: z.number().int().nullable(),
  playsAt: z.number().int().nullable(),
  sealBy: z.number().int().nullable(),
  format: z.enum(TABLE_SHAPES).nullable(),
  rosterLimit: z.number().int().nullable(),
  pointsBudget: z.number().int().nullable(),
  soloPoints: eventPoints,
  allyPoints: eventPoints,
  sharedPoints: eventSharedPoints,
  players: z.array(
    z.object({ userId: z.string(), sealed: z.boolean(), teamId: z.string().nullable(), requiredLimit: z.number().int().nullable() }),
  ),
  battles: z.number().int(),
  playing: z.array(z.string()),
  played: z.array(z.tuple([z.string(), z.string()])),
})
/** Absent for a league that seals no lists. */
const leagueGame = z.object({
  token: z.string(),
  rosterLimit: z.number().int().nullable(),
  pointsBudget: z.number().int().nullable(),
  revealedAt: z.number().int().nullable(),
  sealedIds: z.array(z.string()),
})
const groupLeague = z.object({
  game: orNull(leagueGame),
  /** Absent for a round robin. */
  elimination: orNull(
    z.object({
      listsEach: z.number().int(),
      variety: z.enum(LIST_VARIETIES),
      /** Where each of a player's lists is sealed, in list order. */
      games: z.array(leagueGame),
      picks: z.array(z.object({ key: z.string(), userId: z.string(), list: z.number().int() })),
    }),
  ),
  seed: z.number().int(),
  createdAt: z.number().int(),
  publishedAt: z.number().int().nullable(),
  deadlines: z.array(z.number().int().nullable()),
  clockLimitMinutes: orNull(z.number().int()),
  players: z.array(z.object({ userId: z.string(), withdrawn: z.boolean() })),
  fixtures: z.array(leagueFixture),
})
const groupRecord = z.object({
  group: group.extend({ formerToken: orNull(z.string()) }),
  members: z.array(groupMember),
  games: z.array(hiddenListGame),
  league: groupLeague.nullable(),
  battlesRevision: z.string(),
  pastLeagues: z.array(
    groupLeague.pick({ publishedAt: true, players: true, fixtures: true, game: true }).extend({
      id: z.string(),
      endedAt: z.number().int(),
      elimination: orNull(z.object({ listsEach: z.number().int(), games: z.array(leagueGame) })),
    }),
  ),
})
const visibleGroup = z.object({
  group,
  adminIds: z.array(z.string()),
  memberCount: z.number().int(),
  battleCount: z.number().int(),
  lastBattleAt: z.number().int().nullable(),
  ownMember: groupMember.pick({ status: true, role: true }).nullable(),
})

export function withGroups<B extends ProductBase>(Base: B) {
  return class GroupOperations extends Base {
    sealedEventNames(tokens: readonly string[]) {
      return this.namesByToken('sealed_event_names', tokens)
    }

    groupNames(tokens: readonly string[]) {
      return this.namesByToken('group_names', tokens)
    }

    private async namesByToken(procedure: 'sealed_event_names' | 'group_names', tokens: readonly string[]) {
      if (!tokens.length) return new Map<string, string>()
      const pairs = await this.read(procedure, [[...new Set(tokens)]], z.array(z.tuple([z.string(), z.string()])))
      return new Map(pairs)
    }

    async sealedEventByToken(token: string, eventToken?: string, lists = true) {
      return this.read('sealed_event_by_token', [token, eventToken ?? '', lists], sealedEventRecord.nullable())
    }

    async sealedEventAddress(token: string, eventToken?: string) {
      return this.read('sealed_event_address', [token, eventToken ?? ''], sealedEventAddress.nullable())
    }

    async sealedEventsVisibleTo(userId: string | null, limit: number) {
      return this.read('sealed_events_visible_to', [userId ?? '', limit], z.array(visibleSealedEvent))
    }

    /** Null for a fixture that isn't a list elimination one, and null `lists` until both players' are chosen and sealed. */
    async eliminationFixtureLists(key: string) {
      return this.read(
        'elimination_fixture_lists',
        [key],
        z.object({ lists: z.array(z.object({ userId: z.string(), snapshot: z.string() })).nullable() }).nullable(),
      )
    }

    async claimLeagueDeadlineReminders() {
      return this.read(
        'claim_league_deadline_reminders',
        [],
        z.array(z.object({ groupToken: z.string(), round: z.number().int().positive(), recipientIds: z.array(z.string()) })),
      )
    }

    async claimFinishedLeagueRounds() {
      return this.read(
        'claim_finished_league_rounds',
        [],
        z.array(z.object({ groupToken: z.string(), round: z.number(), recipientIds: z.array(z.string()) })),
      )
    }

    async claimCompleteLeagues() {
      return this.read('claim_complete_leagues', [], z.array(z.object({ groupToken: z.string(), recipientIds: z.array(z.string()) })))
    }

    async endSettledLeagues() {
      await this.read('end_settled_leagues', [], z.null())
    }

    async groupByToken(token: string) {
      return this.read('group_by_token', [token], groupRecord.nullable())
    }

    async groupsVisibleTo(userId: string | null, limit: number) {
      return this.read('groups_visible_to', [userId ?? '', limit], z.array(visibleGroup))
    }

    async battleGroups(battleId: string, viewerId: string | null) {
      return this.read(
        'battle_groups',
        [battleId, viewerId ?? ''],
        z.object({ current: battleGroup.nullable(), options: z.array(battleGroup), locked: z.boolean() }),
      )
    }

    async groupCommand<S extends z.ZodType>(command: Record<string, unknown>, result: S): Promise<z.output<S>> {
      return this.read('group_command', [JSON.stringify(command)], result)
    }

    async sealedEntrySources(userId: string) {
      return this.read(
        'sealed_entry_sources',
        [userId],
        z.array(z.object({ hostToken: z.string(), eventToken: z.string(), rosterId: z.string() })),
      )
    }

    async outdatedSealedEventEntriesForRoster(userId: string, rosterId: string) {
      return this.read('outdated_sealed_event_entries_for_roster', [userId, rosterId], z.array(outdatedSealedEventEntry))
    }

    async friendSealedEventRosters(viewerId: string) {
      return this.read('friend_sealed_event_rosters', [viewerId], z.array(friendSealedEventRoster))
    }

    async sealedEventBattleCandidates(userId: string, participantIds: readonly string[]) {
      return this.read('sealed_event_battle_candidates', [userId, [...participantIds]], z.array(sealedEventCandidate))
    }

    async sealedEventRosters(token: string, userId: string, eventToken?: string, readerId?: string | null) {
      return this.read('sealed_event_rosters', [token, userId, eventToken ?? '', readerId ?? ''], sealedEventRoster.nullable())
    }

    async sealedEventRosterSharing(token: string, eventToken: string, userId: string) {
      return this.read('sealed_event_roster_sharing', [token, eventToken, userId], sealedEventRosterSharingSchema.nullable())
    }

    async sealedEventCommand<S extends z.ZodType>(command: Record<string, unknown>, result: S): Promise<z.output<S>> {
      const value = await this.read('sealed_event_command', [JSON.stringify(command)], z.unknown())
      if (value === 'past') throw new Response('This hidden-list game is over. Start another to play again.', { status: 409 })
      return result.parse(value)
    }
  }
}

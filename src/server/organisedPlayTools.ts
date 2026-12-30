import { z } from 'zod'
import {
  isTeamFormat,
  effectiveSealedEventAllowances,
  sealedEventAllowanceOptions,
  sealedEventPairShares,
  sealedEventTableShape,
} from '../core/sealedEvent'
import { leagueFixtureOverdue } from '../core/groupLeague'
import { createSealedEventBattleSchema, tokenSchema } from '../contracts/schemas'
import { gameReferencesFor } from '../shared/gameReferences'
import { type AgentTools, READ_ONLY_TOOL, signedInPlayer, structured } from './agentTools'
import { app } from './app'
import { agentWrites, captureMutation } from './mutationTelemetry'
import { battlePath, groupPath, hiddenListGamePath } from './pagePaths'
import { productActions } from './productActions'
import type { PraetoriumService } from './service'
import { BATTLES_PAGE } from './services/battleFeedService'

// Other players see each write, and a reseal or reported score replaces what stood before.
const WRITE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } as const

const tokenField = tokenSchema.shape.token
const eventInput = {
  token: tokenField.describe('The hidden-list game token, from list_my_events or get_my_group.'),
  eventToken: tokenField.optional().describe('eventToken from list_my_events; only an old link needs it.'),
}
const missionPackId = z
  .string()
  .min(1)
  .max(128)
  .optional()
  .describe('A mission pack id from list_reference; omit for the current pack, as the site does.')

const iso = (time: number | null | undefined) => (time == null ? null : new Date(time).toISOString())
async function currentPackId() {
  const rules = await app().rulesFor()
  return rules ? (gameReferencesFor(rules).packs[0]?.id ?? null) : null
}

type Battle = Awaited<ReturnType<PraetoriumService['battleFeedService']['battles']>>['battles'][number]

/** Without armies or images. */
const tableBattle = (battle: Battle) => ({
  token: battle.token,
  url: battlePath(battle.token),
  status: battle.status,
  players: battle.playerDetails.map(({ id, name }, at) => ({ id, name, side: battle.sides[at], score: battle.scores[at] })),
})

type SealedEvent = NonNullable<Awaited<ReturnType<PraetoriumService['sealedEventService']['sealedEvent']>>>

/** `sealedEvent` already holds back every list and pair choice before the reveal. */
export async function readEvent(token: string, eventToken: string | undefined, userId: string) {
  const sealedEvent = await app().service.sealedEventService.sealedEvent(token, userId, eventToken, await app().battleFactionsFor())
  if (!sealedEvent) throw new Response('No hidden-list game has this token.', { status: 404 })
  return sealedEvent
}

/** In the order the event asks it. */
function eventTodo(sealedEvent: SealedEvent, userId: string) {
  const entry = sealedEvent.entries.find((candidate) => candidate.userId === userId)
  const page = 'on its page (url)'
  if (entry?.status === 'rejected') return []
  if (sealedEvent.revealedAt !== null) return entry?.submitted ? ['Start a battle against another entrant with start_event_battle.'] : []
  if (!entry?.submitted) {
    if (isTeamFormat(sealedEvent.format) && !entry?.requiredLimit)
      return ['Choose your side with choose_hidden_list_side, then seal a list.']
    const by = sealedEvent.sealBy ? ` before ${iso(sealedEvent.sealBy)}` : ''
    return [`Seal a roster with submit_event_roster${by}.`]
  }
  const pair = [
    ...(entry.dispositionOwed ? [`Your pair chooses the Force Disposition it plays ${page}.`] : []),
    ...(entry.warlordOwed ? [`Your pair chooses whose Warlord leads ${page}.`] : []),
  ]
  return pair.length ? pair : ['Wait for the reveal. You can replace your sealed list with submit_event_roster until then.']
}

async function myEvents(me: string, includeOpen: boolean) {
  const { groupService, sealedEventService } = app().service
  const [groups, events] = await Promise.all([groupService.groups(me), sealedEventService.sealedEvents(me)])
  const group = (row: (typeof groups)[number]) => ({
    token: row.token,
    name: row.name,
    url: groupPath(row.token),
    visibility: row.visibility,
    admission: row.admission,
    ownerName: row.ownerName,
    members: row.memberCount,
    battles: row.battleCount,
    lastBattleAt: iso(row.lastBattleAt),
    you: row.ownMember && {
      status: row.ownMember.status,
      role: row.ownerId === me ? 'owner' : row.ownMember.role,
    },
  })
  const event = (row: (typeof events)[number]) => ({
    token: row.token,
    eventToken: row.eventToken,
    group: row.group,
    url: hiddenListGamePath(row.group.token, row.token),
    format: sealedEventTableShape(row.format),
    size: row.rosterLimit,
    pointsBudget: row.pointsBudget,
    playsAt: iso(row.playsAt),
    sealBy: iso(row.sealBy),
    revealed: row.revealedAt !== null,
    past: row.pastAt !== null,
    entrants: row.entrantCount,
    you: row.ownEntry && {
      status: row.ownEntry.status,
      sealed: row.ownEntry.submitted,
      rosterName: row.ownEntry.rosterName,
      sealAt: row.ownEntry.requiredLimit,
    },
  })
  return structured({
    groups: groups.filter((row) => row.ownMember).map(group),
    hiddenListGames: events.map(event),
    ...(includeOpen ? { openGroups: [] } : {}),
  })
}

async function myGroup(me: string, groupToken: string) {
  const instance = app()
  const factions = await instance.battleFactionsFor()
  const [found, standings, league] = await Promise.all([
    instance.service.groupService.group(groupToken, me),
    instance.service.groupResultsService.groupStandings(groupToken, me, factions),
    instance.service.groupResultsService.groupLeague(groupToken, me, factions),
  ])
  if (!found) throw new Response('No group has this token.', { status: 404 })
  const own = found.members.find((member) => member.userId === me)
  const header = {
    token: found.token,
    name: found.name,
    description: found.description,
    url: groupPath(found.token),
    visibility: found.visibility,
    admission: found.admission,
    ownerName: found.ownerName,
    you: own ? { status: own.status, role: found.ownerId === me ? 'owner' : own.role, organizer: found.organizer } : null,
  }
  // A private group's table, league and games are its members' alone, which groupStandings decides.
  if (!standings) return structured({ group: header, hidden: true, todo: own ? [] : ['Join with join_group.'] })
  const names = new Map(found.members.map((member) => [member.userId, member.name]))
  const named = (id: string | null) => (id ? { id, name: names.get(id) ?? 'A player' } : null)
  const now = Date.now()
  const games = found.games.filter((game) => game.pastAt === null)
  const elimination = league?.elimination
  // A list elimination league seals several lists each, so which one waits is on each list below instead.
  const sealedIds = elimination ? undefined : league?.game?.sealedIds
  const ownLists = elimination?.table.find((row) => row.userId === me)?.lists.flatMap((lost, at) => (lost ? [] : [at + 1])) ?? []
  const myFixtures =
    league?.published === true
      ? league.fixtures
          .filter((fixture) => fixture.aId === me || fixture.bId === me)
          .map((fixture) => {
            const opponent = fixture.aId === me ? fixture.bId : fixture.aId
            const startTool = league.game ? 'start_event_battle' : 'create_battle'
            const isUnsealed = (id: string) => {
              const slot = fixture.lists?.[id === fixture.aId ? 0 : 1]
              return elimination
                ? slot !== undefined && !elimination.games[slot - 1]!.sealedIds.includes(id)
                : sealedIds && !sealedIds.includes(id)
            }
            const waitingForRoster = [me, opponent].filter((id): id is string => id !== null && Boolean(isUnsealed(id)))
            const start =
              fixture.status === 'open' && opponent && fixture.key && !waitingForRoster.length && (!elimination || fixture.lists)
                ? league.game
                  ? { token: league.game.token, opponentId: opponent, fixtureKey: fixture.key }
                  : { opponentIds: [opponent], groupToken: found.token, fixture: fixture.key }
                : null
            return {
              round: fixture.round,
              opponent: named(opponent),
              status: fixture.status,
              deadline: iso(league.deadlines[fixture.round - 1]),
              overdue: leagueFixtureOverdue(fixture.status, league.deadlines[fixture.round - 1] ?? null, now),
              battle: fixture.battle && {
                token: fixture.battle.token,
                url: battlePath(fixture.battle.token),
                status: fixture.battle.status,
              },
              start,
              startTool: start ? startTool : null,
              waitingForRoster: waitingForRoster.map(named),
              ...(elimination
                ? {
                    lists: fixture.lists,
                    yourList: fixture.ownList,
                    pickList:
                      fixture.status === 'open' && fixture.key && fixture.ownList === null
                        ? { token: found.token, fixture: fixture.key, choices: ownLists }
                        : null,
                  }
                : {}),
            }
          })
      : []
  const inLeague = league?.players.some((entry) => entry.userId === me && !entry.withdrawn) ?? false
  return structured({
    group: header,
    members: found.members
      .filter((member) => member.status === 'accepted')
      .map((member) => ({ id: member.userId, name: member.name, role: member.userId === found.ownerId ? 'owner' : member.role })),
    ...(found.organizer
      ? {
          pendingMembers: found.members
            .filter(({ status }) => status === 'pending')
            .map(({ userId: memberId, name }) => ({ id: memberId, name })),
        }
      : {}),
    leaderboard: standings.table.rows.map((row, at) => ({
      place: at + 1,
      id: row.id,
      name: row.name,
      rating: row.rating,
      battles: row.battles,
      won: row.won,
      lost: row.lost,
      drawn: row.drawn,
    })),
    finishedBattles: standings.finished,
    recent: standings.recent.map(tableBattle),
    yourUnfinished: standings.active.map(tableBattle),
    partial: standings.partial,
    hiddenListGames: games.map((game) => ({
      token: game.token,
      url: hiddenListGamePath(found.token, game.token),
      format: sealedEventTableShape(game.format),
      size: game.rosterLimit,
      playsAt: iso(game.playsAt),
      sealBy: iso(game.sealBy),
      revealed: game.revealedAt !== null,
      players: game.players.map((entry) => ({ ...named(entry.userId)!, sealed: entry.sealed })),
    })),
    league: league && {
      published: league.published,
      complete: league.complete,
      winners: league.winnerIds.map((winnerId) => named(winnerId)!),
      clockLimitMinutes: league.clockLimitMinutes,
      hiddenListGame: league.game && {
        token: league.game.token,
        url: groupPath(found.token),
      },
      ...(elimination
        ? {
            elimination: {
              listsEach: elimination.listsEach,
              variety: elimination.variety,
              lists: elimination.games.map((game, at) => ({ list: at + 1, token: game.token, youSealed: game.sealedIds.includes(me) })),
              remaining: elimination.table.map((row) => ({
                ...named(row.userId)!,
                remaining: row.withdrawn ? 0 : row.remaining,
                eliminated: row.lists.flatMap((lost, at) => (lost ? [{ list: at + 1, round: lost.round, by: named(lost.by) }] : [])),
              })),
            },
          }
        : {}),
      ...(league.seed === null
        ? {}
        : {
            publish: {
              token: found.token,
              seed: league.seed,
              playerIds: league.players.filter(({ withdrawn }) => !withdrawn).map(({ userId: memberId }) => memberId),
            },
          }),
      players: league.players.map((entry) => ({ id: entry.userId, name: entry.name, withdrawn: entry.withdrawn })),
      table: league.table.map((row, at) => ({
        place: at + 1,
        ...named(row.userId)!,
        points: row.points,
        won: row.won,
        drawn: row.drawn,
        lost: row.lost,
        vp: row.vp,
      })),
      yourFixtures: myFixtures,
    },
    todo: [
      ...(own?.status === 'pending' ? ['Wait for an organizer to let you in.'] : []),
      ...(!own ? ['Join with join_group.'] : []),
      // Before it starts every list is owed; after, only one an organizer sent back that is still in.
      ...(elimination && own?.status === 'accepted' && !league.complete && (!league.published || inLeague)
        ? elimination.games.flatMap((game, at) =>
            game.sealedIds.includes(me) || (league.published && !ownLists.includes(at + 1))
              ? []
              : [`Seal list ${at + 1} of ${elimination.listsEach} using submit_event_roster with token ${game.token}.`],
          )
        : []),
      ...(league && !elimination && !league.published && own?.status === 'accepted' && !inLeague
        ? [
            league.game
              ? `Seal a list for the round robin using submit_event_roster with token ${league.game.token}.`
              : 'Join the draft round robin with join_league.',
          ]
        : []),
      ...games.flatMap((game) =>
        game.revealedAt === null && game.players.some((entry) => entry.userId === me && !entry.sealed)
          ? [`Seal a list for hidden-list game ${game.token}: read it with get_my_event.`]
          : [],
      ),
      ...myFixtures.flatMap((fixture) =>
        'pickList' in fixture && fixture.pickList
          ? [`Choose your list for round ${fixture.round} against ${fixture.opponent?.name} with pick_league_list.`]
          : [],
      ),
      ...myFixtures.flatMap((fixture) =>
        fixture.start
          ? [`Play your round ${fixture.round} game against ${fixture.opponent?.name} using its startTool and start arguments.`]
          : [],
      ),
    ],
  })
}

/** As the player may see it. */
async function myEvent(me: string, hostToken: string, eventToken: string | undefined) {
  const instance = app()
  const sealedEvent = await readEvent(hostToken, eventToken, me)
  const revealed = sealedEvent.revealedAt !== null
  const [rules, factions] = await Promise.all([instance.rulesFor(), instance.battleFactionsFor()])
  const mine = revealed
    ? await instance.service.sealedEventBattlesService.sealedEventBattles(
        sealedEvent.token,
        sealedEvent.eventToken,
        { limit: BATTLES_PAGE, filter: { player: { in: [me], out: [] } } },
        rules,
        factions,
        me,
      )
    : { battles: [] }
  const names = new Map(sealedEvent.entries.map((entry) => [entry.userId, entry.name]))
  const named = (id: string | null) => (id ? { id, name: names.get(id) ?? 'A player' } : null)
  const entry = sealedEvent.entries.find((candidate) => candidate.userId === me)
  const format = sealedEventTableShape(sealedEvent.format)
  const allows = sealedEvent.rosterLimit
    ? sealedEventAllowanceOptions(format, sealedEvent.rosterLimit).filter((option) =>
        effectiveSealedEventAllowances(format, sealedEvent.rosterLimit!, sealedEvent.allowances).includes(option.id),
      )
    : []
  return structured({
    token: sealedEvent.token,
    eventToken: sealedEvent.eventToken,
    group: sealedEvent.group,
    url: hiddenListGamePath(sealedEvent.group.token, sealedEvent.token),
    organizer: sealedEvent.organizer,
    rules: {
      format,
      size: sealedEvent.rosterLimit,
      pointsBudget: sealedEvent.pointsBudget,
      soloPoints: sealedEvent.soloPoints,
      allyPoints: sealedEvent.allyPoints,
      alliesSplitPoints: sealedEventPairShares(sealedEvent),
      allows: allows.map((option) => option.label),
      clockLimitMinutes: sealedEvent.clockLimitMinutes,
    },
    playsAt: iso(sealedEvent.playsAt),
    sealBy: iso(sealedEvent.sealBy),
    revealedAt: iso(sealedEvent.revealedAt),
    you: entry
      ? {
          status: entry.status,
          sealed: entry.submitted,
          rosterName: entry.rosterName,
          sealAt: entry.requiredLimit,
          teamId: entry.teamId,
          // Only your own pair's choices reach you before the reveal.
          team: entry.team && { disposition: entry.team.disposition, warlord: named(entry.team.warlord) },
        }
      : null,
    entrants: sealedEvent.entries.map((other) => ({
      id: other.userId,
      name: other.name,
      status: other.status,
      sealed: other.submitted,
      teamId: other.teamId,
      // Repeated here, not trusted from upstream alone: a list's army is never shown before the reveal.
      army:
        revealed && other.army
          ? {
              name: other.army.name,
              faction: other.armyFaction ? { slug: other.armyFaction.slug, name: other.armyFaction.displayName } : null,
              detachments: other.army.detachments.map((detachment) => detachment.name),
              disposition: other.army.disposition,
              points: other.army.points,
            }
          : null,
    })),
    yourBattles: mine.battles.map(tableBattle),
    todo: eventTodo(sealedEvent, me),
  })
}

export function registerOrganisedPlayTools(server: AgentTools, userId: string | null) {
  const player = () => signedInPlayer(userId)
  const write = (work: (owner: string) => Promise<Record<string, unknown>>) =>
    agentWrites.run(true, async () => structured(await work(player())))

  server.registerTool(
    'list_my_events',
    {
      title: 'List my groups and hidden-list games',
      description:
        "Lists the signed-in player's groups and hidden-list games (a group's game where everyone seals a list in secret before the reveal), each with its token, url and your place in it. A group adds how many members and battles it has and when it last played; a hidden-list game adds its dates, whether you sealed a list, and the size you seal at. Every group is private, so one you are not in is never listed. Read one with get_my_group or get_my_event. Requires mcp:read.",
      inputSchema: { includeOpen: z.boolean().default(false).describe('No longer used: every group is private. Leave it out.') },
      annotations: READ_ONLY_TOOL,
    },
    async ({ includeOpen }) => myEvents(player(), includeOpen),
  )

  server.registerTool(
    'get_my_group',
    {
      title: 'Read one of my groups',
      description:
        "Returns a group as its page shows it to the signed-in player: members (ids for create_battle's opponentIds), the leaderboard, recent finished games and your unfinished ones, its current hidden-list games, and its round robin (league) with the table, your fixtures, and once every game is played its winners. An open fixture names the tool in startTool and its arguments in start. A private group shows only its name until you are a member. Requires mcp:read.",
      inputSchema: { token: tokenField.describe('The group token, from list_my_events or its invite link.') },
      annotations: READ_ONLY_TOOL,
    },
    async ({ token: groupToken }) => myGroup(player(), groupToken),
  )

  server.registerTool(
    'get_my_event',
    {
      title: 'Read a hidden-list game',
      description:
        "Returns a hidden-list game as the signed-in player may see it: rules (format, size, points, what lists may break), dates, entrants with whether each sealed, your entry, your battles in it, and todo: what you still need to do. Before the reveal nobody's list is shown but your own name for it. Requires mcp:read.",
      inputSchema: eventInput,
      annotations: READ_ONLY_TOOL,
    },
    async ({ token: hostToken, eventToken }) => myEvent(player(), hostToken, eventToken),
  )

  server.registerTool(
    'join_group',
    {
      title: 'Join a group',
      description:
        'Joins a group at once by its token, as its invite link does. Every group is private, so the player needs its link. Requires mcp:write.',
      inputSchema: { token: tokenField.describe('The group token, from its invite link.') },
      annotations: WRITE,
    },
    ({ token: groupToken }) =>
      write(async (owner) => {
        const status = await app().service.groupService.joinGroup(groupToken, owner)
        captureMutation(owner, 'group_joined', { status })
        return { status, url: groupPath(groupToken) }
      }),
  )

  server.registerTool(
    'join_league',
    {
      title: "Join a group's round robin",
      description:
        'Joins the draft round robin of a group you are a member of. Nobody can join once an organizer publishes its fixtures. Requires mcp:write.',
      inputSchema: { token: tokenField.describe('The group token.') },
      annotations: WRITE,
    },
    ({ token: groupToken }) =>
      write(async (owner) => {
        await app().service.groupService.joinLeague(groupToken, owner)
        captureMutation(owner, 'group_league_joined')
        return { joined: true, url: groupPath(groupToken) }
      }),
  )

  server.registerTool(
    'submit_event_roster',
    {
      title: 'Seal my roster for a hidden-list game',
      description:
        "Seals one of the signed-in player's saved or borrowed rosters for a hidden-list game, or replaces the list sealed before, with the site's checks: battle size, points, the game's house rules, a Warlord, and the roster deadline. Sealing stores a copy; later edits to the saved roster don't change it. Before the reveal only you and an assigned ally can read it. A player who plays alone fixes their Force Disposition by sealing it: when the list offers several, ask which and pass it. Check a saved roster with get_my_roster or open the borrowed roster link from list_borrowed_rosters. Seal only after the player confirms. Requires mcp:write.",
      inputSchema: {
        ...eventInput,
        rosterId: z.string().min(1).max(128).describe('A roster id from list_my_rosters or list_borrowed_rosters.'),
        disposition: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe(
            'The Force Disposition id the list plays for the event, one its detachments offer; a pair chooses theirs on the event page instead.',
          ),
      },
      annotations: WRITE,
    },
    ({ token: hostToken, eventToken, rosterId, disposition }) =>
      write(async (owner) => {
        await productActions.submitSealedEventRoster(owner, { token: hostToken, eventToken, rosterId, disposition })
        return { sealed: true, rosterId }
      }),
  )

  server.registerTool(
    'start_event_battle',
    {
      title: 'Start my hidden-list game battle',
      description:
        "Starts the battle for a revealed hidden-list game with both sealed lists attached, as Start battle on its page does, and returns its token for get_my_battle and submit_battle_action. Name the opponent from get_my_event's entrants, and for a team game the ally and second opponent too. For a round robin with sealed lists, pass the fixtureKey, token and opponentId from get_my_group. Requires mcp:write.",
      inputSchema: {
        ...eventInput,
        opponentId: z.string().min(1).max(128).describe('An entrant id from get_my_event.'),
        allyId: z.string().min(1).max(128).optional().describe('Your ally in a 2v1 or 2v2 game.'),
        secondOpponentId: z.string().min(1).max(128).optional().describe('The second opposing player in a 2v1 or 2v2 game.'),
        missionPackId,
        fixtureKey: createSealedEventBattleSchema.shape.fixtureKey.describe('The sealed round robin fixture key from get_my_group.'),
      },
      annotations: WRITE,
    },
    ({ token: hostToken, eventToken, opponentId, allyId, secondOpponentId, missionPackId: packId, fixtureKey }) =>
      write(async (owner) => {
        const { token: battleToken } = await productActions.createSealedEventBattle(owner, {
          token: hostToken,
          eventToken,
          opponentId,
          allyId,
          secondOpponentId,
          fixtureKey,
          missionPackId: packId ?? (await currentPackId()),
        })
        return { token: battleToken, url: battlePath(battleToken) }
      }),
  )
}

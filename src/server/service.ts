import { byId } from '../core/collections'
import {
  guestSeatId,
  isPracticeSeat,
  newBattleSeats,
  playedSeatName,
  type NewBattlePlayers,
  type CreateBattleInput,
} from '../core/newBattle'
import { type BattlebaseBattle, battlebaseBattleImport, battlebaseBattleSchema } from '../core/battlebaseBattle'
import { BCP_GUEST_NAME, type BcpTable, bcpTableCommands } from '../core/bcpBattle'
import { matchingSealedEventBattles } from '../shared/sealedEventBattleOptions'
import type { BattleFaction } from '../shared/battleSummary'
import { offlineIdentifier, offlineContext } from './offlineContext'
import {
  withRulesCards,
  hydrateAuthoritativeAwards,
  resolvedMissionForSide,
  battleViewRules,
  battleRulesRefusal,
} from '../shared/battleRules'
import { battleFoldArgs, visibleBattleLog } from '../core/offlineBattle'
import type { BattleWorkspace } from '../contracts/battleWorkspace'
import { randomUUID } from 'node:crypto'
import { connectedOperationFingerprint } from './connectedOperation'
import { randomToken } from './random'
import {
  actingSeat,
  battleCapacity,
  type BattleEndReason,
  type Command,
  commandArmy,
  factionOnlyFormat,
  allowsFactionOnly,
  isGameSize,
  fieldedPicks,
  mayRebase,
  reduceBattle,
  rebasesOver,
  type Roster,
  type SubmitResult,
  type BattleState,
  type PlayerId,
  undrawnSecondaries,
  openPlaces,
  setupOpen,
  pointsBudgetOf,
  pointsSpent,
} from '../core/battle'
import { splitUnitPicks } from '../core/unitSplit'
import { type BattleView, battleView, saysOffLeaderboard } from '../core/battleView'
import { battleReport, type ReportEntry } from '../core/battleReport'
import { type BattleClock } from '../core/battleClock'
import { ROSTER_NOT_USABLE } from '../core/rosterUse'
import { battleLogThroughSeq, battleTimeline, drawMoments, type ReplayPoint } from '../core/battleReplay'
import { compactSentFrames, type SentFrame, sentFrame } from '../core/replayFrames'
import type { WebPushSubscription } from '../core/notifications'
import { refuse } from '../core/battlePrimitives'
import { REPLAY_BATCH_SIZE } from '../contracts/battles'
import { type BattleMissionRules, type BattleReadRules, type LoadedRules } from '../shared/rules'
import type { Mission } from '../shared/rulesCards'
import { type Notifier, silentNotifier } from './pushNotifier'
import { SealedEventService } from './services/sealedEventService'
import { SealedEventResultsService } from './services/sealedEventResultsService'
import { GroupService } from './services/groupService'
import { GroupResultsService } from './services/groupResultsService'
import { RosterService } from './services/rosterService'
import { SocialService } from './services/socialService'
import { BattleFeedService } from './services/battleFeedService'
import { StandingsService } from './services/standingsService'
import { AdminLeaderboardService } from './services/adminLeaderboardService'
import { ProfileService } from './services/profileService'
import { PreferencesService } from './services/preferencesService'
import { BattleClocks } from './battleClocks'
import { actingSeatIn, foldHistory, mayWatch, mustFindBattle, isSeated, refereeIdIn, reportScore } from './services/battleHistory'
import { StandingsRefresh } from './standingsRefresh'
import type { ScoringDraft } from '../core/scoringDraft'
import type { BattleHistory, RepositoryPort } from './productRepository'
import { servedBattleLog } from './savedPicks'

/**
 * `mission` is the viewer's, for the screens that are about them. `missions` is every
 * side's, because a ceiling is enforced against the side being scored, either player
 * may record a settlement for the side the turn came back to, and a side nobody signs
 * in to has its cards settled by the table facing it.
 */
type SeatedScreen = {
  kind: 'battle'
  view: BattleView
  clock: BattleClock
  mission: Mission | null
  missions: { side: number; mission: Mission | null }[]
  timeline?: ReplayPoint[]
}
type SpectatorScreen = {
  kind: 'spectator'
  view: BattleView
  clock: BattleClock
  missions: { side: number; mission: Mission | null }[]
  report: ReturnType<typeof battleReport>
  timeline: ReplayPoint[]
}
type ReplayFrame = Pick<SpectatorScreen, 'view' | 'clock' | 'missions' | 'report'> & { kind: 'replay' }

/**
 * A link resolves to a seated screen, a spectator screen, or nothing.
 *
 * There is no fourth answer offering a seat. A battle names everyone in it at the
 * moment it is created, so no chair is ever standing empty for a link to fill.
 */
type BattleScreen = SeatedScreen | SpectatorScreen | { kind: 'unavailable' }

const SPECTATOR_ID = ''

/** Each side's players in seating order: one or two a side, so a duel, a 2v1 either way round, or doubles. */
type RefereeBattleInput = { groupToken: string; sides: [string[], string[]]; missionPackId: string | null }

/**
 * What a command answers: what happened to it, and what the battle now is.
 *
 * The screen comes back with the answer because the client's next command is
 * conditional on this one having landed. Left to learn that from the refetch a
 * round trip later, a page acts on a view it has already changed — sending a seq
 * from before its own command, or naming the wrong command to undo.
 */
type SubmitAnswer = {
  result: SubmitResult
  screen: SeatedScreen
  battleId: string
  applied?: boolean
  finished?: BattleEndReason
  /** Set when this command turned a draft into a battle for the first time: begun, or every place filled and every army chosen. */
  filled?: true
  /** Set when this command turned a battle scored by hand into one that deals its missions. */
  dealt?: true
}
type SubmitArgs = [
  token: string,
  userId: string,
  expectedSeq: number,
  command: Command,
  rules?: LoadedRules | null,
  sync?: { operationId: string; fingerprint: string; recordedAt: number },
  /** False for a command checked against the history at `expectedSeq` alone, which must land there or answer stale. */
  rebase?: boolean,
  /**
   * The ID the sending device gave a connected command, which it queues the command under if the answer is lost, so the
   * replay lands as this command rather than a second one (`connectedOperationFingerprint`).
   */
  operationId?: string,
]

export class PraetoriumService {
  private readonly clocks = new BattleClocks()
  readonly sealedEventService: SealedEventService
  readonly sealedEventResultsService: SealedEventResultsService
  readonly groupService: GroupService
  readonly groupResultsService: GroupResultsService
  readonly rosterService: RosterService
  readonly socialService: SocialService
  readonly battleFeedService: BattleFeedService
  readonly standingsService: StandingsService
  readonly adminLeaderboardService: AdminLeaderboardService
  readonly profileService: ProfileService
  readonly preferencesService: PreferencesService

  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly randomIndex: (limit: number) => number,
    private readonly notifier: Notifier = silentNotifier,
    battleFactions: () => Promise<readonly BattleFaction[]> = async () => [],
    archived: (catalogueId: string) => Promise<boolean> = async () => false,
    unheldRulesVersion: (catalogueId: string) => Promise<boolean> = async () => false,
    freezeFielded: (roster: Roster) => Promise<Roster> = async (roster) => roster,
    /** Freezes, off the click, an army a battle fielded without a freeze (`freezeFieldedLater` through `combatFreezeQueue`). */
    private readonly freezeLater: (battleId: string, rosterSeq?: number) => void = () => {},
    /** A sealed list with its units' books, where it was sealed before they were frozen (`withCurrentAlliedBooks`). */
    alliedBooks: (roster: Roster) => Promise<Roster> = async (roster) => roster,
    /** The fingerprint of the battlefield a deployment plan's layout key serves now (`planBattlefieldDigest`). */
    planBattlefield: (layoutKey: string) => Promise<string | null> = async () => null,
  ) {
    const standingsRefresh = new StandingsRefresh(repository, battleFactions)
    this.sealedEventService = new SealedEventService(
      repository,
      clock,
      notifier,
      unheldRulesVersion,
      freezeFielded,
      freezeLater,
      alliedBooks,
    )
    this.groupService = new GroupService(repository, clock, notifier)
    this.rosterService = new RosterService(repository, clock, archived, planBattlefield)
    this.socialService = new SocialService(repository, clock, notifier)
    this.battleFeedService = new BattleFeedService(repository, clock, standingsRefresh)
    this.sealedEventResultsService = new SealedEventResultsService(
      repository,
      clock,
      notifier,
      this.sealedEventService,
      this.battleFeedService,
    )
    this.groupResultsService = new GroupResultsService(repository, clock, this.groupService, this.battleFeedService)
    this.standingsService = new StandingsService(repository, clock, battleFactions, standingsRefresh, this.sealedEventResultsService)
    this.adminLeaderboardService = new AdminLeaderboardService(repository, standingsRefresh)
    this.profileService = new ProfileService(repository, this.battleFeedService, clock)
    this.preferencesService = new PreferencesService(repository, clock)
  }

  userById(id: string) {
    return this.repository.userById(id)
  }

  registerWebPushSubscription(userId: string, subscription: WebPushSubscription) {
    return this.repository.registerWebPushSubscription({ userId, subscription, now: this.clock() })
  }

  /**
   * `quiet` skips telling the invited players, for a battle an organizer starts on their behalf. `refereeId` appoints a
   * group organizer who referees it from no seat, which only `refereeBattle` checks and asks for.
   */
  async createBattle(
    userId: string,
    input?: string | CreateBattleInput,
    { quiet = false, refereeId }: { quiet?: boolean; refereeId?: string } = {},
  ) {
    const settings =
      typeof input === 'object' ? { ...input, limit: input.limit ?? null } : { limit: null, missionPackId: null, manual: false }
    const { allyIds, opponentIds, invited } = newBattleSeats(input)
    // One query for everyone named rather than one apiece, and both reads at once:
    // who exists and who may be invited are independent questions.
    const [known, invitable] = await Promise.all([this.repository.namesByIds(invited), this.socialService.opponents(userId)])
    if (new Set(invited).size !== invited.length || invited.some((id) => id === userId || !known.has(id))) {
      throw new Response('choose an opponent', { status: 400 })
    }
    const allowed = byId(invitable)
    // Joining a group is consent to play its members, so a group game needs no friendship; the product database checks membership again.
    const groupToken = typeof input === 'object' ? input.groupToken : undefined
    const {
      id: groupId = null,
      group = null,
      league = null,
    } = (groupToken && (await this.groupService.groupWithLeague(groupToken, userId))) || {}
    if (groupToken) {
      const members = new Set(group?.members.filter((member) => member.status === 'accepted').map((member) => member.userId))
      if (!group || !members.has(userId) || invited.some((id) => !members.has(id)))
        throw new Response('a group game is played between its members', { status: 403 })
    } else if (invited.some((id) => !allowed.has(id))) throw new Response('battle players must be your friends', { status: 403 })
    // The product database checks the rest of a fixture: its two players, both still in the league, and its group.
    const fixtureKey = typeof input === 'object' ? input.fixture : undefined
    const fixture = fixtureKey ? league?.fixtures.find((candidate) => candidate.key === fixtureKey) : undefined
    if (fixtureKey && (!fixture || fixture.battleToken !== null || ![fixture.aId, fixture.bId].includes(userId)))
      throw new Response('this fixture is not yours to start, or has already started', { status: 409 })
    // How many chairs a battle has is `battleCapacity`'s to say, here as everywhere.
    if (invited.length >= battleCapacity({ teamBattle: true, playerCount: 4 }))
      throw new Response('a battle seats four players at most', { status: 400 })
    // A battle started alone is a draft, which `startDraft` makes; this path seats its whole table.
    if (!opponentIds.length) throw new Response('choose an opponent', { status: 400 })
    if (!group && invited.length && (typeof input !== 'object' || !input.casual)) {
      const sealedEventMatches = await this.sealedEventBattleOptions(userId, input)
      if (sealedEventMatches.length) {
        throw new Response('start this matchup from its event page, or confirm a casual battle', { status: 409 })
      }
    }
    const token = offlineIdentifier('battleToken', randomToken)
    const id = offlineIdentifier('battleId', randomUUID)
    await this.repository.createBattle({
      id,
      token,
      userId,
      allyIds,
      opponentIds,
      initialCommands: [
        {
          kind: 'configure-battle',
          limit: settings.limit,
          missionPackId: settings.manual ? null : settings.missionPackId,
          terrainLayoutId: null,
          twistId: null,
          teamBattle: invited.length >= 2,
          playerCount: (invited.length + 1) as 2 | 3 | 4,
          sizeFromSides: true,
          clockLimitMinutes: null,
          ...(settings.manual ? { manual: true } : {}),
        },
        ...(groupId ? [{ kind: 'set-battle-group' as const, groupId }] : []),
        ...(refereeId ? [{ kind: 'appoint-referee' as const, refereeId }] : []),
        ...(fixture && league?.clockLimitMinutes ? [{ kind: 'fix-clock' as const, minutes: league.clockLimitMinutes }] : []),
      ],
      now: offlineContext.getStore()?.createdAt ?? this.clock(),
      fixtureKey,
    })
    if (!quiet)
      this.notifier.notify([{ kind: 'battle-created', actorId: userId, recipientIds: invited, battleToken: token, sealedEvent: false }])
    return { battleId: id, token }
  }

  /** Records a league fixture's final score for a game that wasn't tracked here; an unstarted fixture gets its battle now, seated as drawn. */
  async reportFixtureResult(groupToken: string, fixtureKey: string, vp: [number, number], missionPackId: string | null, userId: string) {
    const { group = null, league = null } = (await this.groupService.groupWithLeague(groupToken, userId)) ?? {}
    if (!group?.organizer) throw new Response('only the group’s organizers can enter a league score', { status: 403 })
    const fixture = league?.publishedAt === null ? undefined : league?.fixtures.find((candidate) => candidate.key === fixtureKey)
    if (!fixture?.bId) throw new Response('no such fixture in this league', { status: 404 })
    // A league that sealed lists plays every fixture with them, so its battle starts from its game as a player's would.
    const token =
      fixture.battleToken ??
      (league!.game
        ? await this.sealedEventService.createSealedEventBattle(
            fixture.aId,
            league!.game.token,
            fixture.bId,
            missionPackId,
            undefined,
            undefined,
            undefined,
            undefined,
            fixtureKey,
            true,
          )
        : await this.createBattle(
            fixture.aId,
            { opponentIds: [fixture.bId], missionPackId, groupToken, fixture: fixtureKey },
            { quiet: true },
          )
      ).token
    await reportScore(this.repository, {
      token,
      players: [fixture.aId, fixture.bId],
      vp,
      userId,
      organizer: true,
      now: this.clock(),
    })
  }

  /**
   * A group organizer seats other members on both sides and referees the game from their own device. Joining a group is
   * consent to play its members, so the players are seated straight away and told, as for any group game. The first
   * player of the first side opens it, with their partner beside them, so the table is set as it would be for them.
   */
  async refereeBattle(refereeId: string, { groupToken, sides, missionPackId }: RefereeBattleInput) {
    const { group = null } = (await this.groupService.groupWithLeague(groupToken, refereeId)) ?? {}
    if (!group?.organizer) throw new Response('only the group’s organizers can referee a game', { status: 403 })
    const members = new Set(group.members.filter((member) => member.status === 'accepted').map((member) => member.userId))
    const playerIds = sides.flat()
    if (sides.some((side) => side.length < 1 || side.length > 2))
      throw new Response('a refereed game seats one or two players a side', { status: 400 })
    if (new Set(playerIds).size !== playerIds.length || playerIds.some((id) => id === refereeId || !members.has(id)))
      throw new Response('a referee seats other members of the group, each once', { status: 403 })
    const [[opener, allyId], opponentIds] = sides as [[string, string?], string[]]
    const battle = await this.createBattle(
      opener,
      { ...(allyId ? { allyId } : {}), opponentIds, missionPackId, groupToken },
      { quiet: true, refereeId },
    )
    this.notifier.notify([
      {
        kind: 'battle-created',
        actorId: refereeId,
        recipientIds: playerIds,
        battleToken: battle.token,
        sealedEvent: false,
        refereed: true,
      },
    ])
    return battle
  }

  /**
   * The seated player the battle's referee fields a list for: the one they name, or else the seat they act from. Null
   * when the sender is seated or doesn't referee, so they field lists as any player does.
   */
  async refereeFieldsFor(token: string, userId: string, playerId?: string) {
    const history = await mustFindBattle(this.repository, token)
    if (isSeated(history, userId)) return null
    const actor = await this.actingSeat(history, userId)
    const player = playerId ?? actor
    return actor && player && isSeated(history, player) ? player : null
  }

  /**
   * The size of the army the battle's creator fields for `playerId` from its faction and Detachments alone: the table's
   * (`factionOnlyFormat`), or else the game size the sender names in `requestedLimit`. Only the creator sends one, while
   * they set up a duel whose every other place they play, for either side; a seat a player or guest holds fields that
   * player's own list, and a referee fields the players' lists. It checks the history at `expectedSeq`, the one the
   * sender saw, and the append, which never rebases it, lands there or answers stale with the current battle, so an army
   * fielded meanwhile is never replaced.
   */
  async factionOnlyArmyFormat(token: string, userId: string, playerId: string, expectedSeq: number, requestedLimit?: number) {
    const history = await mustFindBattle(this.repository, token)
    const notYours = () => new Response('only a place you play takes an army from its faction and detachment', { status: 403 })
    const target = history.players.find((player) => player.id === playerId)
    if (history.players[0]?.id !== userId || !target) throw notYours()
    // A sequence past the log was never seen, so nothing was checked there: the log could reach it before the append.
    if (expectedSeq > (history.log.at(-1)?.seq ?? 0)) throw new Response('that battle sequence has not happened yet', { status: 409 })
    const state = foldHistory({ ...history, log: battleLogThroughSeq(history.log, expectedSeq) })
    if (!setupOpen(state)) throw new Response('the battle has started', { status: 409 })
    if (state.settings.teamBattle) throw new Response('every army in a team battle needs a list', { status: 409 })
    // A creator still alone at the table has not chosen to track both sides yet.
    if (!allowsFactionOnly({ settings: state.settings, players: history.players })) throw notYours()
    if (state.players.find((player) => player.id === playerId)?.roster)
      throw new Response(`${ROSTER_NOT_USABLE}: that place already has an army; remove it first`, { status: 409 })
    const format = factionOnlyFormat(state)
    if (format) {
      if (requestedLimit !== undefined && requestedLimit !== format.limit)
        throw new Response('that battle size does not match the table', { status: 409 })
      return format
    }
    if (requestedLimit === undefined || !isGameSize(requestedLimit)) throw new Response('choose a battle size', { status: 409 })
    return { limit: requestedLimit, pointsBudget: null }
  }

  /**
   * A new battle with only its creator at the table, which the other places join later. Starting another while the
   * creator still has one they have done nothing with hands that one back instead of piling up drafts.
   */
  async startDraft(userId: string, missionPackId: string | null) {
    const token = randomToken()
    const id = randomUUID()
    const battle = await this.repository.createBattle({
      id,
      token,
      userId,
      draft: true,
      initialCommands: [
        {
          kind: 'configure-battle',
          limit: null,
          missionPackId,
          terrainLayoutId: null,
          twistId: null,
          teamBattle: false,
          playerCount: 2,
          places: [1, 1],
          sizeFromSides: true,
          clockLimitMinutes: null,
        },
      ],
      now: this.clock(),
    })
    return { battleId: battle.id, token: battle.token, reused: battle.id !== id }
  }

  /** The link that joins this battle's open places, made the first time it is shared. */
  async shareBattle(token: string, userId: string) {
    const seats = await this.mustSeat(token, userId)
    const shared = await this.repository.battleInvite(seats.battle.id, userId, randomToken())
    if (!shared) throw new Response('only a player in this battle can share it', { status: 403 })
    return { battleId: seats.battle.id, invite: shared.invite }
  }

  /** Sends a friend the battle's link as a notice; they join through it like anyone else who opens it. */
  async inviteToBattle(token: string, userId: string, friendId: string) {
    const [seats, friends] = await Promise.all([this.mustSeat(token, userId), this.socialService.opponents(userId)])
    if (!friends.some((friend) => friend.id === friendId)) throw new Response('invite one of your friends', { status: 403 })
    if (seats.players.some((player) => player.id === friendId)) throw new Response('they are already in this battle', { status: 409 })
    const shared = await this.repository.battleInvite(seats.battle.id, userId, randomToken(), friendId)
    if (!shared) throw new Response('only a player in this battle can invite someone', { status: 403 })
    this.notifier.notify([
      { kind: 'battle-created', actorId: userId, recipientIds: [friendId], battleToken: token, sealedEvent: false, invite: shared.invite },
    ])
    return { battleId: seats.battle.id, invite: shared.invite }
  }

  async stopSharingBattle(token: string, userId: string) {
    const seats = await this.mustSeat(token, userId)
    await this.repository.stopBattleInvite(seats.battle.id, userId)
    return { battleId: seats.battle.id }
  }

  /** Keeps the unconfirmed answers to a side's scoring prompt, unless the battle has already left the moment they answer. */
  async saveScoringDraft(token: string, userId: string, draft: ScoringDraft) {
    const { history, actor } = await this.mustAct(token, userId)
    return this.repository.saveScoringDraft(history.battle.id, actor, draft)
  }

  /** What has been pressed on each side's scoring prompt open now and not yet confirmed. */
  async scoringDrafts(token: string, userId: string) {
    const { history } = await this.mustAct(token, userId)
    return this.repository.scoringDrafts(history.battle.id)
  }

  /** Whether a battle is still a draft, and to a seated player the link and the friends invited through it. */
  async battleDraft(token: string, userId: string | null) {
    const seats = await this.repository.battleByToken(token)
    if (!seats) throw new Response('no such battle', { status: 404 })
    const state = await this.repository.battleDraftState(seats.battle.id)
    const seated = userId !== null && isSeated(seats, userId)
    if (!seated || !state.invite) return { draft: state.draft, invite: null }
    const names = await this.repository.namesByIds(state.invite.invitedIds)
    return {
      draft: state.draft,
      invite: {
        invite: state.invite.invite,
        invited: state.invite.invitedIds.flatMap((id) => {
          const name = names.get(id)?.name
          return name ? [{ id, name }] : []
        }),
      },
    }
  }

  guestInviteBattle(invite: string) {
    return this.repository.battleTokenByGuestInvite(invite)
  }

  /** Who is at the table a link joins and which places are open, so whoever opens it sees who they would play before joining. */
  async battleInvitation(invite: string, userId: string | null) {
    const history = await this.repository.battleHistoryByInvite(invite)
    if (!history) return null
    const state = foldHistory(history)
    const seated = userId !== null && isSeated(history, userId)
    const host = history.players.find((player) => player.side === 0)
    const seats = history.players.map((player) => ({
      side: player.side,
      army: state.players.find((candidate) => candidate.id === player.id)?.roster?.name,
    }))
    return {
      // The battle itself is for the players in it: anyone else reaches it only by joining.
      token: seated ? history.battle.token : null,
      hostName: host?.name ?? null,
      sides: [0, 1].map((side) =>
        history.players
          .flatMap((player, at) => (player.side === side ? [{ player, at }] : []))
          .map(({ player, at }) => {
            const roster = state.players.find((candidate) => candidate.id === player.id)?.roster
            return {
              name: isPracticeSeat(player) ? playedSeatName(seats, at, host?.side ?? 0) : player.name,
              image: player.image ?? null,
              colour: player.colour ?? null,
              army: roster ? { name: roster.name, points: roster.built ? pointsSpent(roster.built) : null } : null,
            }
          }),
      ),
      ...invitedSize(state),
      open: openPlaces(state),
      started: state.status !== 'setup',
    }
  }

  /** Joins an open place through the battle's link, on the side the player chose. */
  async joinBattle(invite: string, userId: string, side: 0 | 1) {
    const history = await this.repository.battleHistoryByInvite(invite)
    if (!history) throw new Response('this link no longer joins a battle', { status: 404 })
    const outcome = await this.repository.seatBattlePlayer({
      battleId: history.battle.id,
      userId,
      side,
      by: userId,
      invite,
      now: this.clock(),
    })
    if (outcome !== 'joined' && outcome !== 'seated') throw new Response(JOIN_REFUSALS[outcome], { status: 409 })
    return { battleId: history.battle.id, token: history.battle.token, joined: outcome === 'joined' }
  }

  /**
   * Fills every open place with a seat the creator plays, so one account holds every army on its own device. Those
   * seats are automated accounts that sign in for nobody; a battle names them by the army they bring (`playedSeatName`).
   * With `places`, it seats nobody unless exactly that many are open: a quick start checked one place, and a place added
   * since is for a person.
   */
  async playBothSides(token: string, userId: string, places?: number) {
    const [history, automated] = await Promise.all([this.mustSeatHistory(token, userId), this.repository.practiceOpponentIds()])
    const seated = new Set(history.players.map((player) => player.id))
    const free = automated.filter((id) => !seated.has(id))
    const open = openPlaces(foldHistory(history)).flatMap((count, side) => Array.from({ length: count }, () => side as 0 | 1))
    if (places !== undefined && open.length !== places) throw new Response('the places in this battle changed meanwhile', { status: 409 })
    if (free.length < open.length) throw new Response('playing every side is not available here', { status: 409 })
    for (const [at, side] of open.entries()) {
      const outcome = await this.repository.seatBattlePlayer({
        battleId: history.battle.id,
        userId: free[at]!,
        side,
        by: userId,
        now: this.clock(),
      })
      if (outcome !== 'joined') throw new Response(JOIN_REFUSALS[outcome === 'seated' ? 'full' : outcome], { status: 409 })
    }
    return null
  }

  /** The creator takes a player out before the battle starts, which opens their place again. */
  async removeBattlePlayer(token: string, userId: string, playerId: string) {
    const seats = await this.mustSeat(token, userId)
    if (!(await this.repository.removeBattlePlayer(seats.battle.id, userId, playerId)))
      throw new Response('only the player who started the battle can remove someone, before it starts', { status: 403 })
    const removed = seats.players.find((player) => player.id === playerId)
    return { battleId: seats.battle.id, practice: removed ? isPracticeSeat(removed) : false }
  }

  /** The drafts a player is in, newest first, for the one place they are listed. */
  async drafts(userId: string, rules?: BattleMissionRules | null, factions?: readonly BattleFaction[]) {
    return this.battleFeedService.battleSummaries(await this.repository.draftsByUser(userId), userId, rules, factions)
  }

  /** Deletes drafts nobody has touched for `DRAFT_RETENTION_MS`. */
  sweepDrafts() {
    return this.repository.sweepDrafts(this.clock() - DRAFT_RETENTION_MS)
  }

  /**
   * Brings one of a player's finished BattleBase battles in as a battle of their own.
   *
   * A battle the opponent already brought in seats this account on its guest seat, so the game
   * is one battle between two accounts. Any other seats the opponent as their own account when
   * they linked their BattleBase account, and as a guest named as on BattleBase until they do.
   */
  async importBattlebaseBattle(
    userId: string,
    battlebaseId: string,
    raw: unknown,
    context: (battle: BattlebaseBattle) => Parameters<typeof battlebaseBattleImport>[2],
  ): Promise<'imported' | 'joined' | 'alreadyImported' | 'unfinished' | 'skipped'> {
    const parsed = battlebaseBattleSchema.safeParse(raw)
    if (!parsed.success) return 'skipped'
    const battle = parsed.data
    if (!battle.isFinished) return 'unfinished'
    const claim = await this.repository.claimImportedBattle({ source: 'battlebase', sourceId: battle.id, userId, playerId: battlebaseId })
    if (claim !== 'absent') return claim === 'claimed' ? 'joined' : claim === 'seated' ? 'alreadyImported' : 'skipped'
    const id = randomUUID()
    const copy = battlebaseBattleImport(battle, { battlebaseId, userId, guestId: guestSeatId(id, 0) }, context(battle))
    if (typeof copy === 'string') return copy === 'unfinished' ? 'unfinished' : 'skipped'
    await this.repository.createBattle({
      id,
      token: randomToken(),
      userId,
      guestNames: [copy.guestName],
      initialCommands: copy.commands.map(({ command }) => command),
      now: copy.createdAt,
      imported: {
        source: 'battlebase',
        sourceId: copy.sourceId,
        times: copy.commands.map(({ at }) => at),
        players: [battlebaseId, copy.opponentId],
      },
    })
    return 'imported'
  }

  /**
   * Brings one finished table of a BCP event in as a battle of the player's own, seated as
   * `importBattlebaseBattle` seats a BattleBase one; an opponent not yet linked sits as a guest
   * under a fixed name. Creating it and finding the opponent's copy of it are one step, so two
   * imports of one table racing each other end in one battle.
   */
  async importBcpBattle(
    userId: string,
    bcpUserId: string,
    table: BcpTable,
    armies: { own: Roster; opponent: Roster },
  ): Promise<'imported' | 'joined' | 'alreadyImported' | 'skipped'> {
    const id = randomUUID()
    const commands = bcpTableCommands(table, { userId, guestId: guestSeatId(id, 0) }, armies)
    if (commands === 'skipped') return 'skipped'
    const outcome = await this.repository.importBattle({
      id,
      token: randomToken(),
      userId,
      guestNames: [BCP_GUEST_NAME],
      initialCommands: commands,
      now: table.createdAt,
      imported: {
        source: 'bcp',
        sourceId: table.sourceId,
        times: commands.map(() => table.createdAt),
        players: [bcpUserId, table.opponentId],
      },
    })
    // A table someone else's import already brought in seats this player there, or is left out when their seat is taken.
    return ({ imported: 'imported', claimed: 'joined', seated: 'alreadyImported', unavailable: 'skipped' } as const)[outcome]
  }

  async sealedEventBattleOptions(userId: string, input?: string | NewBattlePlayers) {
    const { opponentIds, invited } = newBattleSeats(input)
    const participantIds = [userId, ...invited]
    if (!opponentIds.length || new Set(participantIds).size !== participantIds.length) return []
    const candidates = await this.repository.sealedEventBattleCandidates(userId, participantIds)
    return matchingSealedEventBattles(candidates, userId, input)
  }

  /** False when there was no such battle to delete. */
  async deleteBattleAsAdmin(token: string) {
    const history = await this.repository.battleHistoryByToken(token)
    return Boolean(history && (await this.repository.deleteBattleForOperator(history.battle.id)))
  }

  async deleteBattle(token: string, userId: string) {
    const seats = await this.mustSeat(token, userId)
    if (!(await this.repository.deleteBattle(seats.battle.id, userId)))
      throw new Response('only the battle creator can delete it, and not a result the next round was paired on', { status: 403 })
    return seats.battle.id
  }

  /**
   * `rules` is passed in rather than reached for, so the service stays testable
   * without a synced dataset.
   */
  async screen(token: string, userId: string | null, rules?: BattleReadRules | null): Promise<BattleScreen> {
    const history = await mustFindBattle(this.repository, token)
    return this.visibleScreen(history, userId, rules)
  }

  /** `screen`, and with `log` the reader's own copy of the history where they act in the battle, both of one read. */
  async openedBattle(
    token: string,
    userId: string | null,
    rules: BattleReadRules | null,
    { log }: { log: boolean },
  ): Promise<{ screen: BattleScreen; workspace?: BattleWorkspace }> {
    const history = await mustFindBattle(this.repository, token)
    const screen = await this.visibleScreen(history, userId, rules)
    if (!log || !userId || screen.kind !== 'battle') return { screen }
    return { screen, workspace: this.workspace(history, userId, await this.refereeName(history), screen) }
  }

  /** Who reads this battle, `SPECTATOR_ID` for anyone who doesn't act in it, or null where they may not see it at all. */
  private async reader(history: BattleHistory, userId: string | null) {
    // A referee sits in no seat but plays every army, so they read the screen a seat reads, without its owner's data.
    const viewerId = userId && (await this.actingSeat(history, userId)) ? userId : SPECTATOR_ID
    // Everyone else either watches or is told no. Nobody arrives here to sit down:
    // the seats were filled when the battle was created.
    if (viewerId === SPECTATOR_ID && !mayWatch(history)) return null
    return { viewerId, refereeName: await this.refereeName(history) }
  }

  private async visibleScreen(history: BattleHistory, userId: string | null, rules?: BattleReadRules | null): Promise<BattleScreen> {
    const reader = await this.reader(history, userId)
    if (!reader) return { kind: 'unavailable' }
    const { viewerId, refereeName } = reader
    if (viewerId !== SPECTATOR_ID) return this.seatedScreen(history, viewerId, rules, refereeName).screen
    const { screen } = this.battleScreen(history, viewerId, rules, refereeName)
    const report = this.viewerReport(history, rules)
    return {
      kind: 'spectator',
      view: screen.view,
      clock: screen.clock,
      missions: screen.missions,
      report,
      timeline: this.replayTimeline(history, report),
    }
  }

  /**
   * What the battle froze of `playerId`'s army for the simulator, for the attachment the reader's screen or frame shows
   * (`rosterSeq`, the seq of the command that fielded it), with the list it froze it for: so a replay frame, a correction
   * since or an undo reads the attachment its frame shows. Every read checks the battle still exists and the reader may
   * read it, a seat or anyone who may watch, then takes the command by its seq, with no fold. `pending` while the freeze of
   * a list fielded without one is still to come off the click; null for an army fielded before the freeze, one whose freeze
   * was refused, or a seq that fielded no list for that seat.
   */
  async fieldedCombat(token: string, userId: string | null, playerId: string, rosterSeq: number) {
    const history = await this.repository.battleHistoryByToken(token)
    if (!history || (!(userId && isSeated(history, userId)) && !mayWatch(history))) return null
    const entry = history.log.find((candidate) => candidate.seq === rosterSeq)
    const command = entry?.command
    if (!entry || command?.kind !== 'attach-roster' || (command.playerId ?? entry.by) !== playerId) return null
    const picks = command.roster.built && fieldedPicks(command.roster.built)
    if (!picks) return null
    const found = splitUnitPicks(history.log, playerId, rosterSeq, picks)
    const split = found.length ? { split: found } : {}
    // The command's own freeze always wins; a list fielded without one reads what the server froze of it since, off the
    // click, from the battle's freeze cache (`battle_combat_freezes`), and says so while that freeze is still to come.
    if (command.roster.frozenCombat) return { frozen: command.roster.frozenCombat, picks, ...split }
    const cached = await this.repository.combatFreeze(history.battle.id, rosterSeq)
    if (cached?.frozen) return { frozen: cached.frozen, picks, ...split }
    return cached?.status === 'pending' ? { pending: true as const } : null
  }

  /** What a spectator would see of the battle's score and clock, without the report and timeline a watch polling it has no use for. */
  async liveBattle(token: string): Promise<{ view: BattleView; clock: BattleClock } | null> {
    const history = await this.repository.battleHistoryByToken(token)
    if (!history || !mayWatch(history)) return null
    const { view, clock } = this.battleScreen(history, SPECTATOR_ID, null, await this.refereeName(history)).screen
    return { view, clock }
  }

  private viewerReport(history: BattleHistory, rules?: BattleReadRules | null) {
    return battleReport(
      history.players,
      history.log,
      history.players.map((player) => player.id),
      history.players.map((player) => player.side),
      rules,
      this.clocks.walk(history.battle.id, history.players, history.log).advances,
    )
  }

  private replayTimeline(history: BattleHistory, report: readonly ReportEntry[]): ReplayPoint[] {
    const labels = new Map(report.map((entry) => [entry.seq, entry.text]))
    const kinds = new Map(history.log.map((entry) => [entry.seq, entry.command.kind]))
    return battleTimeline(...battleFoldArgs(history.players, history.log)).map((point) => ({
      ...point,
      text: labels.get(point.seq) ?? (kinds.get(point.seq) === 'undo' ? 'Undoes the previous action' : 'Action later undone'),
    }))
  }

  async replayAt(token: string, userId: string | null, seq: number, rules?: BattleReadRules | null) {
    const result = await this.replayBatch(token, userId, [seq], rules)
    return result.kind === 'unavailable' ? result : result.first
  }

  async replayBatch(token: string, userId: string | null, seqs: readonly number[], rules?: BattleReadRules | null) {
    const history = await mustFindBattle(this.repository, token)
    const reader = await this.reader(history, userId)
    if (!reader) return { kind: 'unavailable' as const }
    const available = new Set(history.log.map((entry) => entry.seq))
    if (seqs.length < 1 || seqs.length > REPLAY_BATCH_SIZE || seqs.some((seq) => !Number.isInteger(seq) || !available.has(seq))) {
      throw new Response('no such battle event', { status: 404 })
    }
    const log = servedBattleLog(history.battle.id, history.log)
    const frames = drawMoments(history.players, log, seqs, rules, ({ state, clock, report }, previous?: SentFrame<ReplayFrame>) => {
      const { view, missions } = this.drawScreen(history, state, clock, reader.viewerId, rules, reader.refereeName)
      // A past moment is read back, so nothing in it keeps counting. Taken as sent at once, before the walk moves on.
      return sentFrame<ReplayFrame>({ kind: 'replay', view, clock: { ...clock, running: null }, missions, report }, previous)
    })
    return { kind: 'replay-batch' as const, ...compactSentFrames(seqs.map((seq) => frames.get(seq)!)) }
  }

  /** A readable account of the battle. Derived from the log, so nothing is stored for it. */
  async report(token: string, userId: string, rules?: BattleReadRules | null) {
    const { history } = await this.mustAct(token, userId)
    return this.viewerReport(history, rules)
  }

  /** The seated screen with the fold it was drawn from, so a reader can ask `validate` what the battle accepts next. */
  async seatedBattle(token: string, userId: string, rules?: BattleReadRules | null) {
    const { history } = await this.mustAct(token, userId)
    return this.seatedScreen(history, userId, rules, await this.refereeName(history))
  }

  async battleWorkspace(
    token: string,
    userId: string,
    rules?: BattleReadRules | null,
  ): Promise<{ workspace: BattleWorkspace; screen: SeatedScreen }> {
    const { history } = await this.mustAct(token, userId)
    const refereeName = await this.refereeName(history)
    const { screen } = this.seatedScreen(history, userId, rules, refereeName)
    const workspace = this.workspace(history, userId, refereeName, screen)
    if (!workspace) throw new Response('this battle exceeds the offline history limit', { status: 409 })
    return { workspace, screen }
  }

  /** The history a device keeps, with only `userId`'s own alerts and unit notes: a referee's has nobody's. */
  private workspace(
    { keptOff: _keptOff, imported: _imported, ...history }: BattleHistory,
    userId: string,
    refereeName: string | null,
    { view }: SeatedScreen,
  ): BattleWorkspace | undefined {
    if (history.log.length > 10_000) return undefined
    return {
      ...history,
      log: visibleBattleLog(history.players, servedBattleLog(history.battle.id, history.log), userId),
      serverSeq: history.log.at(-1)?.seq ?? 0,
      serverNow: this.clock(),
      ...(refereeName ? { refereeName } : {}),
      ...(view.offLeaderboard ? { offLeaderboard: true } : {}),
    }
  }

  async hasBattleOperation(token: string, userId: string, operationId: string) {
    const { history, actor } = await this.mustAct(token, userId)
    return history.log.some((entry) => entry.operationId === operationId && entry.by === actor)
  }

  async submit(...args: SubmitArgs): Promise<SubmitAnswer> {
    return (await this.answer(args)).answer
  }

  /** The answer with the submitting device's copy of the history, so it is saved without a second download. */
  async submitWithWorkspace(...args: SubmitArgs): Promise<SubmitAnswer & { workspace?: BattleWorkspace }> {
    const [, userId] = args
    const { answer, history, refereeName } = await this.answer(args)
    return { ...answer, workspace: this.workspace(history, userId, refereeName, answer.screen) }
  }

  /** The one place a command's answer is built, with the history it was drawn from for the device's copy. */
  private async answer(args: SubmitArgs) {
    const [, userId, , command, rules] = args
    const { result, previous, history, application, listed, refereeName } = await this.append(...args)
    const { screen } = this.seatedScreen(history, userId, rules, refereeName)
    const answer: SubmitAnswer = {
      result,
      screen,
      battleId: history.battle.id,
      ...application,
      ...finishing(result, previous, screen),
      ...(listed ? { filled: listed } : {}),
      ...dealing(result, command),
    }
    return { answer, history, refereeName }
  }

  /** Appends as the sender's seat, which for the battle's referee is its opener's, so the fold and its rules need no other actor. */
  private async append(...[token, userId, expectedSeq, command, rules, sync, rebase = true, operationId]: SubmitArgs) {
    const { history, actor } = await this.mustAct(token, userId)
    // Fingerprinted at the sequence the device sent it at, which its replay carries too, before any rebase moves it.
    const operation =
      sync ??
      (operationId
        ? { operationId, fingerprint: connectedOperationFingerprint(expectedSeq, command.kind), recordedAt: this.clock() }
        : undefined)
    if (command.kind === 'lock-sealed-event-rosters') throw new Response('sealed roster locks are created by the server', { status: 403 })
    if (command.kind === 'appoint-referee') throw new Response('a referee is appointed as the battle is created', { status: 403 })
    // The product database refuses a non-member too; asking first gives the refusal its code.
    const groupId = command.kind === 'set-battle-group' ? command.groupId : null
    const groupRefusal =
      groupId && !(await this.repository.battleGroups(history.battle.id)).options.some((group) => group.id === groupId)
        ? refuse('group-members-only', 'every player must be a member of the group')
        : null
    // The other seat acts alongside this one (both sides in the Command Phase, both
    // checklists in setup), so its writes would otherwise make an automatic draw or a
    // roster choice stale although they never touched what that command reads.
    // `rebasesOver` says which commands may; only a stale one of those pays for the two folds.
    // A queued offline command keeps its sequence, so it never rebases.
    if (!sync && rebase && mayRebase(command) && (history.log.at(-1)?.seq ?? 0) > expectedSeq) {
      const fold = (log: typeof history.log) => reduceBattle(...battleFoldArgs(history.players, log))
      const current = fold(history.log)
      if (rebasesOver(fold(battleLogThroughSeq(history.log, expectedSeq)), current, actor, command)) expectedSeq = current.seq
    }
    // The log comes back with the answer, so a refusal and a lost race both report
    // the state that refused them rather than the one the caller was holding —
    // and without a second read of a history the append had already in hand.
    const { result, log, applied, listed, freezePending } = await this.repository.submit(
      {
        battleId: history.battle.id,
        userId: actor,
        expectedSeq,
        command,
        now: this.clock(),
        snapshot: { seats: history.players, log: history.log },
        ...operation,
      },
      (state) => groupRefusal ?? (rules ? battleRulesRefusal(state, actor, command, rules) : null),
      (state, submitted) => {
        if (rules) hydrateAuthoritativeAwards(state, rules)
        if (rules && (submitted.kind === 'set-prep' || submitted.kind === 'attach-roster'))
          return withRulesCards(state, actor, submitted, rules)
        // A synced offline command keeps the cards its device drew.
        return sync ? submitted : withServerDraw(state, actor, submitted, this.randomIndex)
      },
    )
    // A fielded list the append stored without a freeze, refused at fielding or past the battle's budget, freezes off the
    // click: the append marked it so (`markFreezePending`), from the command it stored.
    if (result.outcome === 'appended' && freezePending) this.freezeLater(history.battle.id, result.seq)
    return {
      result,
      previous: history,
      history: { ...history, log },
      application: applied === undefined ? {} : { applied },
      listed,
      refereeName: await this.refereeName(history),
    }
  }

  /** Opening a battle stream is an authorization decision. */
  async userBattleId(token: string, userId: string) {
    const seats = await this.mustSeat(token, userId)
    return seats.battle.id
  }

  /** The seated screen, with the fold it was drawn from. */
  private seatedScreen(
    history: BattleHistory,
    userId: string,
    rules?: BattleReadRules | null,
    refereeName: string | null = null,
  ): { screen: SeatedScreen; state: BattleState } {
    const { screen, state } = this.battleScreen(history, userId, rules, refereeName)
    return {
      screen:
        screen.view.status === 'finished'
          ? { ...screen, timeline: this.replayTimeline(history, this.viewerReport(history, rules)) }
          : screen,
      state,
    }
  }

  /** The battle's screen as it stands, with the fold it was drawn from. */
  private battleScreen(
    history: BattleHistory,
    userId: string,
    rules?: BattleReadRules | null,
    refereeName: string | null = null,
  ): { screen: SeatedScreen; state: BattleState } {
    const state = reduceBattle(...battleFoldArgs(history.players, servedBattleLog(history.battle.id, history.log)))
    // The stored log, not the served one: serving only gives a pick its `vs`, which the fold copies and never reads.
    const { clock } = this.clocks.walk(history.battle.id, history.players, history.log)
    return { screen: this.drawScreen(history, state, clock, userId, rules, refereeName), state }
  }

  /** The only place a visibility-filtered battle view is built, from a fold it gives the rules' own cards. */
  private drawScreen(
    history: BattleHistory,
    state: BattleState,
    clock: BattleClock,
    userId: string,
    rules: BattleReadRules | null | undefined,
    refereeName: string | null,
  ): SeatedScreen {
    if (rules) hydrateAuthoritativeAwards(state, rules)
    const view = battleView(history.battle, history.players, state, userId, refereeName, battleViewRules(state, rules))
    const missionForSide = (side: number) => (rules ? resolvedMissionForSide(state, rules, side) : null)
    // A referee's mission is the side they act from, the opener's, as setup completes its steps from it.
    const viewerSide = state.players.find((player) => player.id === actingSeat(state, userId))?.side
    return {
      kind: 'battle',
      view: saysOffLeaderboard(state, history.players, { keptOff: Boolean(history.keptOff), imported: Boolean(history.imported) })
        ? { ...view, offLeaderboard: true }
        : view,
      clock,
      mission: viewerSide === undefined ? null : missionForSide(viewerSide),
      missions: [...new Set(view.players.map((player) => player.side))].map((side) => ({ side, mission: missionForSide(side) })),
    }
  }

  /** Seats alone, for the callers that do not need the history. */
  private async mustSeat(token: string, userId: string) {
    const seats = await this.repository.battleByToken(token)
    if (!seats) throw new Response('no such battle', { status: 404 })
    if (!isSeated(seats, userId)) throw new Response('you are not in this battle', { status: 403 })
    return seats
  }

  /** The battle and the seat its log records `userId` acting from: their own, or for its referee the opener's. */
  private async mustAct(token: string, userId: string) {
    const history = await mustFindBattle(this.repository, token)
    const actor = await this.actingSeat(history, userId)
    if (!actor) throw new Response('you are not in this battle', { status: 403 })
    return { history, actor }
  }

  /** `actingSeatIn`, for a referee only while they still organize the group their game counts for. */
  private async actingSeat(history: BattleHistory, userId: string) {
    const actor = actingSeatIn(history, userId)
    if (!actor || actor === userId) return actor
    // The group stays the one the game was refereed for, as the core refuses changing it once a referee is appointed.
    const { current } = await this.repository.battleGroups(history.battle.id)
    const organizes = current && (await this.groupService.groupWithLeague(current.token, userId))?.group.organizer
    return organizes ? actor : null
  }

  /** The referee's name, which only the account database holds, for a battle that has one. */
  private async refereeName(history: BattleHistory) {
    const id = refereeIdIn(history)
    return id ? ((await this.repository.namesByIds([id])).get(id)?.name ?? null) : null
  }

  private async mustSeatHistory(token: string, userId: string) {
    const history = await mustFindBattle(this.repository, token)
    if (!isSeated(history, userId)) throw new Response('you are not in this battle', { status: 403 })
    return history
  }
}

/**
 * The battle's size and what each army brings, or what the biggest list chosen so far makes them, so whoever opens a
 * link knows what to bring. Doubles armies bring half the battle's points; a pair facing one player shares them.
 */
function invitedSize(state: ReturnType<typeof foldHistory>): { limit: number | null; armyPoints: number | null } {
  const doubles = state.settings.places?.every((count) => count === 2) ?? battleCapacity(state.settings) === 4
  if (state.settings.limit !== null)
    return { limit: state.settings.limit, armyPoints: doubles ? state.settings.limit / 2 : state.settings.limit }
  const list = Math.max(0, ...state.players.flatMap((player) => (player.roster?.built ? [pointsBudgetOf(player.roster.built)] : [])))
  return list ? { limit: list, armyPoints: doubles ? list / 2 : list } : { limit: null, armyPoints: null }
}

/** How long a draft nobody changes is kept: long enough for a game planned for next weekend. */
const DRAFT_RETENTION_MS = 14 * 24 * 60 * 60 * 1_000

const JOIN_REFUSALS = {
  missing: 'this link no longer joins a battle',
  'not-yours': 'only the player who started the battle can do that',
  started: 'this battle has already started',
  full: 'everyone has already joined this battle',
} as const

/** The cards the server draws at random off the acting side's deck for a command that takes them; any other command, a chosen draw, or an empty deck comes back as submitted. */
function withServerDraw(state: BattleState, actor: PlayerId, submitted: Command, randomIndex: (limit: number) => number): Command {
  if (submitted.kind !== 'use-new-orders' && submitted.kind !== 'draw-secondary' && submitted.kind !== 'draw-secondaries') return submitted
  if (submitted.kind === 'draw-secondaries' && submitted.selected) return submitted
  // Whose deck this is comes from the domain, so the cards cannot be taken off
  // one side's deck and recorded against another's.
  const player = commandArmy(state, actor, submitted)
  const remaining = player ? undrawnSecondaries(player) : []
  if (!remaining.length) return submitted
  if (submitted.kind !== 'draw-secondaries') return { ...submitted, secondary: remaining[randomIndex(remaining.length)]! }
  const secondaries = submitted.secondaries
    .slice(0, remaining.length)
    .map(() => remaining.splice(randomIndex(remaining.length), 1)[0]!)
    .filter(Boolean)
  return { ...submitted, secondaries }
}

/** How an appended command finished the battle, read from the folds on either side of it rather than from its kind. */
function finishing(result: SubmitResult, previous: BattleHistory, screen: SeatedScreen): { finished?: BattleEndReason } {
  if (result.outcome !== 'appended' || screen.view.status !== 'finished' || !screen.view.result) return {}
  return foldHistory(previous).status === 'finished' ? {} : { finished: screen.view.result.reason }
}

/** Whether an appended command turned a battle scored by hand into one that deals its missions, which only a `set-prep` with `deals` does. */
const dealing = (result: SubmitResult, command: Command): { dealt?: true } =>
  result.outcome === 'appended' && command.kind === 'set-prep' && command.deals ? { dealt: true } : {}

import { productActions, signedInAction } from '../productActions'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { z } from 'zod'
import { app } from '../app'
import { currentUserId, forSignedIn, requireUserId } from '../playerSession'
import { BATTLES_PAGE } from '../services/battleFeedService'
import { answerSince, type ScreenAnswer } from '../battleAnswer'
import { submitBattleCommand } from '../battleSubmission'
import { mutationRpc, rpc } from '../rpc'
import { fixedWindowRateLimit } from '../rateLimit'
import { commandSchema } from '../../core/commands'
import { SAMPLE_COMMAND_LIMIT } from '../../contracts/battles'
import {
  inviteFriendToBattle,
  joinInvitedBattle,
  refereeGroupBattle,
  removePlayerFromBattle,
  shareBattleLink,
  startDraftBattle,
  stopSharingBattleLink,
} from '../mutationTelemetry'
import {
  battleCountsSchema,
  battleSinceSchema,
  battlesFeedSchema,
  battleReplaySchema,
  battleReplayBatchSchema,
  createBattleSchema,
  deleteBattleSchema,
  refereeBattleSchema,
  saveScoringDraftSchema,
  battleInviteSchema,
  inviteToBattleSchema,
  joinBattleSchema,
  removeBattlePlayerSchema,
  startDraftSchema,
  sealedEventBattleOptionsSchema,
  playerBattlesSchema,
  playerProfileSchema,
  submitSchema,
  tokenSchema,
  userSchema,
} from '../../contracts/schemas'

async function orNull<T>(work: () => Promise<T>) {
  try {
    return await work()
  } catch (error) {
    if (error instanceof Response && error.status === 404) return null
    throw error
  }
}

export const myBattles = createServerFn({ method: 'GET' })
  .validator(battlesFeedSchema)
  .handler(({ data }) =>
    rpc(() =>
      forSignedIn({ battles: [], nextCursor: null }, async (id) => {
        const [rules, factions] = await Promise.all([app().rulesFor(), app().battleFactionsFor()])
        return app().service.battleFeedService.battles(
          id,
          rules,
          { limit: BATTLES_PAGE, before: data.before, filter: data.filter, order: data.order },
          factions,
        )
      }),
    ),
  )

/**
 * The battles anyone may watch, most recently started first.
 *
 * Signed out as well as signed in: this is what the home page shows a visitor who
 * has never played, so it must answer without an account. The viewer, when there
 * is one, only narrows it — their own games are already above it on that page.
 */
export const publicBattles = createServerFn({ method: 'GET' })
  .validator(battlesFeedSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const [viewerId, rules, factions] = await Promise.all([currentUserId(), app().rulesFor(), app().battleFactionsFor()])
      return app().service.battleFeedService.publicBattles(
        viewerId,
        rules,
        { before: data.before, filter: data.filter, order: data.order },
        factions,
      )
    }),
  )

/** The battles this player's friends are in and they are not. */
export const friendBattles = createServerFn({ method: 'GET' })
  .validator(battlesFeedSchema)
  .handler(({ data }) =>
    rpc(() =>
      forSignedIn({ battles: [], nextCursor: null }, async (id) => {
        const [rules, factions] = await Promise.all([app().rulesFor(), app().battleFactionsFor()])
        return app().service.battleFeedService.friendBattles(
          id,
          rules,
          { before: data.before, filter: data.filter, order: data.order },
          factions,
        )
      }),
    ),
  )

/**
 * How many battles of one feed each filter value would show beside the rest of the filter, read as that feed reads
 * them; null when the feed holds more battles than one count walks, or is not this reader's to see. A read of its own,
 * so the feeds' shared cached answers keep their shape.
 */
export const battleFeedCounts = createServerFn({ method: 'GET' })
  .validator(battleCountsSchema)
  .handler(({ data: { feed, filter = {} } }) =>
    rpc(async () => {
      const [viewerId, rules, factions] = await Promise.all([currentUserId(), app().rulesFor(), app().battleFactionsFor()])
      const { battleFeedService, profileService, groupResultsService, sealedEventResultsService } = app().service
      switch (feed.view) {
        case 'mine':
          return viewerId ? battleFeedService.battleCounts(viewerId, filter, rules, factions) : null
        case 'friends':
          return viewerId ? battleFeedService.friendBattleCounts(viewerId, filter, rules, factions) : null
        case 'public':
          return battleFeedService.publicBattleCounts(viewerId, filter, rules, factions)
        case 'player':
          return profileService.playerBattleCounts(feed.userId, viewerId, filter, rules, factions)
        case 'group':
          return groupResultsService.groupBattleCounts(feed.token, viewerId, filter, factions)
        case 'tournament':
          return sealedEventResultsService.sealedEventBattleCounts(feed.token, feed.eventToken, filter, rules, factions, viewerId)
      }
    }),
  )

/**
 * The standings rated from finished public battles. Signed out too, for the same reason.
 *
 * `battleFactions` names the armies, the same index the battle list is given, so a
 * faction table is headed with a name a player recognises and addressed by its
 * slug. An instance with no catalogue synced still answers with the overall table.
 */
export const standings = createServerFn({ method: 'GET' }).handler(() => rpc(async () => app().service.standingsService.standings()))

/**
 * One player's profile: the battles this reader may see them in, their record, and
 * what the record can be narrowed by. Signed out too, the same as their name is.
 */
export const playerProfile = createServerFn({ method: 'GET' })
  .validator(playerProfileSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const { userId, ...filter } = data
      const viewerId = await currentUserId()
      const [rules, factions] = await Promise.all([app().rulesFor(), app().battleFactionsFor()])
      return app().service.profileService.playerProfile(userId, viewerId, filter, rules, factions)
    }),
  )

/** A page of the battles one player's profile lists, narrowed as the battles page is. Signed out too. */
export const playerBattles = createServerFn({ method: 'GET' })
  .validator(playerBattlesSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const [viewerId, rules, factions] = await Promise.all([currentUserId(), app().rulesFor(), app().battleFactionsFor()])
      return app().service.profileService.playerBattles(
        data.userId,
        viewerId,
        { before: data.before, filter: data.filter, order: data.order },
        rules,
        factions,
      )
    }),
  )

/** Where one player sits in the leaderboard's tables, read from the same stored ratings the leaderboard pages. */
export const playerRankings = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.playerRankings(data.userId)))

/** What one player has earned and when, the same for every reader. Signed out too. */
export const playerAchievements = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.playerAchievements(data.userId)))

/** The medals the signed-in player has earned and not yet been told of. */
export const newAchievements = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.standingsService.newAchievements(id))),
)

/** The signed-in player has been told of these medals, on whichever device. */
export const markAchievementsSeen = createServerFn({ method: 'POST' })
  .validator(z.object({ achievementIds: z.array(z.string().max(64)).max(100) }))
  .handler(({ data }) => mutationRpc(async () => app().repository.markAchievementsSeen(await requireUserId(), data.achievementIds)))

/** How far a finished battle moved each player's leaderboard rating, or null when it does not count. */
export const battleRatingChanges = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.battleRatingChanges(data.token)))

/**
 * A battle's screen. A page that sends `since` gets what differs from the copy it holds (`kind: 'changes'`), or the
 * screen with its marks and, where it asked for the log, its copy of the history beside it.
 */
export const openBattle = createServerFn({ method: 'GET' })
  .validator(tokenSchema.extend({ since: battleSinceSchema }))
  .handler(({ data: { token, since } }) =>
    rpc(async () => {
      const userId = await currentUserId()
      return orNull(async () => {
        const { service } = app()
        const rules = await app().rulesFor()
        if (!since) return service.screen(token, userId, rules)
        const { screen, workspace } = await service.openedBattle(token, userId, rules, { log: Boolean(since.log) })
        if (screen.kind === 'unavailable') return screen
        const answer = answerSince(since, screen, workspace)
        if (answer.changes) return { kind: 'changes' as const, changes: answer.changes }
        return { ...answer.screen, marks: answer.marks, ...(answer.workspace ? { workspace: answer.workspace } : {}) }
      })
    }),
  )

export const replayBattleAt = createServerFn({ method: 'GET' })
  .validator(battleReplaySchema)
  .handler(({ data }) => rpc(async () => app().service.replayAt(data.token, await currentUserId(), data.seq, await app().rulesFor())))

export const replayBattleBatch = createServerFn({ method: 'GET' })
  .validator(battleReplayBatchSchema)
  .handler(({ data }) => rpc(async () => app().service.replayBatch(data.token, await currentUserId(), data.seqs, await app().rulesFor())))

export const sealedEventBattleOptions = createServerFn({ method: 'GET' })
  .validator(sealedEventBattleOptionsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const userId = await requireUserId()
      return app().service.sealedEventBattleOptions(userId, data)
    }),
  )

export const createBattle = createServerFn({ method: 'POST' })
  .validator(createBattleSchema)
  .handler(({ data }) => signedInAction(productActions.createBattle, data))

/** A group organizer seats other members, one or two a side, and referees the game, which every player can still join in. */
export const refereeBattle = createServerFn({ method: 'POST' })
  .validator(refereeBattleSchema)
  .handler(({ data }) => mutationRpc(async () => refereeGroupBattle(await requireUserId(), data)))

export const deleteBattle = createServerFn({ method: 'POST' })
  .validator(deleteBattleSchema)
  .handler(({ data }) => signedInAction(productActions.deleteBattle, data))

export const submit = createServerFn({ method: 'POST' })
  // A device that may queue the command if the answer is lost names it, so the queued replay lands as this command.
  .validator(submitSchema.extend({ workspace: z.boolean().optional(), operationId: z.uuid().optional(), since: battleSinceSchema }))
  .handler(({ data: { since, ...data } }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const answer = await submitBattleCommand(userId, { ...data, workspace: since ? Boolean(since.log) : data.workspace })
      const { screen, workspace, ...outcome } = answer
      const answered: ScreenAnswer<typeof screen> = since ? answerSince(since, screen, workspace) : { screen, workspace }
      return { ...outcome, ...answered }
    }),
  )

export const saveScoringDraft = createServerFn({ method: 'POST' })
  .validator(saveScoringDraftSchema)
  .handler(({ data }) => mutationRpc(async () => app().service.saveScoringDraft(data.token, await requireUserId(), data.draft)))

export const scoringDrafts = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.scoringDrafts(data.token, await requireUserId())))

export const battleReport = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.report(data.token, await requireUserId(), await app().rulesFor())))

/** A new battle with only its creator at the table, or their untouched draft. */
export const startDraft = createServerFn({ method: 'POST' })
  .validator(startDraftSchema)
  .handler(({ data }) => mutationRpc(async () => startDraftBattle(await requireUserId(), data.missionPackId)))

/** Whether a battle is still a draft, with its link and invitations for a player in it. */
export const battleDraft = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.battleDraft(data.token, await currentUserId())))

export const shareBattle = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => mutationRpc(async () => shareBattleLink(await requireUserId(), data.token)))

export const stopSharingBattle = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => mutationRpc(async () => stopSharingBattleLink(await requireUserId(), data.token)))

export const inviteToBattle = createServerFn({ method: 'POST' })
  .validator(inviteToBattleSchema)
  .handler(({ data }) => mutationRpc(async () => inviteFriendToBattle(await requireUserId(), data.token, data.friendId)))

/** The battle a link joins, readable signed out so the page can say who invited them before they sign in. */
export const battleInvitation = createServerFn({ method: 'GET' })
  .validator(battleInviteSchema)
  .handler(({ data }) => rpc(async () => app().service.battleInvitation(data.invite, await currentUserId())))

/** The battle a retired guest seat link leads to, for its holder to watch. */
export const guestInviteBattle = createServerFn({ method: 'GET' })
  .validator(battleInviteSchema)
  .handler(({ data }) => rpc(() => app().service.guestInviteBattle(data.invite)))

export const joinBattle = createServerFn({ method: 'POST' })
  .validator(joinBattleSchema)
  .handler(({ data }) => mutationRpc(async () => joinInvitedBattle(await requireUserId(), data.invite, data.side)))

export const playBothSides = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => mutationRpc(async () => app().service.playBothSides(data.token, await requireUserId())))

export const removeBattlePlayer = createServerFn({ method: 'POST' })
  .validator(removeBattlePlayerSchema)
  .handler(({ data }) => mutationRpc(async () => removePlayerFromBattle(await requireUserId(), data.token, data.playerId)))

/** The drafts the signed-in player is in, which Battles offers to continue rather than listing. */
export const myDrafts = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (id) => {
      const [rules, factions] = await Promise.all([app().rulesFor(), app().battleFactionsFor()])
      return app().service.drafts(id, rules, factions)
    }),
  ),
)

// Each request replays every command the visitor played, so one address gets about one a second: more than a player
// taps, and few enough that nobody can keep the server replaying.
const sampleRateLimit = fixedWindowRateLimit('too many sample battle moves', 60)

/** The sample battle after the visitor's commands. Nothing is stored and no account is needed. */
export const sampleBattle = createServerFn({ method: 'POST' })
  .validator(z.object({ commands: z.array(commandSchema).max(SAMPLE_COMMAND_LIMIT) }))
  .handler(({ data }) =>
    rpc(async () => {
      const limited = sampleRateLimit(getRequest())
      if (limited) throw limited
      return (await import('../sampleBattle')).sampleBattle(data.commands)
    }),
  )

/** Skips setup on the caller's own new draft with the sample armies, as a practice battle against a seat they play. */
export const quickStartPractice = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => mutationRpc(async () => (await import('../sampleBattle')).quickStartPractice(data.token, await requireUserId())))

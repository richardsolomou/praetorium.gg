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
  seatGroupInBattle,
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
  seatGroupSchema,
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
 * Readable signed out, as the home page shows it to a visitor who has never played; a viewer only narrows it, since
 * their own games are already above it on that page.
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
 * Null when the feed holds more battles than one count walks, or is not this reader's to see; a read of its own, so the
 * feeds' shared cached answers keep their shape.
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
 * Readable signed out; `battleFactions` names the armies, so a faction table is addressed by its slug, and an instance
 * with no catalogue synced still answers with the overall table.
 */
export const standings = createServerFn({ method: 'GET' }).handler(() => rpc(async () => app().service.standingsService.standings()))

/** Readable signed out; only the battles this reader may see count towards it. */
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

/** Readable signed out. */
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

/** Read from the same stored ratings the leaderboard pages. */
export const playerRankings = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.playerRankings(data.userId)))

/** The same for every reader, signed out too. */
export const playerAchievements = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.playerAchievements(data.userId)))

export const newAchievements = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.standingsService.newAchievements(id))),
)

export const markAchievementsSeen = createServerFn({ method: 'POST' })
  .validator(z.object({ achievementIds: z.array(z.string().max(64)).max(100) }))
  .handler(({ data }) => mutationRpc(async () => app().repository.markAchievementsSeen(await requireUserId(), data.achievementIds)))

/** Null when the battle does not count. */
export const battleRatingChanges = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.standingsService.battleRatingChanges(data.token)))

/**
 * A page that sends `since` gets what differs from the copy it holds (`kind: 'changes'`), or the screen with its marks
 * and, where it asked, the log.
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

/** The organizer seats one or two members a side, and every player can still join in. */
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

/** Hands back the creator's untouched draft when there is one. */
export const startDraft = createServerFn({ method: 'POST' })
  .validator(startDraftSchema)
  .handler(({ data }) => mutationRpc(async () => startDraftBattle(await requireUserId(), data.missionPackId)))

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

export const seatGroup = createServerFn({ method: 'POST' })
  .validator(seatGroupSchema)
  .handler(({ data }) => mutationRpc(async () => seatGroupInBattle(await requireUserId(), data)))

/** Readable signed out, so the page can say who invited them before they sign in. */
export const battleInvitation = createServerFn({ method: 'GET' })
  .validator(battleInviteSchema)
  .handler(({ data }) => rpc(async () => app().service.battleInvitation(data.invite, await currentUserId())))

/** A retired guest seat link still leads its holder to watch the battle. */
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

export const myDrafts = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn([], async (id) => {
      const [rules, factions] = await Promise.all([app().rulesFor(), app().battleFactionsFor()])
      return app().service.drafts(id, rules, factions)
    }),
  ),
)

// Each request replays every command the visitor played, so the limit is about one a second: more than a player taps.
const sampleRateLimit = fixedWindowRateLimit('too many sample battle moves', 60)

/** Nothing is stored and no account is needed. */
export const sampleBattle = createServerFn({ method: 'POST' })
  .validator(z.object({ commands: z.array(commandSchema).max(SAMPLE_COMMAND_LIMIT) }))
  .handler(({ data }) =>
    rpc(async () => {
      const limited = sampleRateLimit(getRequest())
      if (limited) throw limited
      return (await import('../sampleBattle')).sampleBattle(data.commands)
    }),
  )

export const quickStartPractice = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => mutationRpc(async () => (await import('../sampleBattle')).quickStartPractice(data.token, await requireUserId())))

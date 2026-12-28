import { z } from 'zod'
import { createServerFn } from '@tanstack/react-start'
import { app } from '../app'
import { HOME_GROUPS_SHOWN } from '../../core/group'
import { currentUserId, requireUserId } from '../playerSession'
import { publishGroupLeague as publishLeague, signedInAction } from '../productActions'
import { mutationRpc, rpc } from '../rpc'
import { captureMutation } from '../mutationTelemetry'
import {
  groupBattlesSchema,
  groupMemberSchema,
  groupLeagueClockSchema,
  groupLeagueDeadlineSchema,
  groupLeagueRoundsSchema,
  createGroupSchema,
  moderateGroupMemberSchema,
  publishGroupLeagueSchema,
  pickGroupLeagueListSchema,
  startGroupLeagueRoundSchema,
  startSealedGroupLeagueSchema,
  reportFixtureResultSchema,
  setGroupAdminsSchema,
  tokenSchema,
  updateGroupSchema,
} from '../../contracts/schemas'

export const listGroups = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => app().service.groupService.groups(await currentUserId())),
)

export const openGroup = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.groupService.group(data.token, await currentUserId())))

export const groupStandings = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    rpc(async () => app().service.groupResultsService.groupStandings(data.token, await currentUserId(), await app().battleFactionsFor())),
  )

export const homeGroups = createServerFn({ method: 'GET' })
  .validator(z.object({ tokens: z.array(tokenSchema.shape.token).max(HOME_GROUPS_SHOWN) }))
  .handler(({ data }) =>
    rpc(async () => app().service.groupResultsService.homeGroups(data.tokens, await requireUserId(), await app().battleFactionsFor())),
  )

/** The groups `homeGroups` doesn't sum up: public ones the reader isn't in, or every group signed out. */
export const groupArmies = createServerFn({ method: 'GET' })
  .validator(z.object({ tokens: z.array(tokenSchema.shape.token).max(HOME_GROUPS_SHOWN) }))
  .handler(({ data }) =>
    rpc(async () => app().service.groupResultsService.groupArmies(data.tokens, await currentUserId(), await app().battleFactionsFor())),
  )

export const groupBattles = createServerFn({ method: 'GET' })
  .validator(groupBattlesSchema)
  .handler(({ data }) =>
    rpc(async () =>
      app().service.groupResultsService.groupBattles(
        data.token,
        await currentUserId(),
        { before: data.before, filter: data.filter, order: data.order },
        await app().battleFactionsFor(),
      ),
    ),
  )

export const groupLeague = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    rpc(async () => app().service.groupResultsService.groupLeague(data.token, await currentUserId(), await app().battleFactionsFor())),
  )

export const groupPastLeagues = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.groupResultsService.groupPastLeagues(data.token, await currentUserId())))

export const groupPastLeague = createServerFn({ method: 'GET' })
  .validator(tokenSchema.extend({ leagueId: z.string().min(1).max(128) }))
  .handler(({ data }) =>
    rpc(async () =>
      app().service.groupResultsService.groupPastLeague(data.token, data.leagueId, await currentUserId(), await app().battleFactionsFor()),
    ),
  )

export const drawGroupLeague = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.drawLeague(data.token, userId)
      captureMutation(userId, 'group_league_drawn')
    }),
  )

export const startSealedGroupLeague = createServerFn({ method: 'POST' })
  .validator(startSealedGroupLeagueSchema)
  .handler(({ data: { token, ...rule } }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.sealedEventService.startSealedLeague(userId, { groupToken: token, ...rule })
      captureMutation(userId, 'group_league_drawn', {
        sealed_lists: true,
        roster_limit: rule.rosterLimit,
        lists_each: rule.elimination?.listsEach ?? 1,
      })
    }),
  )

export const startGroupLeagueRound = createServerFn({ method: 'POST' })
  .validator(startGroupLeagueRoundSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.startLeagueRound(data.token, userId, data.round)
      captureMutation(userId, 'group_league_round_started', { round: data.round })
    }),
  )

export const pickGroupLeagueList = createServerFn({ method: 'POST' })
  .validator(pickGroupLeagueListSchema)
  .handler(({ data: { token, userId: playerId, ...pick } }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.groupService.pickLeagueList(token, userId, { ...pick, userId: playerId ?? userId })
      captureMutation(userId, 'group_league_list_picked', { for_another: playerId !== undefined && playerId !== userId })
      return result
    }),
  )

export const publishGroupLeague = createServerFn({ method: 'POST' })
  .validator(publishGroupLeagueSchema)
  .handler(({ data }) => signedInAction(publishLeague, data))

export const setGroupLeagueDeadline = createServerFn({ method: 'POST' })
  .validator(groupLeagueDeadlineSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.setLeagueDeadline(data.token, userId, data.round, data.deadline)
      captureMutation(userId, 'group_league_deadline_set', { round: data.round, cleared: data.deadline === null })
    }),
  )

export const reorderGroupLeagueRounds = createServerFn({ method: 'POST' })
  .validator(groupLeagueRoundsSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.reorderLeagueRounds(data.token, userId, data.order, data.seen)
      captureMutation(userId, 'group_league_rounds_reordered', { rounds: data.order.length })
    }),
  )

export const setGroupLeagueClock = createServerFn({ method: 'POST' })
  .validator(groupLeagueClockSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.setLeagueClock(data.token, userId, data.minutes)
      captureMutation(userId, 'group_league_clock_set', { minutes: data.minutes })
    }),
  )

export const reportFixtureResult = createServerFn({ method: 'POST' })
  .validator(reportFixtureResultSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.reportFixtureResult(data.token, data.fixture, data.vp, data.missionPackId, userId)
      captureMutation(userId, 'group_league_result_reported', {})
    }),
  )

export const nextGroupLeague = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.nextLeague(data.token, userId)
      captureMutation(userId, 'group_league_next_started')
    }),
  )

export const deleteGroupLeague = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.deleteLeague(data.token, userId)
      captureMutation(userId, 'group_league_deleted')
    }),
  )

export const joinGroupLeague = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.joinLeague(data.token, userId)
      captureMutation(userId, 'group_league_joined')
    }),
  )

export const leaveGroupLeague = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.leaveLeague(data.token, userId)
      captureMutation(userId, 'group_league_left')
    }),
  )

export const battleGroups = createServerFn({ method: 'GET' })
  .validator(tokenSchema)
  .handler(({ data }) => rpc(async () => app().service.groupResultsService.battleGroups(data.token, await currentUserId())))

export const createGroup = createServerFn({ method: 'POST' })
  .validator(createGroupSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.groupService.createGroup(userId, data)
      captureMutation(userId, 'group_created', { visibility: data.visibility, admission: data.admission })
      return result
    }),
  )

export const updateGroup = createServerFn({ method: 'POST' })
  .validator(updateGroupSchema)
  .handler(({ data: { token, ...details } }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.updateGroup(token, userId, details)
      captureMutation(userId, 'group_updated', { visibility: details.visibility, admission: details.admission })
    }),
  )

export const deleteGroup = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.deleteGroup(data.token, userId)
      captureMutation(userId, 'group_deleted')
    }),
  )

export const joinGroup = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const status = await app().service.groupService.joinGroup(data.token, userId)
      captureMutation(userId, 'group_joined', { status })
      return status
    }),
  )

export const leaveGroup = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.leaveGroup(data.token, userId)
      captureMutation(userId, 'group_left')
    }),
  )

export const moderateGroupMember = createServerFn({ method: 'POST' })
  .validator(moderateGroupMemberSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.groupService.moderateGroupMember(data.token, userId, data.userId, data.accept)
      captureMutation(userId, 'group_member_moderated', { result })
      return result
    }),
  )

export const removeGroupMember = createServerFn({ method: 'POST' })
  .validator(groupMemberSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.groupService.removeGroupMember(data.token, userId, data.userId)
      captureMutation(userId, 'group_member_removed')
    }),
  )

export const setGroupAdmins = createServerFn({ method: 'POST' })
  .validator(setGroupAdminsSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.groupService.setGroupAdmins(data.token, userId, data.userIds)
      captureMutation(userId, 'group_admins_set', { admins: data.userIds.length })
      return result
    }),
  )

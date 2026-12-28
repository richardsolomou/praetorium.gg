import { productActions, signedInAction } from '../productActions'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { app } from '../app'
import { currentUserId, requireUserId } from '../playerSession'
import { BATTLES_PAGE } from '../services/battleFeedService'
import { mutationRpc, rpc } from '../rpc'
import { captureMutation } from '../mutationTelemetry'
import { battlefieldRules } from '../battlefieldRules'
import { shareSealedEventRosterSchema } from '../../contracts/sealedEventRosterSharing'
import {
  chooseSealedEventSideSchema,
  createSealedEventBattleSchema,
  createHiddenListGameSchema,
  sealedEventBattlesSchema,
  sealedEventSchema,
  sealedEventRosterSchema,
  sealedStartingPlanSchema,
  openSealedEventSchema,
  setTableBattlefieldSchema,
  tableBattlefieldsSchema,
  setSealedEventTeamDispositionSchema,
  setSealedEventTeamWarlordSchema,
  submitSealedEventRosterSchema,
  tokenSchema,
  updateSealedEventSchema,
} from '../../contracts/schemas'

export const listSealedEvents = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => app().service.sealedEventService.sealedEvents(await currentUserId())),
)

export const outdatedSealedEventEntriesForRoster = createServerFn({ method: 'GET' })
  .validator(z.object({ rosterId: z.string().min(1).max(128) }))
  .handler(({ data }) =>
    rpc(async () => {
      const userId = await requireUserId()
      return app().service.sealedEventService.outdatedSealedEventEntriesForRoster(userId, data.rosterId)
    }),
  )

export const openSealedEvent = createServerFn({ method: 'GET' })
  .validator(openSealedEventSchema)
  .handler(({ data }) =>
    rpc(async () =>
      app().service.sealedEventService.sealedEvent(data.token, await currentUserId(), data.eventToken, await app().battleFactionsFor()),
    ),
  )

/** Where an old or indirect event link lands now. */
export const eventAddress = createServerFn({ method: 'GET' })
  .validator(sealedEventSchema)
  .handler(({ data }) => rpc(async () => app().service.sealedEventService.eventAddress(data.token, await currentUserId(), data.eventToken)))

export const listSealedEventBattles = createServerFn({ method: 'GET' })
  .validator(sealedEventBattlesSchema)
  .handler(({ data }) =>
    rpc(async () => {
      return app().service.sealedEventBattlesService.sealedEventBattles(
        data.token,
        data.eventToken,
        { limit: BATTLES_PAGE, before: data.before, filter: data.filter, order: data.order },
        await app().rulesFor(),
        await app().battleFactionsFor(),
        await currentUserId(),
      )
    }),
  )

export const createHiddenListGame = createServerFn({ method: 'POST' })
  .validator(createHiddenListGameSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.sealedEventService.createHiddenListGame(userId, data)
      captureMutation(userId, 'hidden_list_game_created', {
        format: data.format,
        roster_limit: data.rosterLimit,
      })
      return result
    }),
  )

export const submitSealedEventRoster = createServerFn({ method: 'POST' })
  .validator(submitSealedEventRosterSchema)
  .handler(({ data }) => signedInAction(productActions.submitSealedEventRoster, data))

export const setSealedEventTeamDisposition = createServerFn({ method: 'POST' })
  .validator(setSealedEventTeamDispositionSchema)
  .handler(({ data }) => signedInAction(productActions.setSealedEventTeamDisposition, data))

export const setSealedEventTeamWarlord = createServerFn({ method: 'POST' })
  .validator(setSealedEventTeamWarlordSchema)
  .handler(({ data }) => signedInAction(productActions.setSealedEventTeamWarlord, data))

export const revealSealedEvent = createServerFn({ method: 'POST' })
  .validator(sealedEventSchema)
  .handler(({ data }) => signedInAction(productActions.revealSealedEvent, data))

export const remindSealedEventEntrants = createServerFn({ method: 'POST' })
  .validator(sealedEventSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.sealedEventService.remindSealedEventEntrants(data.token, userId, data.eventToken)
      captureMutation(userId, 'sealed_event_entrants_reminded', { recipients: result.reminded })
      return result
    }),
  )

export const openSealedEventRoster = createServerFn({ method: 'GET' })
  .validator(sealedEventRosterSchema)
  .handler(({ data }) =>
    rpc(async () => app().service.sealedEventService.sealedEventRoster(data.token, data.userId, data.eventToken, await currentUserId())),
  )

export const openRevealedSealedEventRosters = createServerFn({ method: 'GET' })
  .validator(sealedEventSchema)
  .handler(({ data }) =>
    rpc(async () => app().service.sealedEventService.revealedSealedEventRosters(data.token, data.eventToken, await currentUserId())),
  )

export const listFriendSealedEventRosters = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const userId = await requireUserId()
    return app().service.sealedEventService.friendSealedEventRosters(userId)
  }),
)

export const sealedEventRosterSharing = createServerFn({ method: 'GET' })
  .validator(sealedEventSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const userId = await requireUserId()
      return app().service.sealedEventService.rosterSharing(data.token, data.eventToken, userId)
    }),
  )

export const shareSealedEventRoster = createServerFn({ method: 'POST' })
  .validator(shareSealedEventRosterSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.sealedEventService.shareRoster(
        data.token,
        data.eventToken,
        userId,
        data.submittedAt,
        data.rosterId,
      )
      captureMutation(userId, 'sealed_event_roster_published')
      return result
    }),
  )

export const setSealedStartingPlan = createServerFn({ method: 'POST' })
  .validator(sealedStartingPlanSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.sealedEventService.setStartingPlan(data.token, userId, data.plan, data.eventToken)
      captureMutation(userId, 'sealed_event_starting_plan_updated', { planned: Object.keys(data.plan).length })
      return null
    }),
  )

export const dismissSealedEventRosterSharing = createServerFn({ method: 'POST' })
  .validator(sealedEventSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.sealedEventService.dismissRosterSharing(data.token, data.eventToken, userId)
      captureMutation(userId, 'sealed_event_roster_sharing_dismissed')
      return result
    }),
  )

export const unsealSealedEventRoster = createServerFn({ method: 'POST' })
  .validator(sealedEventRosterSchema)
  .handler(({ data }) => signedInAction(productActions.unsealSealedEventRoster, data))

export const chooseSealedEventSide = createServerFn({ method: 'POST' })
  .validator(chooseSealedEventSideSchema)
  .handler(({ data }) => signedInAction(productActions.chooseSealedEventSide, data))

export const updateSealedEvent = createServerFn({ method: 'POST' })
  .validator(updateSealedEventSchema)
  .handler(({ data }) => signedInAction(productActions.updateSealedEvent, data))

export const deleteSealedEvent = createServerFn({ method: 'POST' })
  .validator(tokenSchema)
  .handler(({ data }) => signedInAction(productActions.deleteSealedEvent, data))

export const createSealedEventBattle = createServerFn({ method: 'POST' })
  .validator(createSealedEventBattleSchema)
  .handler(({ data }) => signedInAction(productActions.createSealedEventBattle, data))

export const tableBattlefields = createServerFn({ method: 'GET' })
  .validator(tableBattlefieldsSchema)
  .handler(({ data }) =>
    rpc(async () =>
      app().service.sealedEventService.tableBattlefields(
        data.token,
        data.eventToken,
        await currentUserId(),
        data.missionPackId,
        await battlefieldRules(),
      ),
    ),
  )

export const setTableBattlefield = createServerFn({ method: 'POST' })
  .validator(setTableBattlefieldSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().service.sealedEventService.setTableBattlefield(
        data.token,
        data.eventToken ?? data.token,
        userId,
        data.round,
        data.table,
        data.missionPackId,
        data.battlefield,
        await battlefieldRules(),
      )
      captureMutation(userId, 'sealed_event_battlefield_set', {
        rolled: data.battlefield === 'roll',
        cleared: data.battlefield === null,
      })
    }),
  )

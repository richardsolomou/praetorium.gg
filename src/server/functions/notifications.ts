import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { app } from '../app'
import { forSignedIn, requireUserId } from '../playerSession'
import { registerPushDeviceRequest, registerWebPushRequest, unregisterPushDeviceRequest, unregisterWebPushRequest } from '../pushDevices'
import { mutationRpc, rpc } from '../rpc'
import { captureMutation } from '../mutationTelemetry'
import { pushDeviceSchema, pushDeviceForgetSchema, webPushEndpointSchema } from '../../contracts/schemas'
import { NOTICES_PER_USER } from '../../core/notificationConfig'
import { z } from 'zod'
import { webPushSubscriptionSchema } from '../../core/notifications'

export const notificationSettings = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    await requireUserId()
    return { available: app().push, webPushKey: app().webPushKey }
  }),
)

export const registerPushDevice = createServerFn({ method: 'POST' })
  .validator(pushDeviceSchema)
  .handler(({ data }) => registerPushDeviceRequest(getRequest(), data))

export const unregisterPushDevice = createServerFn({ method: 'POST' })
  .validator(pushDeviceForgetSchema)
  .handler(({ data }) => unregisterPushDeviceRequest(getRequest(), data.token))

/** Newest first; none signed out. */
export const notices = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.preferencesService.notices(id))),
)

/** For an app to dismiss the pushes of notices deleted while it was closed. */
export const deletedNoticeIds = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.preferencesService.deletedNoticeIds(id))),
)

const noticeIds = z.object({ ids: z.array(z.string().max(20)).min(1).max(NOTICES_PER_USER) })

export const markNoticesRead = createServerFn({ method: 'POST' })
  .validator(noticeIds)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const moved = await app().service.preferencesService.markNoticesRead(userId, data.ids)
      if (moved) captureMutation(userId, 'notices_read', { count: data.ids.length })
      return moved
    }),
  )

export const deleteNotices = createServerFn({ method: 'POST' })
  .validator(noticeIds)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const deleted = await app().service.preferencesService.deleteNotices(userId, data.ids)
      if (deleted) captureMutation(userId, 'notices_deleted', { count: deleted })
      return deleted
    }),
  )

export const registerWebPush = createServerFn({ method: 'POST' })
  .validator(webPushSubscriptionSchema)
  .handler(({ data }) => registerWebPushRequest(getRequest(), data))

export const unregisterWebPush = createServerFn({ method: 'POST' })
  .validator(webPushEndpointSchema)
  .handler(({ data }) => unregisterWebPushRequest(getRequest(), data.endpoint))

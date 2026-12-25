import type { z } from 'zod'
import { app } from './app'
import { requireSession, requireUser, requireUserId } from './playerSession'
import { mutationRpc } from './rpc'
import type { pushDeviceSchema } from '../contracts/schemas'
import type { WebPushSubscription } from '../core/notifications'

/**
 * Takes the request rather than reaching for it, so a test can put the WebView's own headers through the same origin
 * and session checks.
 */
export function registerPushDeviceRequest(request: Request, device: z.infer<typeof pushDeviceSchema>) {
  return mutationRpc(async () => {
    const { player, sessionId } = await requireSession(request)
    // An administrator's phone must not start receiving the impersonated player's notices.
    if (player.impersonatedBy) throw new Response('stop impersonating to register this device', { status: 403 })
    await app().service.preferencesService.registerPushDevice(player.id, device, sessionId)
    return null
  }, request)
}

/**
 * Also forgets whichever device this session registered, since one whose notifications were turned off can no longer
 * read its own token.
 */
export function unregisterPushDeviceRequest(request: Request, token?: string) {
  return mutationRpc(async () => {
    const { player, sessionId } = await requireSession(request)
    await app().repository.unregisterPushToken(player.id, token, sessionId)
    return null
  }, request)
}

export function registerWebPushRequest(request: Request, subscription: WebPushSubscription) {
  return mutationRpc(async () => {
    const player = await requireUser(request)
    if (player.impersonatedBy) throw new Response('stop impersonating to turn on notifications here', { status: 403 })
    await app().service.registerWebPushSubscription(player.id, subscription)
    return null
  }, request)
}

export function unregisterWebPushRequest(request: Request, endpoint: string) {
  return mutationRpc(async () => {
    await app().repository.unregisterWebPushSubscription(await requireUserId(request), endpoint)
    return null
  }, request)
}

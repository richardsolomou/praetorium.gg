import { useQuery } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { useEffect } from 'react'
import { authClient } from '../../authClient'
import { supportsNativePush } from '../../nativeBridge'
import { registerThisDevice } from '../../pushNotifications'
import { supportsWebPush, syncThisBrowser } from '../../webPush'
import { meQuery, notificationSettingsQuery } from '../../queries'

/**
 * Registers silently on every launch and session change, since a device belongs to the session that registered it and moves
 * to the account signed in now.
 */
export function NativePushRegistration() {
  const { data: me } = useQuery(meQuery())
  const sessionId = authClient.useSession().data?.session.id
  const player = me && !me.impersonatedBy ? me.id : null
  const { data: settings } = useQuery({ ...notificationSettingsQuery(), enabled: Boolean(player) })
  const available = Boolean(settings?.available)
  const webPushKey = settings?.webPushKey
  useEffect(() => {
    if (!player || !sessionId || !available || !supportsNativePush()) return
    void registerThisDevice(false).catch((error: unknown) => posthog.captureException(error, { operation: 'push_registration' }))
  }, [player, sessionId, available])
  // A browser that already allowed notifications, and only that one, is bound the same way.
  useEffect(() => {
    if (!player || !webPushKey || !supportsWebPush()) return
    void syncThisBrowser(webPushKey).catch((error: unknown) => posthog.captureException(error, { operation: 'web_push_registration' }))
  }, [player, webPushKey])
  return null
}

import { useQueryClient } from '@tanstack/react-query'
import { State, UnauthorizedError, type Subscription } from 'centrifuge'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { battleQuery, battlesQuery } from './queries'
import {
  batchedInvalidation,
  coalescedBy,
  invalidateAdminProductQueries,
  invalidateEveryProductQuery,
  productFamilies,
  publicProductFamilies,
} from './productSignals'
import { setLiveProductRefresh } from './liveProductRefresh'
import { holdRealtimeClient, realtimeToken, STATE_INVALIDATED } from './realtime'
import { watchBattleAnswers } from './offline/confirmedBattles'
import { battleCommandsSettled } from './pendingWrites'
import { battleReplayKey, meKey, reportKey, scoringDraftsKey } from './queries/queryKeys'

/** How long a realtime battle refresh waits for this device's own command to answer. */
const COMMAND_ANSWER_WAIT_MS = 3_000
/** How long a battle waits before asking for its channel again after the token route failed. */
const BATTLE_RETRY_MS = 10_000

/** Keeps an open battle current from its channel, or by polling while it has none, as a spectator always does. */
export function useLiveBattle(token: string) {
  const queryClient = useQueryClient()
  const [subscribed, setSubscribed] = useState(false)
  useEffect(() => watchBattleAnswers(token), [token])
  const refresh = useCallback(
    function refreshBattle(seq?: number, waited = false) {
      // This device's own command signals before its answer arrives, so the answer is awaited rather than fetched twice;
      // a send has no timeout, so one that hangs stops holding back other players' moves after a few seconds.
      const sending = waited ? undefined : battleCommandsSettled(token)
      if (sending) {
        void Promise.race([sending, new Promise((resolve) => setTimeout(resolve, COMMAND_ANSWER_WAIT_MS))]).then(() =>
          refreshBattle(seq, true),
        )
        return
      }
      if (seq !== undefined) {
        const held = queryClient.getQueryData<{ kind?: string; view?: { seq?: number } }>(battleQuery(token).queryKey)
        if (held?.kind === 'battle' && typeof held.view?.seq === 'number' && held.view.seq >= seq) {
          void queryClient.invalidateQueries({ queryKey: battlesQuery().queryKey })
          void queryClient.invalidateQueries({ queryKey: scoringDraftsKey(token) })
          return
        }
      }
      void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
      void queryClient.invalidateQueries({ queryKey: battlesQuery().queryKey })
      void queryClient.invalidateQueries({ queryKey: reportKey(token) })
      void queryClient.invalidateQueries({ queryKey: scoringDraftsKey(token) })
    },
    [queryClient, token],
  )

  useEffect(() => {
    const { client, release } = holdRealtimeClient()
    let subscription: Subscription | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    // A freeze rewrites an army in place, so it refetches the replay, offline copy and replayed points too.
    const refreshAll = () => {
      void queryClient.invalidateQueries({ queryKey: battleReplayKey(token) })
      refresh()
    }
    const open = () =>
      realtimeToken({ battle: token }).then(
        ({ token: first, channel }) => {
          if (stopped || !channel) return
          const opened = client.newSubscription(channel, {
            token: first,
            getToken: async () => (await realtimeToken({ battle: token })).token,
          })
          opened.on('publication', ({ data }: { data: { changes?: string[]; seq?: number } }) => {
            const changes = data.changes ?? []
            if (changes.includes('rules')) refreshAll()
            else if (changes.includes('log')) refresh(data.seq)
            else if (changes.includes('drafts')) void queryClient.invalidateQueries({ queryKey: scoringDraftsKey(token) })
          })
          // Each subscribe follows a gap the battle may have moved in; a recovered one replays the latest publication itself.
          opened.on('subscribed', ({ wasRecovering, recovered }) => {
            setSubscribed(true)
            if (!wasRecovering || !recovered) refreshAll()
          })
          opened.on('subscribing', () => setSubscribed(false))
          opened.on('unsubscribed', () => setSubscribed(false))
          opened.subscribe()
          subscription = opened
        },
        (error: unknown) => {
          // A viewer who is not seated is refused every time, so the battle polls instead of asking again.
          if (stopped || error instanceof UnauthorizedError) return
          retry = setTimeout(open, BATTLE_RETRY_MS)
        },
      )
    void open()
    return () => {
      stopped = true
      clearTimeout(retry)
      if (subscription) client.removeSubscription(subscription)
      setSubscribed(false)
      release()
    }
  }, [queryClient, refresh, token])

  useEffect(() => {
    if (subscribed) return
    const timer = window.setInterval(() => refresh(), 5_000)
    return () => window.clearInterval(timer)
  }, [refresh, subscribed])
}

/** The shortest gap between two refetches of one signal scope. */
const SIGNAL_WINDOW_MS = 10_000
/**
 * How long after its session ends a page waits to read who is signed in. A session replaced by a sign-in step such as
 * two-factor setup is revoked before the response carrying its successor's cookie arrives, and reading sooner would
 * sign the page out.
 */
const SESSION_SETTLE_MS = 5_000

/** Keeps every page's product queries current from the page's realtime connection, or by polling while it is down. */
export function LiveProduct({ signedIn }: { signedIn: boolean }) {
  useLiveProduct(signedIn)
  return null
}

export function useLiveProduct(signedIn: boolean) {
  const queryClient = useQueryClient()
  const [connected, setConnected] = useState(false)
  const { refresh, refreshPublic, refreshActivity } = useMemo(() => {
    const invalidate = batchedInvalidation(queryClient)
    return {
      refresh: coalescedBy(SIGNAL_WINDOW_MS, (scope?: string) => void invalidate(productFamilies(scope))),
      refreshPublic: coalescedBy(SIGNAL_WINDOW_MS, (scope?: string) => void invalidate(publicProductFamilies(scope))),
      refreshActivity: coalescedBy(500, () => void invalidate(publicProductFamilies('discover-activity'))),
    }
  }, [queryClient])
  useEffect(
    () => () => {
      refresh.cancel()
      refreshPublic.cancel()
      refreshActivity.cancel()
    },
    [refresh, refreshPublic, refreshActivity],
  )
  // Either the signals or the fallback refresh below keeps product data current, so feeds need no timer of their own.
  useEffect(() => {
    setLiveProductRefresh(true)
    return () => setLiveProductRefresh(false)
  }, [])
  const refreshEverything = useCallback(() => {
    void invalidateEveryProductQuery(queryClient, signedIn)
    if (signedIn) void invalidateAdminProductQueries(queryClient)
  }, [queryClient, signedIn])

  useEffect(() => {
    // The connection token names who is signed in, so a change of sign-in reconnects with a new one.
    const { client, release } = holdRealtimeClient({ signedIn })
    let synced = false
    let resyncing = false
    let settling: ReturnType<typeof setTimeout> | undefined
    // Every server-side channel reports its failed recovery separately, and one refetch covers them all.
    const resync = () => {
      if (resyncing) return
      resyncing = true
      queueMicrotask(() => {
        resyncing = false
        refreshEverything()
      })
    }
    const joined = () => {
      setConnected(true)
      // What changed between this page's reads and its first connection was never published to it.
      if (!synced) resync()
      synced = true
    }
    const lost = ({ code }: { code: number }) => {
      setConnected(false)
      // The session behind this connection ended or changed, so the page reads who is signed in again.
      if (code !== STATE_INVALIDATED && code < 3500) return
      clearTimeout(settling)
      settling = setTimeout(() => void queryClient.invalidateQueries({ queryKey: meKey() }), SESSION_SETTLE_MS)
    }
    const subscribed = ({ wasRecovering, recovered }: { wasRecovering: boolean; recovered: boolean }) => {
      if (wasRecovering && !recovered) resync()
    }
    const publication = ({ channel, data }: { channel: string; data: { scope?: string; scopes?: string[] } }) => {
      if (channel.startsWith('user:')) for (const scope of data.scopes ?? []) refresh(scope)
      else if (channel === 'admin:users') void invalidateAdminProductQueries(queryClient, data.scope)
      else if (channel === 'public:signals') refreshPublic(data.scope)
      else if (channel === 'public:discover') refreshActivity()
    }
    if (client.state === State.Connected) joined()
    client.on('connected', joined)
    client.on('connecting', lost)
    client.on('disconnected', lost)
    client.on('subscribed', subscribed)
    client.on('publication', publication)
    return () => {
      client.off('connected', joined)
      client.off('connecting', lost)
      client.off('disconnected', lost)
      client.off('subscribed', subscribed)
      client.off('publication', publication)
      clearTimeout(settling)
      setConnected(false)
      release()
    }
  }, [queryClient, refresh, refreshActivity, refreshEverything, refreshPublic, signedIn])

  useEffect(() => {
    if (connected) return
    const timer = window.setInterval(refreshEverything, 20_000)
    return () => window.clearInterval(timer)
  }, [connected, refreshEverything])
}

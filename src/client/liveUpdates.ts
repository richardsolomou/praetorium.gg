import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { State, UnauthorizedError, type Centrifuge, type Subscription } from 'centrifuge'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LivePositions } from '../contracts/realtime'
import { battleQuery, battlesQuery } from './queries'
import {
  batchedInvalidation,
  coalescedBy,
  invalidateAdminProductQueries,
  invalidateEveryProductQuery,
  isSignalled,
  productFamilies,
  publicProductFamilies,
} from './productSignals'
import { setLiveProductRefresh } from './liveProductRefresh'
import { holdRealtimeClient, realtimeToken, STATE_INVALIDATED } from './realtime'
import { watchBattleAnswers } from './offline/confirmedBattles'
import { dropClosedGroups } from './offline/groupCopies'
import { battleCommandsSettled } from './pendingWrites'
import { battleReplayKey, livePositionsKey, meKey, reportKey, scoringDraftsKey } from './queries/queryKeys'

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
          // A reconnect replays every publication it missed in one task, so they are read as one change.
          let batch: { changes: Set<string>; seqs: (number | undefined)[] } | undefined
          const flush = () => {
            const { changes, seqs } = batch!
            batch = undefined
            if (stopped) return
            if (changes.has('rules')) refreshAll()
            // A log change that names no command always refetches, whatever the others name.
            else if (changes.has('log')) refresh(seqs.includes(undefined) ? undefined : Math.max(...(seqs as number[])))
            else if (changes.has('drafts')) void queryClient.invalidateQueries({ queryKey: scoringDraftsKey(token) })
          }
          opened.on('publication', ({ data }: { data: { changes?: string[]; seq?: number } }) => {
            if (!batch) {
              batch = { changes: new Set(), seqs: [] }
              queueMicrotask(flush)
            }
            for (const change of data.changes ?? []) batch.changes.add(change)
            if (data.changes?.includes('log')) batch.seqs.push(data.seq)
          })
          // Each subscribe follows a gap the battle may have moved in; a recovered one replays what it missed itself.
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

/** How long a return to the page waits for its connection to say what changed before rereading what may be old. */
const RETURN_WAIT_MS = 2_000

/** The most a channel keeps (`history_size` in `scripts/realtime.ts`), so a longer gap shows as publications missing. */
const HISTORY_LIMIT = 100

/**
 * What was published to each of this viewer's channels since the page was rendered, null for a channel whose history no
 * longer reaches back that far. Null for them all when the page carries no positions or was rendered for someone else.
 */
async function missedSince(client: Centrifuge, queryClient: QueryClient) {
  const positions = queryClient.getQueryData<LivePositions>(livePositionsKey())
  const me = queryClient.getQueryData<{ id: string; role: string } | null>(meKey())
  if (!positions || (me && !positions[`user:${me.id}`]) || (me?.role === 'admin' && !positions['admin:users'])) return null
  return Promise.all(
    Object.entries(positions).map(async ([channel, since]) => {
      const history = await client.history(channel, { since, limit: HISTORY_LIMIT }).catch(() => null)
      // Fewer than the channel has counted since means some are gone.
      const complete = history && history.publications.length === history.offset - since.offset
      return { channel, publications: complete ? history.publications : null }
    }),
  )
}

/** Keeps every page's product queries current from the page's realtime connection, or by polling while it is down. */
export function LiveProduct({ signedIn }: { signedIn: boolean }) {
  useLiveProduct(signedIn)
  return null
}

export function useLiveProduct(signedIn: boolean) {
  const queryClient = useQueryClient()
  const [connected, setConnected] = useState(false)
  const { refresh, refreshPublic, refreshActivity, refreshCopies } = useMemo(() => {
    const invalidate = batchedInvalidation(queryClient)
    return {
      refresh: coalescedBy(SIGNAL_WINDOW_MS, (scope?: string) => void invalidate(productFamilies(scope))),
      refreshPublic: coalescedBy(SIGNAL_WINDOW_MS, (scope?: string) => void invalidate(publicProductFamilies(scope))),
      refreshActivity: coalescedBy(500, () => void invalidate(publicProductFamilies('discover-activity'))),
      // The lists it reads must be as new as the signal, whatever this page still holds. A failed read leaves the next refresh to it.
      refreshCopies: coalescedBy(SIGNAL_WINDOW_MS, () => void dropClosedGroups(queryClient, 0).catch(() => {})),
    }
  }, [queryClient])
  useEffect(
    () => () => {
      refresh.cancel()
      refreshPublic.cancel()
      refreshActivity.cancel()
      refreshCopies.cancel()
    },
    [refresh, refreshPublic, refreshActivity, refreshCopies],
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
    let stopped = false
    let synced = false
    const unrecovered = new Set<string>()
    let settling: ReturnType<typeof setTimeout> | undefined
    // Every server-side channel reports its failed recovery separately, and one refetch covers them all. Every public
    // battle fills the public channels, so a gap too long for those rereads only what they name, not the player's own data.
    const resync = (channel = '') => {
      if (!unrecovered.size)
        queueMicrotask(() => {
          const publicOnly = [...unrecovered].every((each) => each.startsWith('public:'))
          unrecovered.clear()
          if (stopped) return
          if (publicOnly) refreshPublic()
          else {
            refreshEverything()
            refreshCopies()
          }
        })
      unrecovered.add(channel)
    }
    let returning: ReturnType<typeof setTimeout> | undefined
    const caughtUp = () => {
      clearTimeout(returning)
      returning = undefined
    }
    /**
     * Rereads what the return left to the connection, once the connection can't answer for it. The library's own stale mark
     * is set by a timer, which the system stops while the app is away.
     */
    const rereadFrom = (returnedAt: number) => {
      caughtUp()
      void queryClient.refetchQueries(
        { type: 'active', predicate: (query) => isSignalled(query) && query.state.dataUpdatedAt < returnedAt },
        { cancelRefetch: false },
      )
    }
    const returned = () => {
      if (document.visibilityState !== 'visible') return
      // The system stops a page's timers while the app is away, so a signal held for its window would wait that out now.
      refresh.flush()
      refreshPublic.flush()
      const now = Date.now()
      if (client.state === State.Disconnected) return rereadFrom(now)
      // Each return waits afresh: the one before may have been cut short by leaving again, with its answer still to come.
      clearTimeout(returning)
      const wait = setTimeout(() => rereadFrom(now), RETURN_WAIT_MS)
      returning = wait
      // An answer over a connection that stayed up comes after everything published to it. One the system dropped unseen
      // never answers, and one being reopened replays what it missed as it joins.
      if (client.state !== State.Connected) return
      void client.history('public:signals', { limit: 0 }).then(
        () => {
          if (returning === wait) caughtUp()
        },
        () => {},
      )
    }
    const joined = () => {
      setConnected(true)
      // What changed between this page's reads and its first connection was never published to it.
      if (synced) caughtUp()
      else void catchUp().then(caughtUp)
      synced = true
    }
    const lost = ({ code }: { code: number }) => {
      setConnected(false)
      // The session behind this connection ended or changed, so the page reads who is signed in again.
      if (code !== STATE_INVALIDATED && code < 3500) return
      clearTimeout(settling)
      settling = setTimeout(() => void queryClient.invalidateQueries({ queryKey: meKey() }), SESSION_SETTLE_MS)
    }
    const subscribed = ({ channel, wasRecovering, recovered }: { channel: string; wasRecovering: boolean; recovered: boolean }) => {
      if (wasRecovering && !recovered) resync(channel)
    }
    const publication = ({ channel, data }: { channel: string; data: { scope?: string; scopes?: string[] } }) => {
      if (channel.startsWith('user:')) {
        const scopes = data.scopes ?? []
        for (const scope of scopes) refresh(scope)
        // Coming into a group or going out of it says both, as a change to a group's game does.
        if (scopes.includes('groups') && scopes.includes('sealed-events')) refreshCopies()
      } else if (channel === 'admin:users') void invalidateAdminProductQueries(queryClient, data.scope)
      else if (channel === 'public:signals') refreshPublic(data.scope)
      else if (channel === 'public:discover') refreshActivity()
    }
    /** Replays what was published since the server began rendering this page, or refetches everything when that is unknown. */
    const catchUp = async () => {
      const missed = await missedSince(client, queryClient)
      if (stopped) return
      if (!missed) return resync()
      for (const { channel, publications } of missed) {
        if (publications) for (const { data } of publications) publication({ channel, data })
        else resync(channel)
      }
    }
    if (client.state === State.Connected) joined()
    client.on('connected', joined)
    client.on('connecting', lost)
    client.on('disconnected', lost)
    client.on('subscribed', subscribed)
    client.on('publication', publication)
    document.addEventListener('visibilitychange', returned)
    return () => {
      document.removeEventListener('visibilitychange', returned)
      caughtUp()
      client.off('connected', joined)
      client.off('connecting', lost)
      client.off('disconnected', lost)
      client.off('subscribed', subscribed)
      client.off('publication', publication)
      clearTimeout(settling)
      stopped = true
      setConnected(false)
      release()
    }
  }, [queryClient, refresh, refreshActivity, refreshCopies, refreshEverything, refreshPublic, signedIn])

  useEffect(() => {
    if (connected) return
    const timer = window.setInterval(refreshEverything, 20_000)
    return () => window.clearInterval(timer)
  }, [connected, refreshEverything])
}

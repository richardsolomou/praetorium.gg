import { useQuery, useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { IdentityChangedError, setGlobalLogLevel } from 'spacetimedb'
import { z } from 'zod'
import { DbConnection, tables } from '../spacetime/generated'
import { battleQuery, battlesQuery } from './queries'
import { maintainSpacetimeConnection, type SpacetimeLink } from './spacetimeConnection'
import {
  batchedInvalidation,
  coalescedBy,
  invalidateAdminProductQueries,
  invalidateEveryProductQuery,
  productFamilies,
  publicProductFamilies,
} from './productSignals'
import { setLiveProductRefresh } from './liveProductRefresh'
import { isExpectedRealtimeDisconnect, RealtimeHttpError } from './realtimeErrors'
import { withTimeout } from './abortSignals'
import { battleCommandsSettled } from './pendingWrites'
import { battleReplayKey, meKey, realtimeModeKey, reportKey, scoringDraftsKey } from './queries/queryKeys'

/** The SpacetimeDB proxy on the page's own origin, which a local server may have named by another host. */
const browserUri = (uri: string) => new URL(new URL(uri).pathname, window.location.origin).toString()

export function useRealtimeConfig() {
  const { data, error } = useQuery({
    queryKey: realtimeModeKey(),
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/realtime/mode', { signal: withTimeout(signal, 10_000) })
      if (!response.ok) throw new RealtimeHttpError('Realtime mode', response.status)
      const parsed = z.object({ mode: z.literal('spacetime'), database: z.string().min(1), uri: z.url() }).parse(await response.json())
      return { ...parsed, uri: browserUri(parsed.uri) }
    },
    staleTime: Infinity,
  })
  useEffect(() => {
    if (error) report(error)
  }, [error])
  return data ?? null
}

type RealtimeConfig = NonNullable<ReturnType<typeof useRealtimeConfig>>

const ticketSchema = z.object({
  token: z.string().min(1),
  database: z.string().min(1),
  uri: z.url(),
  battleId: z.string().nullable(),
})

async function ticket(battle?: string) {
  const url = battle ? `/api/spacetime/token?battle=${encodeURIComponent(battle)}` : '/api/spacetime/token'
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new RealtimeHttpError('Spacetime token', response.status)
  const issued = ticketSchema.parse(await response.json())
  return { ...issued, uri: browserUri(issued.uri) }
}

async function guestTicket(config: RealtimeConfig) {
  const response = await fetch(new URL('v1/identity', config.uri), { method: 'POST', cache: 'no-store' })
  // A browser always POSTs here; only a crawler that resends it as a GET gets 405, and asking again gets the same answer.
  if (response.status === 405) return null
  if (!response.ok) throw new RealtimeHttpError('Spacetime guest token', response.status)
  const { token } = z.object({ token: z.string().min(1) }).parse(await response.json())
  return { token, database: config.database, uri: config.uri, battleId: null }
}

// A hidden tab's socket is often closed by the browser to save power, which is not an outage the player sees.
const hidden = () => globalThis.document?.visibilityState === 'hidden'
/** Telemetry for one of the page's connections: the battle being viewed, or the product signals every page holds. */
const outages = (kind: 'battle' | 'product') => ({
  lost: (how: 'interrupted' | 'failed', wasUp: boolean, unseen: boolean) =>
    posthog.capture('realtime_connection_lost', { how, hidden: unseen, connection: kind, was_up: wasUp }),
  restored: (downMs: number) =>
    posthog.capture('realtime_connection_restored', { down_ms: Math.round(downMs), hidden: hidden(), connection: kind }),
})

function report(error: unknown) {
  if (isExpectedRealtimeDisconnect(error)) return
  posthog.captureException(error, { operation: 'spacetime_realtime' })
  console.error({ event: 'spacetime_realtime_failed', error })
}

type Ticket = { token: string; database: string; uri: string }

/** The SDK rides out a dropped socket on its own; the loop replaces the connection only once it gives up. */
function connection<T extends Ticket>(issued: T, link: SpacetimeLink<T>, identityChanged?: () => void) {
  // The SDK logs every connect at info through console.log, which console capture records; failures reach report().
  setGlobalLogLevel('warn')
  return DbConnection.builder()
    .withUri(issued.uri)
    .withDatabaseName(issued.database)
    .withToken(issued.token)
    .withAutomaticReconnect()
    .withTokenProvider(async () => (await link.renew()).token)
    .onDisconnect((_current, _error, retrying) => (retrying === undefined ? link.failed() : link.interrupted()))
    .onConnectError((_current, error, retrying) => {
      if (error instanceof IdentityChangedError) identityChanged?.()
      if (retrying === undefined) link.failed(error)
      else link.interrupted(error)
    })
}

/** How long a realtime battle refresh waits for this device's own command to answer. */
const COMMAND_ANSWER_WAIT_MS = 3_000

export function useSpacetimeLiveBattle(token: string) {
  const queryClient = useQueryClient()
  const [subscribed, setSubscribed] = useState(false)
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
  const refreshDrafts = useCallback(() => void queryClient.invalidateQueries({ queryKey: scoringDraftsKey(token) }), [queryClient, token])

  useEffect(() => {
    let leaving = false
    // A freeze rewrites an army in place and moves no seq, so the count of frozen armies says when to read the battle again:
    // first against the armies the screen already shows frozen, then against the count it last saw, across reconnects.
    let frozenSeen: number | undefined
    const rulesSignal = (frozen: number) => {
      const held = queryClient.getQueryData<{ kind?: string; view?: { players?: { roster?: { frozenRules?: unknown } | null }[] } }>(
        battleQuery(token).queryKey,
      )
      const seen =
        frozenSeen ??
        (held?.kind === 'battle' ? (held.view?.players ?? []).filter((player) => player.roster?.frozenRules).length : undefined)
      frozenSeen = frozen
      if (frozen === seen) return
      void queryClient.invalidateQueries({ queryKey: battleReplayKey(token) })
      refresh()
    }
    const stop = maintainSpacetimeConnection({
      issue: async () => {
        // A viewer who is not seated is refused every time, so the battle polls instead of asking again.
        const issued = await ticket(token).catch((error: unknown) => {
          if (error instanceof RealtimeHttpError && [401, 403, 404].includes(error.status)) return null
          throw error
        })
        const battleId = issued?.battleId
        return issued && battleId ? { ...issued, battleId } : null
      },
      open: (issued, link) => {
        const { failed, isCurrent, ready } = link
        const battleId = issued.battleId
        const opened = connection(issued, link)
          .onConnect((current) => {
            if (!isCurrent()) return
            current.db.mySession.onDelete(() => failed())
            current.db.myBattleSignals.onInsert((_context, row) => {
              if (row.battleId === battleId) refresh(row.seq)
            })
            current.db.myBattleSignals.onUpdate((_context, _previous, row) => {
              if (row.battleId === battleId) refresh(row.seq)
            })
            current.db.myScoringDraftSignals.onInsert((_context, row) => {
              if (row.battleId === battleId) refreshDrafts()
            })
            current.db.myScoringDraftSignals.onUpdate((_context, _previous, row) => {
              if (row.battleId === battleId) refreshDrafts()
            })
            current.db.myBattleRuleSignals.onInsert((_context, row) => {
              if (row.battleId === battleId) rulesSignal(row.frozen)
            })
            current.db.myBattleRuleSignals.onUpdate((_context, _previous, row) => {
              if (row.battleId === battleId) rulesSignal(row.frozen)
            })
            // The row leaves when the battle is deleted or this player loses their seat, so the screen asks again.
            current.db.myBattleSignals.onDelete((_context, row) => {
              if (row.battleId === battleId) refresh()
            })
            current
              .subscriptionBuilder()
              .onApplied(() => {
                if (!isCurrent()) return
                ready()
                setSubscribed(true)
                refresh(Array.from(current.db.myBattleSignals.iter()).find((row) => row.battleId === battleId)?.seq)
                const rules = Array.from(current.db.myBattleRuleSignals.iter()).find((row) => row.battleId === battleId)
                if (rules) rulesSignal(rules.frozen)
                void current.reducers.watchBattle({ battleId }).catch(report)
              })
              .onError((context) => failed(new Error(context.event?.message || 'Battle subscription failed')))
              .subscribe([tables.mySession, tables.myBattleSignals, tables.myScoringDraftSignals, tables.myBattleRuleSignals])
          })
          .build()
        return {
          disconnect: () => {
            if (!leaving) return opened.disconnect()
            // The server keeps a watch until the session lapses and caps how many one session holds, so leaving gives it back.
            // A connection that is offline or closed refuses the call, and its watch lapses with the session instead.
            void opened.reducers
              .unwatchBattle({ battleId })
              .catch(() => undefined)
              .finally(() => opened.disconnect())
          },
        }
      },
      inactive: () => setSubscribed(false),
      report,
      ...outages('battle'),
    })
    return () => {
      leaving = true
      stop()
    }
  }, [queryClient, refresh, refreshDrafts, token])

  useEffect(() => {
    if (subscribed) return
    const timer = window.setInterval(() => refresh(), 5_000)
    return () => window.clearInterval(timer)
  }, [refresh, subscribed])
}

/** The shortest gap between two refetches of one signal scope. */
const SIGNAL_WINDOW_MS = 10_000

/** Keeps every page's product queries current while the realtime service is reachable. */
export function LiveProduct({ signedIn }: { signedIn: boolean }) {
  useSpacetimeLiveProduct(useRealtimeConfig(), signedIn)
  return null
}

export function useSpacetimeLiveProduct(config: RealtimeConfig | null, signedIn: boolean) {
  const queryClient = useQueryClient()
  const [subscribed, setSubscribed] = useState(false)
  const enabled = Boolean(config)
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
    if (!enabled) return
    setLiveProductRefresh(true)
    return () => setLiveProductRefresh(false)
  }, [enabled])
  const refreshAdmin = useCallback(
    (scope?: string) => {
      void invalidateAdminProductQueries(queryClient, scope)
    },
    [queryClient],
  )

  useEffect(() => {
    if (!config) return
    // Revisions seen by earlier connections, so a reconnect refreshes only what changed while it was away.
    const seen = {
      product: new Map<string, bigint>(),
      admin: new Map<string, bigint>(),
      public: new Map<string, bigint>(),
      activity: new Map<string, bigint>(),
    }
    let synced = false
    const catchUp = (
      revisions: Map<string, bigint>,
      rows: Iterable<{ scope: string; revision: bigint }>,
      run: (scope?: string) => void,
      first: boolean,
    ) => {
      for (const { scope, revision } of rows) {
        if (!first && revisions.get(scope) !== revision) run(scope)
        revisions.set(scope, revision)
      }
    }
    return maintainSpacetimeConnection({
      // Session rotation deletes its row before the new cookie arrives; only a ticket 401 rechecks authentication.
      issue: signedIn
        ? () =>
            ticket().catch((error: unknown) => {
              if (error instanceof RealtimeHttpError && error.status === 401) {
                void queryClient.invalidateQueries({ queryKey: meKey() })
              }
              throw error
            })
        : () => guestTicket(config),
      open: (issued, link) => {
        const { failed, isCurrent, ready } = link
        // A reconnect ticket for another session means the account changed in another tab, so this one reads it again.
        return connection(issued, link, () => void queryClient.invalidateQueries({ queryKey: meKey() }))
          .onConnect((current) => {
            if (!isCurrent()) return
            let applied = false
            if (signedIn) current.db.mySession.onDelete(() => failed())
            const signal =
              (revisions: Map<string, bigint>, run: (scope?: string) => void, listening = true) =>
              (row: { scope: string; revision: bigint }) => {
                // The subscription can replay rows its catch-up already read; an unchanged revision has nothing new.
                if (!applied || !listening || revisions.get(row.scope) === row.revision) return
                revisions.set(row.scope, row.revision)
                run(row.scope)
              }
            const product = signal(seen.product, refresh, signedIn)
            const admin = signal(seen.admin, refreshAdmin, signedIn)
            const publicSignal = signal(seen.public, refreshPublic)
            const activitySignal = signal(seen.activity, refreshActivity)
            current.db.myProductSignals.onInsert((_context, row) => product(row))
            current.db.myProductSignals.onUpdate((_context, _old, row) => product(row))
            current.db.myAdminSignals.onInsert((_context, row) => admin(row))
            current.db.myAdminSignals.onUpdate((_context, _old, row) => admin(row))
            current.db.publicProductSignals.onInsert((_context, row) => publicSignal(row))
            current.db.publicProductSignals.onUpdate((_context, _old, row) => publicSignal(row))
            current.db.discoverActivitySignal.onInsert((_context, row) => activitySignal(row))
            current.db.discoverActivitySignal.onUpdate((_context, _old, row) => activitySignal(row))
            current
              .subscriptionBuilder()
              .onApplied(() => {
                if (!isCurrent()) return
                applied = true
                ready()
                setSubscribed(true)
                const first = !synced
                synced = true
                if (first) void invalidateEveryProductQuery(queryClient, signedIn)
                if (first && signedIn) refreshAdmin()
                if (signedIn) catchUp(seen.product, current.db.myProductSignals.iter(), refresh, first)
                if (signedIn) catchUp(seen.admin, current.db.myAdminSignals.iter(), refreshAdmin, first)
                catchUp(seen.public, current.db.publicProductSignals.iter(), refreshPublic, first)
                catchUp(seen.activity, current.db.discoverActivitySignal.iter(), refreshActivity, first)
              })
              .onError((context) => failed(new Error(context.event?.message || 'Product subscription failed')))
              .subscribe(
                signedIn
                  ? [
                      tables.mySession,
                      tables.myProductSignals,
                      tables.myAdminSignals,
                      tables.publicProductSignals,
                      tables.discoverActivitySignal,
                    ]
                  : [tables.publicProductSignals, tables.discoverActivitySignal],
              )
          })
          .build()
      },
      inactive: () => setSubscribed(false),
      report,
      ...outages('product'),
      // Host-issued anonymous tokens do not expire; issuing another creates a different identity.
      expires: signedIn,
    })
  }, [config, queryClient, refresh, refreshAdmin, refreshPublic, refreshActivity, signedIn])

  useEffect(() => {
    if (!enabled || subscribed) return
    const timer = window.setInterval(() => {
      void invalidateEveryProductQuery(queryClient, signedIn)
      if (signedIn) refreshAdmin()
    }, 20_000)
    return () => window.clearInterval(timer)
  }, [enabled, queryClient, refreshAdmin, signedIn, subscribed])
}

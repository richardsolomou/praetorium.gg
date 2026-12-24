import { useRouter } from '@tanstack/react-router'
import { afterInitialScreen } from './background'
import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { APP_SNAPSHOT_QUERIES } from '../../contracts/appSnapshot'
import { captureAppSnapshot, deviceDocuments, restoreAppSnapshot } from './appSnapshot'
import { APP_ACCOUNT_EVENT, clearSavedApp, readAppSnapshot, writeAppSnapshot } from './appStorage'
import {
  battlesQuery,
  battlesFrom,
  friendBattlesQuery,
  friendshipsQuery,
  homeRostersQuery,
  sealedEventsQuery,
  meQuery,
  onboardingQuery,
  publicBattlesQuery,
  savedRosterSummariesQuery,
  standingsQuery,
  favouriteFactionsQuery,
  favouriteDetachmentsQuery,
  favouriteDatasheetsQuery,
  recentMatchupsQuery,
  abilityRemindersQuery,
  collectionQuery,
  collectionCountsQuery,
  collectionProgressQuery,
  collectionWishesQuery,
  collectionCountsAsQuery,
  playerDefaultsQuery,
  rosterTagsQuery,
  opponentsQuery,
} from '../queries'
import { refreshBattleFeed } from './refreshBattleFeed'
import { copied } from './copying'
import { keepCarriedAnswers } from './accountReads'
import { prepareBattles } from './prepareBattles'
import { prepareRosters } from './prepareRosters'
import { dropClosedGroups } from './groupCopies'
import { prepareSealedEvents } from './prepareSealedEvents'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../core/rosterLibrary'
import type { SavedCopyRead } from '../../server/functions/savedCopies'
import { meKey } from '../queries/queryKeys'
import { liveProductRefresh } from '../liveProductRefresh'
import { isSignalled } from '../productSignals'

/** How recent an answer a refresh keeps: the page's own reads land just before it. */
export const RECENT_ANSWER_MS = 60_000

/**
 * Whether a refresh of saved screens asks for this query again. A roster price depends only on its key, which holds
 * every input, so asking again repeats the costliest read for the same answer. What live updates cover is marked stale by
 * them when it changed or when they cannot tell (`useLiveProduct`), so a connection that lost nothing repeats nothing.
 */
export function refreshesSavedQuery({ queryKey, state }: { queryKey: readonly unknown[]; state: { dataUpdatedAt: number } }, now: number) {
  const family = String(queryKey[0])
  return (
    APP_SNAPSHOT_QUERIES.has(family) &&
    family !== 'me' &&
    family !== 'price' &&
    !(liveProductRefresh() && isSignalled({ queryKey })) &&
    now - state.dataUpdatedAt >= RECENT_ANSWER_MS
  )
}

/** How soon a changed screen joins the saved copy of the app's screens, once changes pause. */
const SNAPSHOT_MS = 250
/**
 * How long a battle's own changes wait to join it. Every tap changes them, and saving copies every screen the app holds,
 * so one save covers a run of taps. The battle itself is saved apart from this (`rememberBattle`), and leaving or hiding
 * the page saves at once.
 */
const BATTLE_SNAPSHOT_MS = 3_000
const BATTLE_SCREENS = new Set(['battle', 'battles', 'report'])

/** Switching back to the app within this long of the last refresh skips it; the screen in view refreshes itself. */
const FOREGROUND_REFRESH_MS = 10 * 60_000

export function AppPersistence() {
  const client = useQueryClient()
  const router = useRouter()
  useEffect(() => {
    let active = true
    let ready = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let saving = Promise.resolve()
    let refreshing = false
    let pendingRefresh = false
    let refreshedAt = -Infinity
    let accountChangePending = false
    // Ends the refresh's wait for an idle page, which a hidden tab never is, once another tab changed the account.
    let stopWaiting = () => {}
    let accountMoved = new Promise<void>((resolve) => (stopWaiting = resolve))
    const save = () => {
      if (!ready || accountChangePending) return
      clearTimeout(timer)
      timer = undefined
      saving = saving
        .catch(() => {})
        .then(() => (active && !accountChangePending ? writeAppSnapshot(captureAppSnapshot(client)) : undefined))
        .catch(() => {})
    }
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (
        !APP_SNAPSHOT_QUERIES.has(String(event.query.queryKey[0])) ||
        event.type === 'observerResultsUpdated' ||
        event.type === 'observerAdded' ||
        event.type === 'observerRemoved' ||
        event.type === 'observerOptionsUpdated'
      )
        return
      // Never put off by the next tap, so a battle played without a pause is still saved.
      if (BATTLE_SCREENS.has(String(event.query.queryKey[0]))) {
        timer ??= setTimeout(save, BATTLE_SNAPSHOT_MS)
        return
      }
      clearTimeout(timer)
      timer = setTimeout(save, SNAPSHOT_MS)
    })
    // Runs on reconnect, foreground and account change, never on a timer: each run refetches the whole snapshot, and screens in view already poll or subscribe.
    const refresh = async () => {
      if (!active || !ready || !navigator.onLine) return
      if (refreshing) {
        pendingRefresh = true
        return
      }
      refreshing = true
      refreshedAt = Date.now()
      try {
        const me = await client.query({ ...meQuery(), staleTime: 0 })
        if (!active) return
        if (!pendingRefresh) accountChangePending = false
        const startedAt = Date.now()
        await client.invalidateQueries({ predicate: (query) => refreshesSavedQuery(query, startedAt) })
        if (!active || (client.getQueryData<{ id: string } | null>(meKey())?.id ?? null) !== (me?.id ?? null)) return
        // An account notice counts before `me` is read again: until then this tab still holds the account that left.
        const stillSignedInAs = (id: string | null) =>
          active && !accountChangePending && (client.getQueryData<{ id: string } | null>(meKey())?.id ?? null) === id
        // The page's own work goes first: each batch below waits until the browser has nothing else to do.
        const idle = () => Promise.race([new Promise<void>((resolve) => void afterInitialScreen(router, resolve, 0, null)), accountMoved])
        await idle()
        if (!stillSignedInAs(me?.id ?? null)) return
        const copy = <T,>(read: SavedCopyRead, work: () => Promise<T>) => copied(read, undefined, work)
        await Promise.allSettled([
          copy('publicBattles', () => refreshBattleFeed(client, publicBattlesQuery())),
          ...(me
            ? [
                copy('myBattles', () => refreshBattleFeed(client, battlesQuery())).then((feed) =>
                  prepareBattles(client, battlesFrom(feed).slice(0, ROSTER_LIBRARY_BATCH_SIZE), () => stillSignedInAs(me.id), idle),
                ),
                copy('friendBattles', () => refreshBattleFeed(client, friendBattlesQuery())),
                copy('homeRosters', () => client.query({ ...homeRostersQuery(), staleTime: Infinity })),
                copy('listSealedEvents', () => client.query({ ...sealedEventsQuery(), staleTime: Infinity })).then((sealedEvents) =>
                  prepareSealedEvents(client, sealedEvents, me.id, () => stillSignedInAs(me.id), idle),
                ),
                dropClosedGroups(client, Infinity),
                copy('collection', () => client.query({ ...collectionQuery(), staleTime: Infinity })),
                copy('collectionCounts', () => client.query({ ...collectionCountsQuery(), staleTime: Infinity })),
                copy('collectionProgress', () => client.query({ ...collectionProgressQuery(), staleTime: Infinity })),
                copy('collectionWishes', () => client.query({ ...collectionWishesQuery(), staleTime: Infinity })),
                copy('collectionCountsAs', () => client.query({ ...collectionCountsAsQuery(), staleTime: Infinity })),
                copy('playerDefaults', () => client.query({ ...playerDefaultsQuery(), staleTime: Infinity })),
                copy('rosterTags', () => client.query({ ...rosterTagsQuery(), staleTime: Infinity })),
                copy('opponents', () => client.query({ ...opponentsQuery(), staleTime: Infinity })),
                copy('friendships', () => client.query({ ...friendshipsQuery(), staleTime: Infinity })),
                copy('onboardingProgress', () => client.query({ ...onboardingQuery(), staleTime: Infinity })),
                copy('favouriteFactions', () => client.query({ ...favouriteFactionsQuery(), staleTime: Infinity })),
                copy('favouriteDetachments', () => client.query({ ...favouriteDetachmentsQuery(), staleTime: Infinity })),
                copy('favouriteDatasheets', () => client.query({ ...favouriteDatasheetsQuery(), staleTime: Infinity })),
                copy('recentMatchups', () => client.query({ ...recentMatchupsQuery(), staleTime: Infinity })),
                copy('abilityReminders', () => client.query({ ...abilityRemindersQuery(), staleTime: Infinity })),
                copy('savedRosterSummaries', () => client.query({ ...savedRosterSummariesQuery(), staleTime: Infinity })).then(
                  (summaries) => prepareRosters(client, summaries, () => stillSignedInAs(me.id), idle),
                ),
              ]
            : [client.query({ ...standingsQuery(), staleTime: Infinity })]),
        ])
      } catch {
        // Saved data remains available when the service cannot be reached.
      } finally {
        refreshing = false
        if (active) save()
        if (pendingRefresh) {
          pendingRefresh = false
          void refresh()
        }
      }
    }
    const foreground = () => {
      if (document.visibilityState === 'visible' && Date.now() - refreshedAt >= FOREGROUND_REFRESH_MS) void refresh()
      save()
    }
    const reconnect = () => void refresh()
    const accountChanged = (event: StorageEvent) => {
      if (event.key !== APP_ACCOUNT_EVENT) return
      accountChangePending = true
      stopWaiting()
      accountMoved = new Promise((resolve) => (stopWaiting = resolve))
      window.PraetoriumAppSnapshot = undefined
      void readAppSnapshot()
        .catch(() => null)
        .then(() => refresh())
    }
    const cancelInitial = afterInitialScreen(router, () => {
      void (window.PraetoriumAppSnapshot ? deviceDocuments() : Promise.resolve(undefined)).then((documents) => {
        if (!active) return
        if (window.PraetoriumAppSnapshot) {
          const current = client.getQueryData<{ id: string } | null>(meKey())
          if (current !== undefined && (current?.id ?? null) !== window.PraetoriumAppSnapshot.owner) void clearSavedApp().catch(() => {})
          else restoreAppSnapshot(client, window.PraetoriumAppSnapshot, documents)
        }
        ready = true
        save()
        void keepCarriedAnswers(client).catch(() => {})
      })
    })
    const cancelPreparation = afterInitialScreen(router, () => void refresh(), 10_000)
    window.addEventListener('online', reconnect)
    window.addEventListener('pagehide', save)
    window.addEventListener('storage', accountChanged)
    document.addEventListener('visibilitychange', foreground)
    return () => {
      cancelInitial()
      cancelPreparation()
      save()
      active = false
      clearTimeout(timer)
      unsubscribe()
      window.removeEventListener('online', reconnect)
      window.removeEventListener('pagehide', save)
      window.removeEventListener('storage', accountChanged)
      document.removeEventListener('visibilitychange', foreground)
    }
  }, [client, router])
  return null
}

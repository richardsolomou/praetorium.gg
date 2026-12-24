import { offlineData } from './offline/runtime'
import { MutationCache, QueryCache, QueryClient, type Query } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { factTasksFinished, type OnboardingProgress } from '../core/onboarding'
import { isSignedOut } from '../core/session'
import { CONNECTION_LOST_MESSAGE, HttpStatusError, isFetchNetworkFailure } from './networkErrors'
import { OfflineRefusal } from './offline/offlineRefusal'
import { queryEventName } from './offline/reads'
import { captureAppSnapshot, restoreAppSnapshot } from './offline/appSnapshot'
import { writeAppSnapshot } from './offline/appStorage'
import { configureLocalRuntime } from './offline/localRuntime'
import { projectLocalState } from './functions'
import { liveProductRefresh } from './liveProductRefresh'
import { waitsForSignals } from './productSignals'
import { forgetFrozenScreens } from './features/shell/frozenScreen'
import { SETTLE_MS } from './useSettled'
import {
  favouriteDatasheetsKey,
  favouriteDetachmentsKey,
  favouriteFactionsKey,
  meKey,
  onboardingKey,
  recentMatchupsKey,
} from './queries/queryKeys'

/**
 * How long a page's data stays in memory after the player leaves it. Loaders reuse what is held and the page refreshes
 * it in place, so returning to a tab within this window never waits on the network. A server request's client keeps
 * the library's default, which schedules no timer, so the request's data is freed with it.
 */
const UNUSED_DATA_KEPT_MS = typeof window === 'undefined' ? Infinity : 30 * 60_000

/** Coming back to the page rereads what may be old, except what `useLiveProduct` rereads only once it knows it changed. */
const refetchOnWindowFocus = (query: Pick<Query, 'queryKey' | 'state'>) => !(liveProductRefresh() && waitsForSignals(query))

/** One client per browser session and one per server request, so cached data never crosses between users. */
export function createQueryClient() {
  // A run of edits each kept on the device as it is made (`meta.settles`) refreshes these once the edits pause, as one save
  // per pause did, so a held stepper reads onboarding once, and the next edit's write never waits on the snapshot's.
  let afterEdits: ReturnType<typeof setTimeout> | undefined
  // A task undone, as by deleting an only list, still arrives as a signal.
  const refreshOnboarding = () => {
    const progress = client.getQueryData<OnboardingProgress | null>(onboardingKey())
    if (!progress || !factTasksFinished(progress)) void client.invalidateQueries({ queryKey: onboardingKey() })
  }
  const refreshAfterEdits = () => {
    clearTimeout(afterEdits)
    afterEdits = setTimeout(() => {
      refreshOnboarding()
      void writeAppSnapshot(captureAppSnapshot(client)).catch(() => {})
    }, SETTLE_MS)
  }
  const client = new QueryClient({
    // A second is long enough that queries hydrated from the server render are not fetched again straight away.
    defaultOptions: {
      queries: { staleTime: 1000, gcTime: UNUSED_DATA_KEPT_MS, networkMode: 'always', refetchOnWindowFocus },
      mutations: { networkMode: 'always' },
    },
    queryCache: new QueryCache({ onError: reportQueryFailure, onSuccess: (_data, query) => void failing.delete(query) }),
    // Onboarding progress is folded from rows anything can write, so any successful write may have finished a task.
    // A save made offline posts nothing, so frozen copies of screens are dropped here as well as by `holdingSave`.
    mutationCache: new MutationCache({
      onMutate: forgetFrozenScreens,
      onSuccess: (_data, _variables, _result, mutation) => {
        if (!mutation.meta?.settles) refreshOnboarding()
      },
      onSettled: async (_data, error, _variables, _result, mutation) => {
        forgetFrozenScreens()
        if (error || typeof window === 'undefined') return
        if (mutation.meta?.settles) refreshAfterEdits()
        else await writeAppSnapshot(captureAppSnapshot(client)).catch(() => {})
      },
    }),
  })
  const saved = offlineData()
  if (saved) {
    client.setDefaultOptions({
      queries: { retry: false, staleTime: 1000, gcTime: UNUSED_DATA_KEPT_MS, networkMode: 'always', refetchOnWindowFocus },
      mutations: { networkMode: 'always' },
    })
    if (window.PraetoriumAppSnapshot) restoreAppSnapshot(client, window.PraetoriumAppSnapshot)
    if (client.getQueryData(meKey()) === undefined) client.setQueryData(meKey(), null)
    if (!client.getQueryData(meKey())) {
      client.setQueryData(favouriteFactionsKey(), [])
      client.setQueryData(favouriteDetachmentsKey(), [])
      client.setQueryData(favouriteDatasheetsKey(), [])
      client.setQueryData(recentMatchupsKey(), [])
    }
  }
  configureLocalRuntime(client, projectLocalState)
  return client
}

const isTimeout = (error: unknown) => error instanceof Error && error.name === 'TimeoutError'

export function errorMessage(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (isTimeout(error)) return 'That took too long. Try again.'
  if (isFetchNetworkFailure(error)) return CONNECTION_LOST_MESSAGE
  return error instanceof Error && error.message ? error.message : fallback
}

/** Rules text reports its own failures with the source that failed. */
const SELF_REPORTED = new Set(['rules-text'])

/** The release check polls unseen and retries within a minute, and the app shell cuts its connection whenever the system sign-in sheet opens. */
const UNREPORTED_WHEN_DISCONNECTED = new Set(['release'])

/**
 * Reads whose failure PostHog accepted and that have not loaded since. While realtime is down every page refetches all
 * its product reads every 20 seconds, so an outage would otherwise count each read once per refetch, in every open tab.
 */
const failing = new WeakSet<Pick<Query, 'queryKey'>>()

/**
 * Counts each read that started failing, by the static name its key starts with, and its repeats only after it loads
 * again; a signed-out or offline refusal is an answer, not a failure.
 */
function reportQueryFailure(error: unknown, query: Pick<Query, 'queryKey'>) {
  if (typeof window === 'undefined' || isSignedOut(error) || error instanceof OfflineRefusal) return
  const [name] = query.queryKey
  if (typeof name === 'string' && SELF_REPORTED.has(name)) return
  const reason = isFetchNetworkFailure(error) ? 'network' : isTimeout(error) ? 'timeout' : 'error'
  if (reason === 'network' && typeof name === 'string' && UNREPORTED_WHEN_DISCONNECTED.has(name)) return
  if (failing.has(query)) return
  const captured = posthog.capture('query_load_failed', {
    query: queryEventName(query.queryKey),
    reason,
    // Without a status, the class tells a malformed answer (SyntaxError, ZodError) from an unrecognised engine failure (TypeError); the message could carry data.
    ...(error instanceof HttpStatusError
      ? { status: error.status }
      : reason === 'error'
        ? { error_type: error instanceof Error ? error.name : typeof error }
        : {}),
    offline: !navigator.onLine,
  })
  // A drop that makes capture return nothing, such as the SDK's rate limit or a filter, leaves the next failure to try
  // again. An event the SDK accepts and later discards while sending still marks the read, so that streak goes uncounted.
  if (captured) failing.add(query)
}

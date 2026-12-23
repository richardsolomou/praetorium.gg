import { setTimeout as delay } from 'node:timers/promises'

/**
 * Waits until `origin` serves `revision` on `consecutive` health checks in a row; more than one
 * rides out replicas that update one at a time.
 *
 * `timeoutMs` restates `STARTUP_BUDGET_MS` instead of importing it: the deploy workflow runs this file alone,
 * copied out of the workflow's own revision with `git show`, so it cannot import a sibling module.
 */
export async function waitForWebRevision(
  origin: string,
  revision: string,
  {
    request = fetch,
    pause = () => delay(1_000),
    now = Date.now,
    timeoutMs = 30 * 60_000,
    consecutive = 1,
    deployment,
  }: {
    request?: typeof fetch
    pause?: () => Promise<unknown>
    now?: () => number
    timeoutMs?: number
    consecutive?: number
    /** Says how the deployment stands, for the timeout's message, and throws once it has failed. */
    deployment?: () => Promise<string>
  } = {},
) {
  const deadline = now() + timeoutMs
  let failure = 'no response'
  let streak = 0
  let state = ''
  let nextStateAt = now()
  while (now() < deadline) {
    try {
      const response = await request(new URL('/api/health', origin), {
        cache: 'no-store',
        signal: AbortSignal.timeout(Math.min(15_000, deadline - now())),
      })
      await response.body?.cancel()
      if (response.ok && response.headers.get('x-praetorium-revision') === revision) {
        if (++streak === consecutive) return
      } else {
        streak = 0
        failure = `HTTP ${response.status}, revision ${response.headers.get('x-praetorium-revision') ?? 'absent'}`
      }
    } catch (error) {
      streak = 0
      failure = error instanceof Error ? error.message : String(error)
    }
    if (deployment && now() >= nextStateAt) {
      state = `; ${await deployment()}`
      nextStateAt = now() + 5_000
    }
    await pause()
  }
  throw new Error(`Timed out waiting for ${origin} to serve ${revision}: ${failure}${state}`)
}

/** Dokploy's word for how the application's newest started deployment stands. Its answer holds secrets, so nothing else leaves here. */
export async function dokployStatus(url: string, apiKey: string, applicationId: string, request = fetch) {
  try {
    const response = await request(new URL(`/api/application.one?${new URLSearchParams({ applicationId })}`, url), {
      headers: { 'x-api-key': apiKey },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) return `HTTP ${response.status}`
    const { applicationStatus } = (await response.json()) as { applicationStatus?: unknown }
    return ['idle', 'running', 'done', 'error'].find((status) => status === applicationStatus) ?? 'unknown'
  } catch {
    return 'no answer'
  }
}

/**
 * Follows the deployment a deploy step just queued, for `waitForWebRevision`. Dokploy keeps showing the previous one's
 * status until it starts the new one, so whose an error is depends on `before`, the status read before queueing: after a
 * finished deployment it is the new one's, after a failed one only once another status has shown, and after one still
 * running it can't be told apart, so the wait keeps to its deadline.
 */
export function dokployDeployment(before: string, status: () => Promise<string>) {
  let started = before === 'done' || before === 'idle'
  return async () => {
    const now = await status()
    if (now === 'error' && started) throw new Error("Dokploy failed the deployment; its log is in the application's Deployments")
    started ||= before === 'error' && (now === 'running' || now === 'done')
    if (now === 'running') return 'Dokploy is still deploying it'
    if (now === 'done') return 'Dokploy deployed it, but its replica never became healthy'
    return `Dokploy's status is ${now}`
  }
}

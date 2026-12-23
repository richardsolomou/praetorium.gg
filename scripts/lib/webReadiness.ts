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

/**
 * Follows the deployment a deploy step just queued, for `waitForWebRevision`. Dokploy keeps the previous deployment's
 * status until it starts the new one, so an error counts only after another status. Its answer holds the application's
 * secrets, so nothing but the status leaves here, and an unanswered request leaves the wait to its deadline.
 */
export function dokployDeployment(url: string, apiKey: string, applicationId: string, request = fetch) {
  let started = false
  return async () => {
    let status: unknown
    try {
      const response = await request(new URL(`/api/application.one?${new URLSearchParams({ applicationId })}`, url), {
        headers: { 'x-api-key': apiKey },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) return `Dokploy answered ${response.status}`
      status = ((await response.json()) as { applicationStatus?: unknown }).applicationStatus
    } catch {
      return 'Dokploy did not answer'
    }
    if (status === 'error' && started) throw new Error("Dokploy failed the deployment; its log is in the application's Deployments")
    started ||= status !== 'error'
    if (status === 'running') return 'Dokploy is still deploying it'
    if (status === 'done') return 'Dokploy deployed it, but its replica never became healthy'
    return `Dokploy's status is ${status === 'error' || status === 'idle' ? status : 'unknown'}`
  }
}

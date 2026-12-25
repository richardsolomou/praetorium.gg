import { setTimeout as delay } from 'node:timers/promises'

/**
 * More than one `consecutive` check rides out replicas that update one at a time. `timeoutMs` restates `STARTUP_BUDGET_MS`
 * because the deploy workflow runs this file alone, copied out with `git show`, so it cannot import a sibling.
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
    /** Throws once the deployment has failed. */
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

/** The answer holds secrets, so nothing but the status leaves here. */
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
 * Dokploy shows the previous deployment's status until it starts the new one, so `before` tells whose an error is: after a
 * failed one it counts only once another status has shown, and after a running one it can't be told apart.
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

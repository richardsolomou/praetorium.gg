import packageJson from '../../package.json' with { type: 'json' }
import type { BeforeSendFn } from 'posthog-node'
import { hostVariable, postHogEnvironment, projectTokenVariable } from '../contracts/posthog'

/** The host readers use for this deployment, which separates production from previews and local stacks. */
export function deploymentHost(appUrl = process.env.APP_URL) {
  return appUrl ? URL.parse(appUrl)?.host : undefined
}

/** Only a deployed instance reports to the shared telemetry project. */
export const reportsToTelemetry = process.env.NODE_ENV === 'production'

/** Server exceptions carry no source-map release, so they name the build they came from instead. */
export function serverEventContext(host: string | undefined): BeforeSendFn {
  return (event) => {
    if (!event) return event
    const properties = {
      ...event.properties,
      ...(host ? { $host: host } : {}),
      ...(event.event === '$exception' ? { app_version: packageJson.version } : {}),
    }
    return { ...event, properties }
  }
}

/** Bounded attributes for an outbound request: no status means it never got an answer. */
export function requestOutcome(status?: number) {
  if (status === undefined) return { outcome: 'failed', status_class: 'none' }
  return { outcome: status < 400 ? 'success' : status < 500 ? 'refused' : 'error', status_class: `${Math.floor(status / 100)}xx` }
}

type AcceptedEvent = { event: string; distinctId: string | undefined; properties: Record<string, unknown> }

/**
 * Sends one event straight to PostHog's capture endpoint and resolves only once PostHog accepts it. The SDK drops an event
 * PostHog refuses with no more than an `error` event, which a caller that must not lose the event cannot see. Without a
 * distinct id the event is personless.
 */
export async function captureAccepted({ event, distinctId, properties }: AcceptedEvent, environment: NodeJS.ProcessEnv = process.env) {
  const posthog = postHogEnvironment({ projectToken: environment[projectTokenVariable], host: environment[hostVariable] })
  if (!posthog) throw new Error('PostHog is not configured')
  const response = await fetch(new URL('/i/v0/e/', posthog.host), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: posthog.projectToken,
      event,
      distinct_id: distinctId ?? crypto.randomUUID(),
      properties: { ...(distinctId ? {} : { $process_person_profile: false }), ...properties },
      timestamp: new Date().toISOString(),
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`PostHog capture answered ${response.status}`)
}

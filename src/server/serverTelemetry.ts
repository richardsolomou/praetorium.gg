import packageJson from '../../package.json' with { type: 'json' }
import type { EventMessage } from 'posthog-node'
import { deploymentHost, reportsToTelemetry, serverEventContext } from '../adapters/posthog'
import { globalSingleton } from '../lib/globalSingleton'
import { withoutBoundValues, withoutValuesInMessage } from './databaseErrors'
import { createTelemetry } from './telemetry'
import { trackWork } from './workInFlight'

/**
 * Shared by every bundle and silent outside production; the Nitro plugin in `shutdown.ts` shuts it down once the server
 * has drained.
 */
export const serverTelemetry = () =>
  globalSingleton(SERVER_TELEMETRY, () => {
    const host = deploymentHost()
    return createTelemetry(reportsToTelemetry ? process.env : {}, {
      serviceVersion: packageJson.version,
      resourceAttributes: host ? { 'deployment.host': host } : {},
      beforeSend: [withoutExceptionValues, serverEventContext(host)],
    })
  })

export const SERVER_TELEMETRY = 'praetorium.posthog'

/**
 * Autocapture sends an uncaught failed query as thrown, so its values are cut from each message; the stack repeats the
 * message, and any message line holding `at ` becomes a frame, so an entry that lost values loses its stack too.
 */
function withoutExceptionValues(event: EventMessage): EventMessage {
  const list: unknown = event.properties?.$exception_list
  if (event.event !== '$exception' || !Array.isArray(list)) return event
  const $exception_list = list.map((entry: { type?: unknown; value?: unknown; stacktrace?: unknown }) => {
    if (typeof entry.value !== 'string') return entry
    const value = withoutValuesInMessage(entry.type, entry.value)
    if (value === entry.value) return entry
    const { stacktrace: _, ...rest } = entry
    return { ...rest, value }
  })
  return { ...event, properties: { ...event.properties, $exception_list } }
}

type FailureRecord = { event: string; error?: unknown } & Record<string, unknown>

/** The detail, but not a failed query's values, stays in the server log. */
export function reportServerFailure(failure: FailureRecord, severity: 'warn' | 'error' = 'error') {
  const record = 'error' in failure ? { ...failure, error: withoutBoundValues(failure.error) } : failure
  if (severity === 'warn') console.warn(record)
  else console.error(record)
  if (!reportsToTelemetry) return
  const attributes = { job: record.event, error_type: record.error instanceof Error ? record.error.name : 'none' }
  const telemetry = serverTelemetry()
  telemetry.log(severity, record.event, attributes)
  telemetry.posthog.metrics.count('server.background.failures', 1, { attributes })
}

export function countServerMetric(name: string, attributes: Record<string, string | number>) {
  if (reportsToTelemetry) serverTelemetry().posthog.metrics.count(name, 1, { attributes })
}

/** Counts, times and fixed words only, never an id or a player's data. */
type DescribeSpan = (attributes: Record<string, string | number>) => void

export function withServerSpan<T>(name: string, work: (describe: DescribeSpan) => Promise<T>): Promise<T> {
  return trackWork(name, () =>
    reportsToTelemetry
      ? serverTelemetry().posthog.withSpan(name, (span) => work((attributes) => void span.setAttributes(attributes)))
      : work(() => {}),
  )
}

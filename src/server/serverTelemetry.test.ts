import { afterEach, expect, it, vi } from 'vitest'
import type { EventMessage } from 'posthog-node'
import { createTelemetry } from './telemetry'
import { SERVER_TELEMETRY, serverTelemetry } from './serverTelemetry'

vi.mock('./telemetry', () => ({ createTelemetry: vi.fn(() => ({})) }))
afterEach(() => vi.unstubAllEnvs())

it('attributes logs, metrics and spans to the public deployment host', () => {
  vi.stubEnv('APP_URL', 'https://praetorium.gg')
  serverTelemetry()
  expect(createTelemetry).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ resourceAttributes: { 'deployment.host': 'praetorium.gg' } }),
  )
})

it('cuts bound values from an exception neither reporter cleaned, keeping what names the failure', () => {
  // Mock calls are cleared between tests, so the client is created again to read the options it was given.
  ;(globalThis as unknown as Record<symbol, Map<string, unknown> | undefined>)[Symbol.for('praetorium.singletons')]?.delete(
    SERVER_TELEMETRY,
  )
  serverTelemetry()
  const [, options] = vi.mocked(createTelemetry).mock.lastCall!
  const send = (event: EventMessage) =>
    [options?.beforeSend ?? []].flat().reduce<EventMessage | null>((current, hook) => current && hook(current), event)
  const stacktrace = { type: 'raw', frames: [{ function: 'privateFrame', filename: 'private@example.test' }] }
  const exception = (...entries: { type: string; value: string; stacktrace?: typeof stacktrace }[]) => ({
    event: '$exception',
    properties: { $exception_list: entries },
  })

  const sent = send(
    exception(
      {
        type: 'Error',
        value: 'Failed query: insert into "user" ("email") values ($1)\nparams: private@example.test',
        stacktrace,
      },
      { type: 'PostgresError', value: 'invalid input syntax for type uuid: "private"value (SQLSTATE 22P02)"', stacktrace },
      { type: 'PostgresError', value: 'duplicate key value violates unique constraint "user_email_unique"', stacktrace },
    ),
  )

  expect(sent?.properties?.$exception_list).toEqual(
    exception(
      { type: 'Error', value: 'Failed query: insert into "user" ("email") values ($1)' },
      { type: 'PostgresError', value: 'invalid input syntax for type uuid: "…"' },
      { type: 'PostgresError', value: 'duplicate key value violates unique constraint "user_email_unique"', stacktrace },
    ).properties.$exception_list,
  )
})

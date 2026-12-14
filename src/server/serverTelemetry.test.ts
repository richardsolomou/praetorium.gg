import { afterEach, expect, it, vi } from 'vitest'
import type { EventMessage } from 'posthog-node'
import { createTelemetry } from './telemetry'
import { serverTelemetry } from './serverTelemetry'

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
  serverTelemetry()
  const [, options] = vi.mocked(createTelemetry).mock.calls[0]!
  const send = (event: EventMessage) =>
    [options?.beforeSend ?? []].flat().reduce<EventMessage | null>((current, hook) => current && hook(current), event)
  const exception = (...values: [type: string, value: string][]) => ({
    event: '$exception',
    properties: { $exception_list: values.map(([type, value]) => ({ type, value })) },
  })

  const sent = send(
    exception(
      ['Error', 'Failed query: insert into "user" ("email") values ($1)\nparams: private@example.test'],
      ['PostgresError', 'invalid input syntax for type uuid: "private"value (SQLSTATE 22P02)"'],
      ['PostgresError', 'duplicate key value violates unique constraint "user_email_unique"'],
    ),
  )

  expect(sent?.properties?.$exception_list).toEqual(
    exception(
      ['Error', 'Failed query: insert into "user" ("email") values ($1)'],
      ['PostgresError', 'invalid input syntax for type uuid: "…"'],
      ['PostgresError', 'duplicate key value violates unique constraint "user_email_unique"'],
    ).properties.$exception_list,
  )
})

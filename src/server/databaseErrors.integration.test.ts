import { inspect } from 'node:util'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { rpc } from './rpc'
import { reportServerFailure, serverTelemetry } from './serverTelemetry'

vi.mock('./app', () => ({ app: vi.fn() }))

// Values only a player's own write carries; none may reach a log, an exception, or the browser. The name holds a line
// shaped like a stack frame and the raw input a double quote, as free text such as a player search can.
const NAME = 'Private Player Name\n    at privateFrame (/private.js:1:1)'
const EMAIL = 'private.player@example.test'
const RAW_INPUT = 'private"raw-input'

let local: Awaited<ReturnType<typeof freshDatabase>>

beforeAll(async () => {
  local = await freshDatabase()
  await local.database.insert(user).values(account('first'))
})
afterAll(() => local.close())
afterEach(() => vi.restoreAllMocks())

function account(id: string) {
  const now = new Date()
  return { id, name: NAME, email: EMAIL, emailVerified: false, createdAt: now, updatedAt: now }
}

const shown = (value: unknown) => inspect(value, { depth: 8 })

/** What PostHog keeps of a captured error: each error's name, message, and stack, down its cause chain. */
function exceptionText(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return [`${error.name}: ${error.message}`, error.stack ?? '', error.cause === undefined ? '' : exceptionText(error.cause)].join('\n')
}

it('reports a failed write without the values it was sent with', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const captured = vi.spyOn(serverTelemetry().posthog, 'captureException')

  const thrown = await rpc(() => local.database.insert(user).values(account('second'))).catch((error: unknown) => error)

  for (const reported of [shown(thrown), shown(logged.mock.calls), exceptionText(captured.mock.calls[0]?.[0])]) {
    expect(reported).not.toContain('Private Player Name')
    expect(reported).not.toContain('privateFrame')
    expect(reported).not.toContain(EMAIL)
    // What still says what broke: the statement, the SQLSTATE, and the constraint.
    expect(reported).toContain('insert into "user"')
    expect(reported).toContain('23505')
    expect(reported).toContain('user_email_unique')
  }
})

it('logs a background failure without the value Postgres quotes back, also inside a wrapping error', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const failed = await local.database.$client.unsafe('select $1::uuid', [RAW_INPUT]).catch((error: unknown) => error)

  reportServerFailure({ event: 'test_job_failed', error: new AggregateError([failed], 'Upload and cleanup failed') })

  const reported = shown(logged.mock.calls)
  expect(reported).not.toContain('raw-input')
  expect(reported).toContain('22P02')
  expect(reported).toContain('select $1::uuid')
})

import { DrizzleQueryError } from 'drizzle-orm'
import { PostgresError } from 'postgres'

/**
 * `detail` (`Key (email)=(…)`), `where`, `hint` and the driver's `parameters` can hold a row, so they stay behind;
 * `query` is the statement's text with its values as placeholders.
 */
const POSTGRES_FIELDS = ['code', 'severity', 'constraint_name', 'table_name', 'column_name', 'schema_name', 'routine', 'query'] as const

/**
 * A failed query keeps its SQL, SQLSTATE and constraint but not the values it was sent with, which are a player's own
 * data; an error that wraps one comes back as a copy wrapping the cleaned one.
 */
export function withoutBoundValues(error: unknown, cleaned = new Map<unknown, unknown>()): unknown {
  if (!(error instanceof Error)) return error
  // One error can appear twice, as an `AggregateError`'s cause and one of its errors; a cycle stops at itself.
  if (cleaned.has(error)) return cleaned.get(error)
  cleaned.set(error, error)
  const result =
    error instanceof DrizzleQueryError
      ? withoutParams(error, cleaned)
      : error instanceof PostgresError
        ? withoutRow(error)
        : withCleanParts(error, cleaned)
  cleaned.set(error, result)
  return result
}

/**
 * For an error that skipped `withoutBoundValues`: PostHog does not carry a Postgres message's SQLSTATE, so every quoted
 * part is masked, a constraint's name included.
 */
export function withoutValuesInMessage(type: unknown, message: string) {
  const cut = message.replace(/\nparams: [\s\S]*$/, '')
  return type === 'PostgresError' ? withoutQuotedValue(cut) : cut
}

function withoutParams(error: DrizzleQueryError, cleaned: Map<unknown, unknown>) {
  const message = `Failed query: ${error.query}`
  return Object.assign(copyOf(error, message, withoutBoundValues(error.cause, cleaned)), { query: error.query })
}

function withoutRow(error: PostgresError) {
  const text = dataException(error.code) ? withoutQuotedValue(error.message) : error.message
  const constraint = error.constraint_name ? `, constraint ${error.constraint_name}` : ''
  // PostHog keeps an error's name, message and stack but not its fields, so the message carries what names the failure.
  const cleaned = copyOf(error, `${text} (SQLSTATE ${error.code}${constraint})`)
  for (const field of POSTGRES_FIELDS) if (error[field] !== undefined) Object.assign(cleaned, { [field]: error[field] })
  return cleaned
}

function withCleanParts(error: Error, cleaned: Map<unknown, unknown>) {
  const cause = withoutBoundValues(error.cause, cleaned)
  const members = error instanceof AggregateError ? (error.errors as unknown[]) : []
  const cleanedMembers = members.map((member) => withoutBoundValues(member, cleaned))
  if (cause === error.cause && cleanedMembers.every((member, index) => member === members[index])) return error
  const base = error instanceof AggregateError ? new AggregateError(cleanedMembers, error.message) : new Error(error.message)
  // The wrapper's own fields, such as a code, describe the wrapper and stay; its cause is the cleaned one.
  return copyOf(error, error.message, cause, Object.assign(base, error))
}

/** SQLSTATE class 22, data exceptions, whose messages quote the rejected value, as in `invalid input syntax for type uuid: "…"`. */
const dataException = (code: string | undefined) => code?.startsWith('22') ?? false

/**
 * Postgres does not escape a rejected value's quotes, and where it sits differs between messages, so everything from
 * the first quote to the last is masked.
 */
const withoutQuotedValue = (message: string) => message.replace(/"[\s\S]*"/, '"…"')

/**
 * The original message is cut off the stack first, since a bound value in it can hold lines shaped like frames; a stack
 * that does not repeat it keeps none.
 */
function copyOf(error: Error, message: string, cause?: unknown, cleaned: Error = new Error(message)) {
  cleaned.name = error.name
  if (cause !== undefined) cleaned.cause = cause
  const stack = error.stack ?? ''
  const end = stack.indexOf(error.message)
  const frames =
    end < 0
      ? []
      : stack
          .slice(end + error.message.length)
          .split('\n')
          .filter((line) => /^\s+at /.test(line))
  cleaned.stack = [`${error.name}: ${message}`, ...frames].join('\n')
  return cleaned
}

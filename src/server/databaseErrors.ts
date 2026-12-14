import { DrizzleQueryError } from 'drizzle-orm'
import { PostgresError } from 'postgres'

/**
 * The fields of a Postgres error that name what broke without the data it broke on. `detail` (`Key (email)=(…)`,
 * `Failing row contains (…)`), `where`, `hint` and the driver's `parameters` can hold a row, so they stay behind; `query`
 * is the statement's text with its values as placeholders.
 */
const POSTGRES_FIELDS = ['code', 'severity', 'constraint_name', 'table_name', 'column_name', 'schema_name', 'routine', 'query'] as const

/** Ends a cleaned Postgres message, which PostHog keeps when it drops the error's other fields. */
const DIAGNOSIS = ' (SQLSTATE '

/**
 * `error` as it may be logged, captured, or sent to the browser: a failed query keeps its SQL, SQLSTATE, and constraint,
 * but not the values it was sent with, which are a player's own data. An error that wraps one, as a cause or as one of
 * an `AggregateError`'s errors, comes back as a copy that wraps the cleaned one; any other error comes back as it is.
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
 * One message of an exception as PostHog received it, for an error that skipped `withoutBoundValues`: Drizzle's params
 * are cut, and a raw Postgres message, whose SQLSTATE PostHog does not carry, has every quoted run masked.
 */
export function withoutValuesInMessage(type: unknown, message: string) {
  const cut = message.replace(/\nparams: [\s\S]*$/, '')
  return type === 'PostgresError' && !cut.includes(DIAGNOSIS) ? withoutQuotedValues(cut) : cut
}

function withoutParams(error: DrizzleQueryError, cleaned: Map<unknown, unknown>) {
  const message = `Failed query: ${error.query}`
  return Object.assign(copyOf(error, message, withoutBoundValues(error.cause, cleaned)), { query: error.query })
}

function withoutRow(error: PostgresError) {
  const text = dataException(error.code) ? withoutQuotedValues(error.message) : error.message
  const constraint = error.constraint_name ? `, constraint ${error.constraint_name}` : ''
  const cleaned = copyOf(error, `${text}${DIAGNOSIS}${error.code}${constraint})`)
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

const withoutQuotedValues = (message: string) => message.replace(/"(?:[^"]|"")*"/g, '"…"')

/** A plain error named like `error` with `message`, whose stack keeps only the original's frames. */
function copyOf(error: Error, message: string, cause?: unknown, cleaned: Error = new Error(message)) {
  cleaned.name = error.name
  if (cause !== undefined) cleaned.cause = cause
  const frames = error.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? []
  cleaned.stack = [`${error.name}: ${message}`, ...frames].join('\n')
  return cleaned
}

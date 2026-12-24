import type { AppDatabase } from '../../db/database'
import * as definitions from './procedures'
import { productValue } from './procedures'
import { decodeArguments, isProcedure, SenderError, type Procedure, type Signals, type TransactionTiming } from './runtime'

/** A product call the caller got wrong, such as a refused action; `status` is the HTTP status it answers with. */
export class ProductRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = 'ProductRequestError'
  }
}

const snakeCase = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)

/** Every exported procedure, by the snake_case name callers and stored offline actions use. */
export const procedures: ReadonlyMap<string, Procedure> = new Map(
  Object.entries(definitions).flatMap(([name, value]) => (isProcedure(value) ? [[snakeCase(name), value] as const] : [])),
)

/**
 * Runs one procedure in its own transaction and hands what it changed to `publish` once it has committed, answering once
 * `publish` has. The result
 * is returned as JSON reads it, bigints as numbers and missing fields as null, which is what callers' schemas expect.
 */
export async function callProduct(
  database: AppDatabase,
  publish: (signals: Signals) => void | Promise<void>,
  name: string,
  args: unknown[],
  timing?: TransactionTiming,
) {
  const procedure = procedures.get(name)
  if (!procedure) throw new Error(`No product procedure ${name}`)
  try {
    const { value, signals } = await procedure.run(database, decodeArguments(procedure.spec, args) as never, timing)
    await publish(signals)
    return productValue(value)
  } catch (error) {
    if (error instanceof SenderError) throw new ProductRequestError(400, `Product ${name} refused: ${error.message}`)
    throw error
  }
}

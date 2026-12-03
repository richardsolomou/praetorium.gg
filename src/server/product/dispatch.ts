import type { AppDatabase } from '../../db/database'
import * as module from './module'
import { decodeArguments, isProcedure, SenderError, type Procedure, type Signals } from './runtime'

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

/** Every exported procedure and reducer, by the snake_case name callers use. */
export const procedures: ReadonlyMap<string, Procedure> = new Map(
  Object.entries(module).flatMap(([name, value]) => (isProcedure(value) ? [[snakeCase(name), value] as const] : [])),
)

/**
 * Runs one procedure in its own transaction and hands what it changed to `publish` once it has committed. A procedure's
 * result is returned as the JSON body the web reads; a reducer has none.
 */
export async function callProduct(database: AppDatabase, publish: (signals: Signals) => void, name: string, args: unknown[]) {
  const procedure = procedures.get(name)
  if (!procedure) throw new Error(`No product procedure ${name}`)
  try {
    const { value, signals } = await procedure.run(database, decodeArguments(procedure.spec, args) as never)
    publish(signals)
    return new Response(procedure.kind === 'procedure' ? JSON.stringify(value) : null, {
      headers: { 'content-type': 'application/json' },
    })
  } catch (error) {
    if (error instanceof SenderError) throw new ProductRequestError(400, `Product ${name} refused: ${error.message}`)
    throw error
  }
}

import { z } from 'zod'
import type { AppDatabase } from '../../db/database'
import { callProduct } from '../product/dispatch'
import type { Signals } from '../product/runtime'
import { withServerSpan } from '../serverTelemetry'
import { offlineContext, SYNC_PRODUCT_ACTIONS } from '../offlineContext'

export const feedCursor = z.object({ at: z.number().int(), id: z.string() })

export class ProductClient {
  private readonly database: AppDatabase
  private readonly publish: (signals: Signals) => void

  /** `publish` receives what each committed call changed, for live clients to refetch. */
  constructor(database: AppDatabase, publish: (signals: Signals) => void = () => {}) {
    this.database = database
    this.publish = publish
  }

  protected async read<S extends z.ZodType>(name: string, arguments_: unknown[], schema: S): Promise<z.output<S>> {
    return schema.parse(await this.call(name, arguments_))
  }

  protected async call(name: string, arguments_: unknown[]): Promise<unknown> {
    const context = offlineContext.getStore()
    if (context && SYNC_PRODUCT_ACTIONS.has(name)) {
      if (context.wrote) throw new Error('A saved action must commit in one transaction.')
      context.wrote = true
      const synced = await this.call('sync_product', [
        JSON.stringify({
          id: context.id,
          owner: context.owner,
          fingerprint: context.fingerprint,
          createdAt: context.createdAt,
          name,
          args: arguments_,
          reportApplied: true,
        }),
      ])
      const { result, applied } = z.object({ result: z.unknown(), applied: z.boolean() }).parse(synced)
      context.applied = applied
      return result
    }
    return withServerSpan(`product.${name}`, () => callProduct(this.database, this.publish, name, arguments_))
  }
}

/** A mixin's base must construct from any arguments; `ProductOperator` keeps the client's own constructor. */
export type ProductBase = new (...args: any[]) => ProductClient

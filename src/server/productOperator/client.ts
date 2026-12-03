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

  /** A procedure returns its result as a JSON string. */
  protected async read<S extends z.ZodType>(name: string, arguments_: unknown[], schema: S): Promise<z.output<S>> {
    return schema.parse(JSON.parse(await this.reply(name, arguments_, z.string())))
  }

  protected async reply<S extends z.ZodType>(reducer: string, arguments_: unknown[], schema: S): Promise<z.output<S>> {
    return schema.parse(await (await this.call(reducer, arguments_)).json())
  }

  protected async call(reducer: string, arguments_: unknown[]): Promise<Response> {
    const context = offlineContext.getStore()
    if (context && SYNC_PRODUCT_ACTIONS.has(reducer)) {
      if (context.wrote) throw new Error('A saved action must commit in one transaction.')
      context.wrote = true
      const response = await this.call('sync_product', [
        JSON.stringify({
          id: context.id,
          owner: context.owner,
          fingerprint: context.fingerprint,
          createdAt: context.createdAt,
          name: reducer,
          args: arguments_,
          reportApplied: true,
        }),
      ])
      const result = z.object({ result: z.string(), applied: z.boolean() }).parse(JSON.parse(z.string().parse(await response.json())))
      context.applied = result.applied
      return new Response(result.result, { headers: { 'content-type': 'application/json' } })
    }
    return withServerSpan(`product.${reducer}`, () => callProduct(this.database, this.publish, reducer, arguments_))
  }
}

/** A mixin's base must construct from any arguments; `ProductOperator` keeps the client's own constructor. */
export type ProductBase = new (...args: any[]) => ProductClient

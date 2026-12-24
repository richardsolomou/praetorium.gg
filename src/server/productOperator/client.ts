import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import type { AppDatabase } from '../../db/database'
import { callProduct } from '../product/dispatch'
import type { ProductScope, Signals, TransactionTiming } from '../product/runtime'
import type { SharedCache } from '../sharedCache'
import { withServerSpan } from '../serverTelemetry'
import { offlineContext, SYNC_PRODUCT_ACTIONS } from '../offlineContext'

export const feedCursor = z.object({ at: z.number().int(), id: z.string() })

/** How long a shared answer may outlive a change no signal names, such as a player's new display name on their lists. */
const SHARED_ANSWER_SECONDS = 60

/**
 * Reads every visitor shares, which public signals alone change, by procedure: the public scopes an answer depends on
 * for the given arguments, or nothing for arguments that read a player's own data.
 */
const SHARED_READS: Record<string, (args: unknown[]) => readonly SharedScope[] | null> = {
  battle_feed: ([query]) => (JSON.parse(String(query)).scope === 'public' ? ['battles'] : null),
  discover_rosters: ([query]) => (JSON.parse(String(query)).audience === 'public' ? ['rosters'] : null),
}
export const SHARED_SCOPES = ['battles', 'rosters'] as const
type SharedScope = (typeof SHARED_SCOPES)[number]

export class ProductClient {
  private readonly database: AppDatabase
  private readonly publish: (signals: Signals) => void | Promise<void>
  private readonly cache: SharedCache | null

  /** `publish` receives what each committed call changed, for live clients to refetch; `cache` shares public reads. */
  constructor(database: AppDatabase, publish: (signals: Signals) => void = () => {}, cache: SharedCache | null = null) {
    this.database = database
    this.cache = cache
    this.publish = cache
      ? async (signals) => {
          await cache.invalidate(signals.public)
          publish(signals)
        }
      : publish
  }

  /** Tells a player's live clients to read a scope again after a write the product store does not hold. */
  async signalPlayer(userId: string, scope: ProductScope) {
    await this.publish({
      users: new Map([[userId, new Set([scope])]]),
      public: new Set(),
      admin: false,
      battles: new Map(),
      seqs: new Map(),
    })
  }

  /** `shared: false` reads past the shared answer cache, for background work that must see every commit. */
  protected async read<S extends z.ZodType>(name: string, arguments_: unknown[], schema: S, shared = true): Promise<z.output<S>> {
    return schema.parse(await this.call(name, arguments_, shared))
  }

  protected async call(name: string, arguments_: unknown[], shared = true): Promise<unknown> {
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
    const run = () =>
      withServerSpan(`product.${name}`, async (describe) => {
        const timing: TransactionTiming = { attempts: 0, beginWaitMs: 0 }
        const loop = performance.eventLoopUtilization()
        try {
          return await callProduct(this.database, this.publish, name, arguments_, timing)
        } finally {
          // `busy_ms` is all the work this process did meanwhile, this call's own included: a long call that was mostly
          // busy waited for the thread, one with several attempts for other writes, and any other for the database.
          describe({
            attempts: timing.attempts,
            begin_wait_ms: Math.round(timing.beginWaitMs),
            busy_ms: Math.round(performance.eventLoopUtilization(loop).active),
          })
        }
      })
    const scopes = shared && this.cache && SHARED_READS[name]?.(arguments_)
    return scopes ? this.cache.read(`${name}:${JSON.stringify(arguments_)}`, scopes, SHARED_ANSWER_SECONDS, run) : run()
  }
}

/** A mixin's base must construct from any arguments; `ProductOperator` keeps the client's own constructor. */
export type ProductBase = new (...args: any[]) => ProductClient

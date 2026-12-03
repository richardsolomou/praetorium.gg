import { Redis } from 'ioredis'
import { reportServerFailure } from './serverTelemetry'

/**
 * Answers every server shares through Valkey until a scope they read is signalled or `ttlSeconds` pass.
 *
 * Each scope has a generation that a committed write bumps before its signal is published, and an answer is stored under
 * the generations read before it was computed, so a client refetching on that signal never reads an answer from before
 * the write. Valkey holds nothing else: when it fails, the answer is computed and the failure reported.
 */
export class SharedCache {
  private readonly flights = new Map<string, Promise<unknown>>()

  /** Settles once the first connection attempt has, so commands sent at startup are not refused for want of one. */
  private readonly connected: Promise<unknown>

  constructor(private readonly valkey: Redis) {
    this.connected = valkey.status === 'wait' ? valkey.connect().catch(() => {}) : Promise.resolve()
  }

  async read<T>(key: string, scopes: readonly string[], ttlSeconds: number, compute: () => Promise<T>): Promise<T> {
    let stored: string
    let held: string | null
    await this.connected
    try {
      const generations = await this.valkey.mget(scopes.map(scopeKey))
      stored = `answer:${key}:${generations.map((generation) => generation ?? 0).join(':')}`
      held = await this.valkey.get(stored)
    } catch (error) {
      reportServerFailure({ event: 'shared_cache_failed', error }, 'warn')
      return compute()
    }
    if (held !== null) return JSON.parse(held) as T
    const flying = this.flights.get(stored)
    if (flying) return flying as Promise<T>
    const answer = compute().finally(() => this.flights.delete(stored))
    this.flights.set(stored, answer)
    void answer.then(
      (value) =>
        this.valkey.set(stored, JSON.stringify(value), 'EX', ttlSeconds).catch((error: unknown) => {
          reportServerFailure({ event: 'shared_cache_failed', error }, 'warn')
        }),
      () => {},
    )
    return answer
  }

  /** Makes every answer that read one of `scopes` unreachable; called once a write has committed, before its signals go out. */
  async invalidate(scopes: Iterable<string>) {
    const keys = [...scopes].map(scopeKey)
    if (keys.length === 0) return
    await this.connected
    try {
      await keys.reduce((pipeline, key) => pipeline.incr(key), this.valkey.multi()).exec()
    } catch (error) {
      reportServerFailure({ event: 'shared_cache_failed', error }, 'warn')
    }
  }

  close() {
    this.valkey.disconnect()
  }
}

const scopeKey = (scope: string) => `scope:${scope}`

/**
 * A cache on the Valkey at `url`. While Valkey is unreachable a command fails at once rather than queueing, and the
 * client keeps reconnecting; each failed command is reported where it is sent.
 */
export function sharedCacheAt(url: string, keyPrefix = '') {
  const valkey = new Redis(url, {
    keyPrefix,
    lazyConnect: true,
    connectTimeout: 1_000,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 500,
  })
  valkey.on('error', () => {})
  return new SharedCache(valkey)
}

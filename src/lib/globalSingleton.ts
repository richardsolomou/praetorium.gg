const storeKey = Symbol.for('praetorium.singletons')
type SingletonGlobal = typeof globalThis & { [storeKey]?: Map<string, unknown> }

/**
 * Kept on `globalThis` under a registered symbol, so Vite's development reloads reuse it, and so do Nitro plugins,
 * which are bundled apart from the server code that serves requests.
 */
export function globalSingleton<T>(key: string, create: () => T): T {
  const scope = globalThis as SingletonGlobal
  const singletons = (scope[storeKey] ??= new Map())
  if (!singletons.has(key)) singletons.set(key, create())
  return singletons.get(key) as T
}

/**
 * Every singleton with a `shutdown` gets the same deadline, and all settle before any failure rejects; reaching them
 * through the shared store keeps a Nitro plugin from bundling the modules that create them.
 */
export async function shutDownGlobalSingletons(timeoutMs: number) {
  const values = [...((globalThis as SingletonGlobal)[storeKey]?.values() ?? [])]
  const closing = values.filter(
    (value): value is { shutdown: (timeoutMs: number) => Promise<unknown> } =>
      typeof (value as { shutdown?: unknown } | null)?.shutdown === 'function',
  )
  const results = await Promise.allSettled(closing.map((value) => value.shutdown(timeoutMs)))
  const failures = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
  if (failures.length > 0) throw new AggregateError(failures, 'singleton shutdown failed')
}

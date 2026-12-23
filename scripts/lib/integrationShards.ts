/** What a suite costs its worker beyond its tests: a new process and its imports. */
const startSeconds = 1

type Suite = { file: string; project: string; isolated: boolean }

/**
 * Suites that run together with the seconds they take, longest first. Suites that share their worker's module state stay
 * one unit, since every machine that runs one of them loads the snapshot again in each worker. A suite without a recorded
 * time weighs as much as the median.
 */
function unitsOf<T extends Suite>(suites: readonly T[], durations: Record<string, number>) {
  const known = suites.flatMap(({ file }) => durations[file] ?? []).toSorted((left, right) => left - right)
  const median = known[Math.floor(known.length / 2)] ?? 1
  const units = new Map<string, { key: string; seconds: number; suites: { suite: T; seconds: number }[] }>()
  for (const suite of suites) {
    const key = suite.isolated ? `${suite.project} ${suite.file}` : suite.project
    const unit = units.get(key) ?? { key, seconds: 0, suites: [] }
    const seconds = durations[suite.file] ?? median
    unit.suites.push({ suite, seconds })
    unit.seconds += seconds + (suite.isolated ? startSeconds : 0)
    units.set(key, unit)
  }
  for (const unit of units.values()) unit.suites.sort((left, right) => right.seconds - left.seconds)
  return [...units.values()].toSorted((left, right) => right.seconds - left.seconds || left.key.localeCompare(right.key))
}

/** The suites in the order that ends a machine soonest: the longest start first, so none is left running alone. */
export const longestFirst = <T extends Suite>(suites: readonly T[], durations: Record<string, number>) =>
  unitsOf(suites, durations).flatMap((unit) => unit.suites.map(({ suite }) => suite))

/** Splits the suites over `count` machines by recorded time: each unit, longest first, goes to the least loaded one. */
export function packShards<T extends Suite>(suites: readonly T[], durations: Record<string, number>, count: number) {
  const shards = Array.from({ length: count }, () => ({ seconds: 0, suites: [] as T[] }))
  for (const unit of unitsOf(suites, durations)) {
    const shard = shards.reduce((least, next) => (next.seconds < least.seconds ? next : least))
    shard.seconds += unit.seconds
    shard.suites.push(...unit.suites.map(({ suite }) => suite))
  }
  return shards.map((shard) => shard.suites)
}

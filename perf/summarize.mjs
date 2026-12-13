import { readFileSync } from 'node:fs'

const { samples, browser, name, listRows } = JSON.parse(readFileSync(process.argv[2] ?? 'perf/results/datasheet-return.json', 'utf8'))
const buckets = Map.groupBy(samples, ({ variant }) => variant)
const median = (values) => {
  const sorted = values.filter((value) => value !== null && value !== undefined).toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length === 0) return null
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
const shown = (value) => value === null ? null : Math.round(value * 10) / 10
const med = (rows, get) => shown(median(rows.map(get)))
const visible = (sample) => Math.max(sample.total, sample.coverRelease ?? 0)
const base = new Map((buckets.get('covered') ?? []).map((sample) => [sample.round, visible(sample)]))

console.log(`${name}, ${listRows} list rows, Chromium ${browser}`)
console.table([...buckets].map(([variant, rows]) => ({
  variant, n: rows.length, destinationStart: med(rows, (row) => row.destinationStart),
  paint: med(rows, (row) => row.total), coverOff: med(rows, (row) => row.coverRelease),
  visible: med(rows, visible), min: shown(Math.min(...rows.map(visible))), max: shown(Math.max(...rows.map(visible))),
  saved: med(rows, (row) => base.has(row.round) ? base.get(row.round) - visible(row) : null),
  listRowsAtCommit: med(rows, (row) => row.rowCount),
  rpcBeforePaint: med(rows, (row) => row.resources?.filter((entry) => entry.type === 'rpc' && entry.start < row.total).length),
  scriptsBeforePaint: med(rows, (row) => row.resources?.filter((entry) => entry.type === 'script' && entry.start < row.total).length),
})))

for (const [variant, rows] of buckets) {
  console.log(variant)
  console.table(rows[0].stages.map(({ role }, i) => ({
    role,
    beforeRouter: med(rows, (row) => row.stages[i].beforeRouter),
    router: med(rows, (row) => row.stages[i].router),
    loader: med(rows, (row) => {
      const match = row.loaders.find((loader) => loader.role === role && !loader.preload)
      return match && match.end - match.start
    }),
    commit: med(rows, (row) => row.stages[i].commit),
    hold: med(rows, (row) => row.stages[i].hold),
    total: med(rows, (row) => row.stages[i].total),
    holdStyle: med(rows, (row) => row.stages[i].holdWork?.style),
    holdLayout: med(rows, (row) => row.stages[i].holdWork?.layout),
    holdPaint: med(rows, (row) => row.stages[i].holdWork?.paint),
    paintEvents: med(rows, (row) => row.stages[i].paintEvents),
  })))
  const keys = new Map()
  for (const row of rows) {
    for (const event of row.queries) {
      if (event.action !== 'fetch') continue
      const summary = keys.get(event.key) ?? { beforePaint: 0, afterPaint: 0, missingData: 0 }
      if (event.at < row.total) summary.beforePaint++
      else summary.afterPaint++
      if (!event.hadData) summary.missingData++
      keys.set(event.key, summary)
    }
  }
  if (keys.size) console.table(Object.fromEntries(keys))
}

// Medians per step and variant from a tabSwitch.measure.ts results file.
// node --import tsx perf/summarize.ts [results.json|run.log ...]; several files are pooled. A run's console log gives
// paint and live times only ("round 1 main roots: Home return 370/371, ..."), for a run whose results file was lost.
import { readFileSync } from 'node:fs'

type Sample = Record<string, unknown> & { round: number; variant: string; scenario: string; label?: string; error?: string }
type Results = { samples: Sample[]; probes: Record<string, unknown>; variants: string[] }
const files = process.argv.length > 2 ? process.argv.slice(2) : ['perf/results/tab-switch.json']
const fromLog = (text: string): Results => {
  const samples: Sample[] = []
  for (const line of text.split('\n')) {
    const match = /^round (\d+) (\w+) (\w+): (.*)$/.exec(line)
    if (!match || match[4]!.startsWith('FAILED')) continue
    for (const step of match[4]!.split(', ')) {
      const times = /^(.*) (\d+)\/(\d+)$/.exec(step)
      if (times) samples.push({ round: Number(match[1]), variant: match[2]!, scenario: match[3]!, label: times[1]!, paint: Number(times[2]), live: Number(times[3]) })
    }
  }
  return { samples, probes: {}, variants: [...new Set(samples.map((sample) => sample.variant))] }
}
const runs = files.map((file) => (file.endsWith('.log') ? fromLog(readFileSync(file, 'utf8')) : (JSON.parse(readFileSync(file, 'utf8')) as Results)))
const samples = runs.flatMap((run, index) => run.samples.map((sample) => ({ ...sample, run: index })))
const probes = Object.assign({}, ...runs.map((run) => run.probes)) as Record<string, unknown>
const variants = [...new Set(runs.flatMap((run) => run.variants))]

const median = (values: number[]) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  if (!sorted.length) return NaN
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}
const round = (value: number) => (Number.isFinite(value) ? String(Math.round(value)) : '–')

const ok = samples.filter((sample) => !sample.error && sample.label)
const labels = [...new Set(ok.map((sample) => sample.label!))]
const of = (label: string, variant: string) => ok.filter((sample) => sample.label === label && sample.variant === variant)
const field = (rows: Sample[], key: string) => median(rows.map((row) => Number(row[key])))

console.log(`errors: ${samples.filter((sample) => sample.error).length}`)
for (const sample of samples.filter((sample) => sample.error)) console.log(`  ${sample.variant} ${sample.scenario} r${sample.round}: ${String(sample.error).slice(0, 160)}`)

for (const metric of ['paint', 'live', 'fromDown']) {
  console.log(`\n## ${metric} (median ms; n)`)
  console.log(`| step | ${variants.join(' | ')} | best ratio |`)
  console.log(`| --- | ${variants.map(() => '---').join(' | ')} | --- |`)
  for (const label of labels) {
    const values = variants.map((variant) => field(of(label, variant), metric))
    const base = values[0]!
    const best = Math.min(...values.slice(1).filter(Number.isFinite))
    const cells = variants.map((variant, index) => `${round(values[index]!)} (${of(label, variant).length})`)
    console.log(`| ${label} | ${cells.join(' | ')} | ${Number.isFinite(best) && best > 0 ? (base / best).toFixed(1) + '×' : '–'} |`)
  }
}

console.log('\n## how the destination was shown (counts)')
for (const label of labels) {
  const parts = variants.map((variant) => {
    const counts: Record<string, number> = {}
    for (const row of of(label, variant)) counts[String(row.shownHow)] = (counts[String(row.shownHow)] ?? 0) + 1
    return `${variant}: ${Object.entries(counts).map(([how, count]) => `${how}×${count}`).join(' ')}`
  })
  console.log(`${label} — ${parts.join(' · ')}`)
}

console.log('\n## breakdown (median ms): busyToPaint / beforeRouter / router / commitAt / longestAfterPaint')
for (const label of labels) {
  console.log(`${label}: ${variants.map((variant) => {
    const rows = of(label, variant)
    return `${variant} ${['busyToPaint', 'beforeRouter', 'router', 'commitAt', 'longestAfterPaint'].map((key) => round(field(rows, key))).join('/')}`
  }).join(' · ')}`)
}

console.log('\n## main thread between tap and first paint (first sample with a breakdown)')
for (const label of labels) {
  for (const variant of variants) {
    const row = of(label, variant).find((sample) => sample.beforePaint)
    if (row) console.log(`${label} · ${variant}: ${row.beforePaint}`)
  }
}

console.log('\n## capture cost (median ms / nodes) and frozen copy size')
for (const variant of variants) {
  const rows = ok.filter((row) => row.variant === variant && row.capture != null)
  if (!rows.length) continue
  console.log(`${variant}: capture ${round(field(rows, 'capture'))} ms, frozen nodes ${round(field(ok.filter((row) => row.variant === variant), 'frozenNodes'))}`)
}

console.log('\n## memory after the roots scenario (median)')
for (const variant of variants) {
  const rows = samples.filter((row) => row.variant === variant && row.memory) as (Sample & { memory: Record<string, number> })[]
  const get = (key: string) => median(rows.map((row) => row.memory[key]!))
  console.log(`${variant}: heap ${get('heapMiB').toFixed(1)} MiB, DOM nodes ${round(get('nodes'))}, elements ${round(get('elements'))}, listeners ${round(get('listeners'))} (n=${rows.length})`)
}

console.log('\n## extras')
for (const variant of variants) {
  const rows = samples.filter((row) => row.variant === variant)
  const linkArea = median(rows.filter((row) => row.linkArea != null).map((row) => Number(row.linkArea)))
  const backTo = rows.filter((row) => row.backTo).map((row) => `${row.scenario}:${String(row.backTo).split('/').length - 1}seg/${row.backRows}rows`)
  const region = rows.filter((row) => row.regionBefore != null).map((row) => `${row.regionBefore}→${row.regionAfter}`)
  console.log(`${variant}: linkArea ${Number.isFinite(linkArea) ? (linkArea * 100).toFixed(0) + '%' : '–'}; back ${[...new Set(backTo)].join(' ')}; roster region ${[...new Set(region)].join(' ')}`)
}

console.log('\n## probes')
for (const [variant, probe] of Object.entries(probes)) console.log(`${variant}: ${JSON.stringify(probe)}`)

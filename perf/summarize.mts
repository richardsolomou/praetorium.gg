import { readFile } from 'node:fs/promises'
import type { traceTap } from './trace'

const file = process.argv[2] ?? 'perf/results/tab-render.json'
const { samples, variants } = JSON.parse(await readFile(file, 'utf8')) as {
  variants: string[]
  samples: (ReturnType<typeof traceTap> & {
    screen: string; variant: string; visit: string; firstElements: number; finalElements: number
  })[]
}
const screens = [...new Set(samples.map((s) => s.screen))]
const median = (data: number[]) => {
  const values = data.toSorted((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return values.length % 2 ? values[middle]! : (values[middle - 1]! + values[middle]!) / 2
}
const visits = ['first', 'warm']
const select = (screen: string, variant: string, visit: string) =>
  samples.filter((s) => s.screen === screen && s.variant === variant && s.visit === visit)

console.log('| Screen | ' + variants.join(' | ') + ' |')
console.log('| --- |' + ' ---: |'.repeat(variants.length))
for (const screen of screens) {
  const data = variants.map((variant) => visits.map((visit) => {
    const rows = select(screen, variant, visit)
    return rows.length ? Math.round(median(rows.map((s) => s.total))) : '—'
  }).join(' / '))
  console.log('| ' + [screen, ...data].join(' | ') + ' |')
}

for (const screen of screens) {
  console.log(`\n### ${screen}\n`)
  console.log('| Variant | Total | Before router | Router | Commit interval | After commit | Style | Layout | Paint work | Geometry | First → settled elements |')
  console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const variant of variants) {
    const values = visits.map((visit) => {
      const rows = select(screen, variant, visit)
      const m = (read: (row: typeof rows[number]) => number) => rows.length ? Math.round(median(rows.map(read))) : '—'
      return [
        m((s) => s.total), m((s) => s.beforeRouter), m((s) => s.router), m((s) => s.commit), m((s) => s.afterCommit),
        m((s) => s.beforeCommitWork.style + s.afterCommitWork.style), m((s) => s.beforeCommitWork.layout + s.afterCommitWork.layout),
        m((s) => s.beforeCommitWork.paint + s.afterCommitWork.paint), m((s) => s.geometry),
        `${m((s) => s.firstElements)} → ${m((s) => s.finalElements)}`,
      ]
    })
    console.log('| ' + [variant, ...values[0]!.map((first, index) => `${first} / ${values[1]![index]}`)].join(' | ') + ' |')
  }
}

import type { CDPSession } from '@playwright/test'

type TraceEvent = { name: string; cat?: string; ph: string; ts: number; dur?: number; pid: number; tid: number }
type Interval = [number, number]

export async function startTrace(cdp: CDPSession) {
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline.frame',
    transferMode: 'ReturnAsStream',
  })
  return async () => {
    const done = new Promise<{ stream?: string }>((resolve) => cdp.once('Tracing.tracingComplete', resolve))
    await cdp.send('Tracing.end')
    const { stream } = await done
    if (!stream) throw new Error('No CDP trace stream')
    const data: Buffer[] = []
    try {
      while (true) {
        const chunk = await cdp.send('IO.read', { handle: stream })
        data.push(Buffer.from(chunk.data, chunk.base64Encoded ? 'base64' : 'utf8'))
        if (chunk.eof) break
      }
    } finally {
      await cdp.send('IO.close', { handle: stream })
    }
    return (JSON.parse(Buffer.concat(data).toString()) as { traceEvents: TraceEvent[] }).traceEvents
  }
}

function occupied(events: TraceEvent[], names: Set<string>, from: number, to: number) {
  const intervals = events
    .filter((e) => e.ph === 'X' && names.has(e.name) && e.dur && e.ts < to && e.ts + e.dur > from)
    .map((e): Interval => [Math.max(e.ts, from), Math.min(e.ts + e.dur!, to)])
    .sort(([a], [b]) => a - b)
  let end = from
  let duration = 0
  for (const [left, right] of intervals) {
    duration += Math.max(0, right - Math.max(end, left))
    end = Math.max(end, right)
  }
  return duration / 1_000
}

const STYLE = new Set(['UpdateLayoutTree', 'RecalculateStyles'])
const LAYOUT = new Set(['Layout'])
const PAINT = new Set(['PrePaint', 'Paint', 'Layerize', 'UpdateLayerTree'])

export function traceReturn(trace: TraceEvent[], routes: string[]) {
  const label = 'datasheet-research:'
  const marks = Object.fromEntries(
    trace.filter((e) => e.name.startsWith(label) && e.cat?.includes('blink.user_timing')).map((e) => [e.name.slice(label.length), e]),
  )
  const click = marks.click
  const destination = marks.destination
  const commit = marks['sheet:commit']
  const firstPaint = marks['first-paint']
  const complete = marks.complete
  if (!click || !destination || !commit || !firstPaint || !complete) {
    throw new Error(`Incomplete trace marks: ${Object.keys(marks).join(', ')}`)
  }
  const main = trace.filter((e) => e.pid === click.pid && e.tid === click.tid)
  const render = (from: number, to: number) => ({
    style: occupied(main, STYLE, from, to),
    layout: occupied(main, LAYOUT, from, to),
    paint: occupied(main, PAINT, from, to),
  })
  const interval = (from?: TraceEvent, to?: TraceEvent) => from && to ? (to.ts - from.ts) / 1_000 : null
  const roles = ['index', 'faction', 'list', 'sheet']
  const stages = roles.map((role, at) => {
    const push = role === 'sheet' ? destination : marks[`push:${routes[at]}`]
    const next = at >= 2 ? destination : marks[`push:${routes[at + 1]}`]
    const navigate = marks[`${role}:navigate`]
    const beforeLoad = marks[`${role}:before-load`]
    const load = marks[`${role}:load`]
    const committed = marks[`${role}:commit`]
    const finish = role === 'sheet' ? firstPaint : next
    return {
      role, beforeRouter: interval(push, navigate), beforeLoad: interval(navigate, beforeLoad),
      router: interval(navigate, load), commit: interval(load, committed),
      hold: interval(committed, finish), total: interval(push, finish),
      commitWork: push && committed ? render(push.ts, committed.ts) : null,
      holdWork: committed && finish ? render(committed.ts, finish.ts) : null,
      paintEvents: committed && finish ? main.filter((e) => e.name === 'Paint' && e.ts >= committed.ts && e.ts < finish.ts).length : 0,
    }
  })
  return {
    total: interval(click, firstPaint)!,
    coverRelease: interval(click, marks['cover-off']),
    coverStart: interval(click, marks['cover-on']),
    firstPush: interval(click, marks[`push:${routes[0]}`]),
    destinationStart: interval(click, destination),
    stages,
    nextWork: render(firstPaint.ts, complete.ts),
    paintEvents: stages.at(-1)!.paintEvents,
  }
}

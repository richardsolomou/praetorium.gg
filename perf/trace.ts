import type { CDPSession } from '@playwright/test'

type TraceEvent = { name: string; cat?: string; ph: string; ts: number; dur?: number; pid: number; tid: number }
type Interval = [number, number]

export async function startTrace(cdp: CDPSession) {
  await cdp.send('Tracing.start', {
    categories: 'toplevel,devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame',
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

export function traceTap(trace: TraceEvent[], id: string) {
  const label = `tab-research:${id}:`
  const marks = Object.fromEntries(
    trace.filter((e) => e.name.startsWith(label) && e.cat?.includes('blink.user_timing')).map((e) => [e.name.slice(label.length), e]),
  )
  const { click, navigate, load, commit, frame, end, complete } = marks
  if (!click || !navigate || !load || !commit || !frame || !end || !complete) {
    throw new Error(`Incomplete trace marks for ${id}: ${Object.keys(marks).join(', ')}`)
  }
  const main = trace.filter((e) => e.pid === click.pid && e.tid === click.tid)
  const render = (from: number, to: number) => ({
    style: occupied(main, STYLE, from, to),
    layout: occupied(main, LAYOUT, from, to),
    paint: occupied(main, PAINT, from, to),
  })
  const geometryStart = main.filter((e) => e.name === 'tab-research:geometry:start' && e.ts >= click.ts && e.ts < end.ts)
  const geometryEnd = main.filter((e) => e.name === 'tab-research:geometry:end' && e.ts >= click.ts && e.ts < end.ts)
  return {
    total: (end.ts - click.ts) / 1_000,
    beforeRouter: (navigate.ts - click.ts) / 1_000,
    router: (load.ts - navigate.ts) / 1_000,
    commit: (commit.ts - load.ts) / 1_000,
    afterCommit: (end.ts - commit.ts) / 1_000,
    beforeCommitWork: render(click.ts, commit.ts),
    afterCommitWork: render(commit.ts, end.ts),
    next250Work: render(end.ts, complete.ts),
    geometry: geometryStart.reduce((sum, start, index) => sum + Math.max(0, (geometryEnd[index]?.ts ?? start.ts) - start.ts), 0) / 1_000,
    paintEvents: main.filter((e) => e.name === 'Paint' && e.ts >= commit.ts && e.ts < end.ts).length,
  }
}

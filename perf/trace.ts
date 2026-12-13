import type { CDPSession } from '@playwright/test'

type TraceEvent = { name: string; cat?: string; ph: string; ts: number; dur?: number; pid: number; tid: number }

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

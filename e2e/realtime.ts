import type { Page } from '@playwright/test'

type Publication = { channel: string; data: Record<string, unknown> }
type Frame = { connect?: unknown; push?: { channel: string; pub?: { data: Record<string, unknown> } } }

/**
 * Records what reaches a page over its realtime socket, so a test can tell a live update from a poll. Attach it before the
 * page opens anything: `connected` settles once the server accepts the connection, and `heard` lists the publications
 * received on matching channels.
 */
export function listen(page: Page) {
  const received: Publication[] = []
  let accepted!: () => void
  const connected = new Promise<void>((resolve) => (accepted = resolve))
  page.on('websocket', (socket) => {
    if (!socket.url().endsWith('/connection/websocket')) return
    socket.on('framereceived', ({ payload }) => {
      // Centrifugo's JSON protocol sends several replies in one frame, a line each.
      for (const line of String(payload).split('\n').filter(Boolean)) {
        const frame = JSON.parse(line) as Frame
        if (frame.connect) accepted()
        if (frame.push?.pub) received.push({ channel: frame.push.channel, data: frame.push.pub.data })
      }
    })
  })
  return {
    connected,
    heard: (channel: RegExp) => received.filter((publication) => channel.test(publication.channel)),
  }
}

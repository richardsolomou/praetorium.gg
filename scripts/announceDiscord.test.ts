import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { announceDiscord, discordAnnouncement } from './announceDiscord'

const revision = 'a'.repeat(40)
const version = '1.2.3'
const channelId = '123456789012345678'
const webhook = 'https://discord.com/api/webhooks/123456789012345679/test-token'
const story = (slug: string) =>
  ({
    slug,
    title: `About ${slug}`,
    summary: 'What it does.',
    alt: 'What it looks like',
    doc: { slug: 'start-a-list', section: slug },
  }) as const
const stories = [story('newest'), story('middle'), story('oldest')]

function services({ liveRevision = revision, liveVersion = version, healthStatus = 200, discordStatus = 200, failReceipt = false } = {}) {
  const live = { version: liveVersion }
  const receipts = new Map<string, string>()
  const messages: { payload: unknown; image: string }[] = []
  const request = async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    if (url.pathname === '/api/health')
      return new Response(null, { status: healthStatus, headers: { 'x-praetorium-revision': liveRevision } })
    if (url.pathname === '/api/release') return Response.json(live)
    if (url.host === 'store.test') {
      if (init?.method === 'PUT') {
        const claimed = receipts.has(url.pathname)
        if (new Headers(init.headers).get('if-none-match') === '*' && claimed) return new Response(null, { status: 412 })
        if (failReceipt && claimed) return new Response(null, { status: 503 })
        if (typeof init.body !== 'string') throw new Error('Expected a JSON receipt')
        receipts.set(url.pathname, init.body)
        return new Response(null)
      }
      const receipt = receipts.get(url.pathname)
      return receipt ? new Response(receipt) : new Response(null, { status: 404 })
    }
    if (url.host === 'discord.com' && init?.method === 'POST') {
      if (!(init.body instanceof FormData)) throw new Error('Expected a message with its screenshot')
      const [payload, file] = [init.body.get('payload_json'), init.body.get('files[0]')]
      if (typeof payload !== 'string' || !(file instanceof File)) throw new Error('Expected a JSON payload and a file')
      messages.push({ payload: JSON.parse(payload), image: `${file.name}: ${await file.text()}` })
      return discordStatus === 200
        ? Response.json({ id: '123456789012345680', channel_id: channelId })
        : new Response(null, { status: discordStatus })
    }
    if (url.host === 'discord.com') return Response.json({ channel_id: channelId })
    throw new Error(`Unexpected request to ${url.host}${url.pathname}`)
  }
  return {
    live,
    messages,
    options: {
      revision,
      version,
      channelId,
      webhook,
      stories,
      screenshot: async (slug: string) => new TextEncoder().encode(`picture of ${slug}`),
      request,
      store: { base: 'https://store.test/', client: { fetch: request } },
    },
  }
}

const sent = (slug: string) => ({ payload: discordAnnouncement(story(slug)), image: `${slug}.png: picture of ${slug}` })

it('links the docs that explain the story and describes its screenshot', () => {
  expect(discordAnnouncement(story('newest'))).toEqual({
    content:
      '## About newest\nWhat it does.\n\n[How it works](https://praetorium.gg/docs/start-a-list?utm_source=discord&utm_medium=community&utm_campaign=story-newest#newest)\n\n\u200b',
    allowed_mentions: { parse: [] },
    flags: 4,
    attachments: [{ id: 0, filename: 'newest.png', description: 'What it looks like' }],
  })
})

it('posts one story a release, oldest first, even when a release runs again', async () => {
  const { live, options, messages } = services()
  const counts: number[] = []
  for (const release of ['1.2.3', '1.2.3', '1.2.4', '1.2.5', '1.2.6']) {
    live.version = release
    await announceDiscord({ ...options, version: release })
    counts.push(messages.length)
  }
  expect({ counts, messages }).toEqual({ counts: [1, 1, 2, 3, 3], messages: [sent('oldest'), sent('middle'), sent('newest')] })
})

it('does not go back to a story older than one Discord already has', async () => {
  const { live, options, messages } = services()
  await announceDiscord({ ...options, stories: stories.slice(0, 1) })
  live.version = '1.2.4'
  await announceDiscord({ ...options, version: '1.2.4' })
  expect(messages).toEqual([sent('newest')])
})

it.each([{ liveRevision: 'b'.repeat(40) }, { liveVersion: '1.2.2' }, { healthStatus: 503 }])(
  'does not post before the expected release is healthy: %j',
  async (overrides) => {
    const { options, messages } = services(overrides)
    const failure = await announceDiscord(options).catch((error: Error) => error.message)
    expect({ failure, messages }).toEqual({ failure: 'Production is not serving the expected healthy release', messages: [] })
  },
)

it('does not post to another channel', async () => {
  const { options, messages } = services()
  const failure = await announceDiscord({ ...options, channelId: '123456789012345681' }).catch((error: Error) => error.message)
  expect({ failure, messages }).toEqual({ failure: 'The Discord webhook belongs to another channel', messages: [] })
})

it('does not resend after an ambiguous Discord failure', async () => {
  const { options, messages } = services({ discordStatus: 502 })
  const first = await announceDiscord(options).catch((error: Error) => error.message)
  const failure = await announceDiscord(options).catch((error: Error) => error.message)
  expect({ first, failure, count: messages.length }).toEqual({
    first: 'Discord delivery failed with HTTP 502; inspect the channel before clearing the receipt',
    failure: 'Discord delivery is pending; inspect the channel before clearing the receipt',
    count: 1,
  })
})

it('does not resend when saving a delivered message fails', async () => {
  const { options, messages } = services({ failReceipt: true })
  const first = await announceDiscord(options).catch((error: Error) => error.message)
  const failure = await announceDiscord(options).catch((error: Error) => error.message)
  expect({ first, failure, count: messages.length }).toEqual({
    first: 'Saving the Discord receipt failed with HTTP 503; the announcement was delivered',
    failure: 'Discord delivery is pending; inspect the channel before clearing the receipt',
    count: 1,
  })
})

it('allows only one concurrent sender to claim a story', async () => {
  const { options, messages } = services()
  await Promise.allSettled([announceDiscord(options), announceDiscord(options)])
  expect(messages).toHaveLength(1)
})

it('runs announcements only for an app release after production deployment succeeds', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'))
  const job = workflow.jobs['announce-discord']
  expect({ needs: job.needs, condition: job.if }).toEqual({
    needs: ['release', 'dokploy-production'],
    condition: "needs.release.outputs.created == 'true' && startsWith(needs.release.outputs.tag, 'v')",
  })
})

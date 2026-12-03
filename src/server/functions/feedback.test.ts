import { beforeEach, describe, expect, it, vi } from 'vitest'
import { importReportSchema, type ImportReportInput } from '../../contracts/feedback'
import { sendImportReport, supportIdentity } from './feedback'

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  captureException: vi.fn(),
  admins: vi.fn(),
  email: true,
  originAllowed: true,
  address: '203.0.113.1',
  userId: null as string | null,
  sender: null as { id: string; name: string; email: string } | null,
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('@tanstack/react-start/server', () => ({
  getRequest: () => new Request('https://praetorium.gg/_serverFn', { headers: { 'X-Forwarded-For': mocks.address } }),
}))
vi.mock('../rpc', () => ({
  rpc: (work: () => unknown) => work(),
  mutationRpc: async (work: () => unknown) => {
    if (!mocks.originAllowed) throw new Response('invalid origin', { status: 403 })
    return work()
  },
}))
vi.mock('../app', () => ({
  app: () => ({
    email: mocks.email ? { send: mocks.send } : undefined,
    repository: { admins: mocks.admins },
    telemetry: { posthog: { captureException: mocks.captureException } },
  }),
}))
vi.mock('../playerSession', () => ({
  currentUser: async () => mocks.sender,
  forSignedIn: async (signedOut: unknown, work: (userId: string) => unknown) => (mocks.userId ? work(mocks.userId) : signedOut),
}))
vi.mock('../feedbackScreenshots', () => ({ storeFeedbackScreenshot: vi.fn() }))

const send = sendImportReport as unknown as (input: { data: ImportReportInput }) => Promise<null>
const input: ImportReportInput = {
  message: 'Automatic report: roster import needed review from pasted text.\nInput:\n++ Orks ++',
  pageUrl: 'https://praetorium.gg/rosters',
  sessionId: 'session-1',
  reason: 'review_required',
  entries: ['Gretchin', 'Boyz: Big shoota'],
  distinctId: 'browser-1',
}
const captured = () =>
  mocks.captureException.mock.calls.map(([error, { distinctId, properties }]) => ({
    message: (error as Error).message,
    distinctId,
    fingerprint: properties.$exception_fingerprint,
    report: properties.import_report,
    session: properties.$session_id,
  }))
let address = 0

beforeEach(() => {
  vi.clearAllMocks()
  mocks.email = true
  mocks.originAllowed = true
  mocks.userId = null
  mocks.sender = null
  delete process.env.POSTHOG_SUPPORT_IDENTITY_SECRET
  // Each test gets its own address, so the per-address limit starts empty.
  mocks.address = `203.0.113.${++address}`
  mocks.admins.mockResolvedValue([
    { id: 'admin-1', email: 'one@example.com' },
    { id: 'admin-2', email: 'two@example.com' },
  ])
  mocks.send.mockResolvedValue(undefined)
})

describe('sendImportReport', () => {
  it('keeps the report in error tracking as the guest who sent it, and emails every administrator', async () => {
    await send({ data: input })
    expect(captured()).toEqual([
      {
        message: 'Automatic report: roster import needed review from pasted text.',
        distinctId: 'browser-1',
        fingerprint: expect.any(String),
        report: input.message,
        session: 'session-1',
      },
    ])
    expect(mocks.send.mock.calls.map(([message]) => [message.to, message.distinctId])).toEqual([
      ['one@example.com', 'admin-1'],
      ['two@example.com', 'admin-2'],
    ])
  })

  it('ties a signed-in report to the account, not the id the browser claims', async () => {
    mocks.sender = { id: 'user-1', name: 'Ada', email: 'ada@example.com' }
    await send({ data: input })
    expect(captured()[0]!.distinctId).toBe('user-1')
  })

  it('groups reports of the same gap into one issue, in any order', async () => {
    await send({ data: input })
    await send({ data: { ...input, entries: ['Boyz: Big shoota', 'Gretchin'], message: 'Automatic report: other input' } })
    await send({ data: { ...input, entries: ['Gretchin'] } })
    await send({ data: { ...input, reason: 'catalogue_unmatched' } })
    const [first, same, fewer, otherReason] = captured().map(({ fingerprint }) => fingerprint)
    expect(same).toBe(first)
    expect(new Set([first, fewer, otherReason]).size).toBe(3)
  })

  it('keeps every report past the email limit but emails only the first five a minute', async () => {
    for (let attempt = 0; attempt < 6; attempt++) await send({ data: input })
    expect([mocks.captureException.mock.calls.length, mocks.send.mock.calls.length]).toEqual([6, 10])
  })

  it('refuses a thirty-first report from one address within a minute', async () => {
    for (let attempt = 0; attempt < 30; attempt++) await send({ data: input })
    await expect(send({ data: input })).rejects.toHaveProperty('status', 429)
    expect(mocks.captureException).toHaveBeenCalledTimes(30)
  })

  it('keeps nothing for a request from another origin', async () => {
    mocks.originAllowed = false
    await send({ data: input }).catch(() => null)
    expect([mocks.captureException.mock.calls.length, mocks.send.mock.calls.length]).toEqual([0, 0])
  })

  it('still keeps the report where this instance sends no email', async () => {
    mocks.email = false
    expect([await send({ data: input }), mocks.captureException.mock.calls.length, mocks.admins.mock.calls.length]).toEqual([null, 1, 0])
  })

  it('reports a failed delivery to the caller, which the server logs', async () => {
    mocks.send.mockRejectedValue(new Error('PostHog email answered 503 delivery_unavailable'))
    await expect(send({ data: input })).rejects.toThrow('delivery_unavailable')
  })
})

describe('importReportSchema', () => {
  it('refuses an empty message', () => {
    expect(importReportSchema.safeParse({ ...input, message: '   ' }).success).toBe(false)
  })

  it('refuses a page that is not a web address', () => {
    expect(importReportSchema.safeParse({ ...input, pageUrl: 'javascript:alert(1)' }).success).toBe(false)
  })
})

describe('supportIdentity', () => {
  const identity = supportIdentity as unknown as () => Promise<{ distinctId: string; hash: string } | null>

  it('signs the signed-in account id with the support secret', async () => {
    process.env.POSTHOG_SUPPORT_IDENTITY_SECRET = 'secret'
    mocks.userId = 'user-1'
    // HMAC-SHA256 of "user-1" keyed with "secret", computed independently with openssl.
    expect(await identity()).toEqual({ distinctId: 'user-1', hash: '1d16fd7e96e8a9681f283b8a251822ffdc71e2a5bda0c5267a044874fa21b82b' })
  })

  it('proves nothing for a guest', async () => {
    process.env.POSTHOG_SUPPORT_IDENTITY_SECRET = 'secret'
    expect(await identity()).toBeNull()
  })

  it('proves nothing where this instance has no support secret', async () => {
    mocks.userId = 'user-1'
    expect(await identity()).toBeNull()
  })
})

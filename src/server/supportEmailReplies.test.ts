import { describe, expect, it, vi } from 'vitest'
import type { SupportTicket } from '../adapters/posthogSupport'
import { supportEmailReplyResponse, supportReplyAddress, withoutQuotedHistory, type SupportEmailReplyDeps } from './supportEmailReplies'

const SECRET = 'address-secret'
const address = supportReplyAddress(SECRET, 'praetorium.gg', 't-1')!

// Cloudflare's order: DKIM, then DMARC, then SPF, whose comment echoes the envelope sender.
const PASSES =
  'mx.cloudflare.net; dkim=pass header.d=example.com header.s=s1 header.b=AbCd1234; dmarc=pass header.from=example.com policy.dmarc=reject; spf=pass (mx.cloudflare.net: domain of tronic@example.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=tronic@example.com'

type Mail = {
  from?: string
  to?: string
  text?: string
  /** What Cloudflare's Email Routing prepends, or null for nothing. */
  authentication?: string | null
  headers?: Record<string, string>
  workerSecret?: string
}

function post({
  from = 'Tronic <Tronic@Example.com>',
  to = address,
  text = 'Still broken on my phone.\r\n\r\nOn Tue, 24 Nov 2026 at 05:01, Praetorium <support@praetorium.gg> wrote:\r\n> Fixed, thanks!',
  authentication = PASSES,
  headers = {},
  workerSecret = 'worker-secret',
}: Mail = {}) {
  const raw = [
    ...(authentication === null ? [] : [`Authentication-Results: ${authentication}`]),
    `From: ${from}`,
    `To: ${to}`,
    'Subject: Re: Picker will not scroll',
    'Message-ID: <answer-1@example.com>',
    ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
    'Content-Type: text/plain; charset=utf-8',
    '',
    text,
  ].join('\r\n')
  return new Request('https://praetorium.gg/api/support-email-replies', {
    method: 'POST',
    headers: {
      'content-type': 'message/rfc822',
      'x-praetorium-email-secret': workerSecret,
      'x-praetorium-email-to': to,
    },
    body: raw,
  })
}

const deps = (overrides: Partial<SupportEmailReplyDeps> = {}): SupportEmailReplyDeps => ({
  addressSecret: SECRET,
  workerSecret: 'worker-secret',
  domain: 'praetorium.gg',
  readTicket: async (id) => {
    const tickets: Record<string, SupportTicket> = {
      't-1': { distinct_id: 'user-1', channel_source: 'widget', identity_verified: true },
      't-2': { distinct_id: 'guest-browser', channel_source: 'widget', identity_verified: false },
      // A browser can open a conversation that claims an account's distinct id without its identity hash.
      't-4': { distinct_id: 'user-1', channel_source: 'widget', identity_verified: false },
    }
    return tickets[id] ? { ticket: tickets[id] } : null
  },
  account: async (id) => (id === 'user-1' ? { email: 'tronic@example.com' } : null),
  post: vi.fn(async () => undefined),
  ...overrides,
})

describe('supportEmailReplyResponse', () => {
  it('adds a signed-in player’s emailed answer to their conversation as them, without the quoted thread', async () => {
    const post_ = vi.fn(async () => undefined)
    const response = await supportEmailReplyResponse(post(), deps({ post: post_ }))
    expect(response.status).toBe(204)
    expect(post_).toHaveBeenCalledExactlyOnceWith('user-1', 't-1', 'Still broken on my phone.')
  })

  const otherTicket = address.replace('reply+t-1.', 'reply+t-3.')
  const guestAddress = supportReplyAddress(SECRET, 'praetorium.gg', 't-2')!
  const claimedAddress = supportReplyAddress(SECRET, 'praetorium.gg', 't-4')!
  it.each<[string, Mail]>([
    ['an address this server did not sign', { to: supportReplyAddress('another-secret', 'praetorium.gg', 't-1') }],
    ['an address whose conversation was changed', { to: otherTicket }],
    ['an address on another domain', { to: address.replace('@praetorium.gg', '@example.org') }],
    ['a sender that is not the account’s address', { from: 'Mallory <mallory@example.com>' }],
    ['a sender whose domain did not pass DMARC', { authentication: 'mx.cloudflare.net; spf=pass; dkim=pass; dmarc=fail' }],
    ['a message Cloudflare left no result on', { authentication: null }],
    [
      'a DMARC pass the sender wrote below Cloudflare’s result',
      { authentication: 'mx.cloudflare.net; dmarc=fail', headers: { 'Authentication-Results': 'mx.cloudflare.net; dmarc=pass' } },
    ],
    ['a result another server added', { authentication: 'mail.example.com; dmarc=pass header.from=example.com' }],
    ['a DMARC pass for another domain', { authentication: 'mx.cloudflare.net; dmarc=pass header.from=evil.example' }],
    [
      'a DMARC pass smuggled in the envelope sender Cloudflare echoes',
      {
        authentication:
          'mx.cloudflare.net; spf=pass (mx.cloudflare.net: domain of "x;dmarc=pass header.from=example.com"@evil.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="x;dmarc=pass header.from=example.com"@evil.example; dmarc=fail header.from=example.com',
      },
    ],
    [
      'a DMARC pass that closes a comment Cloudflare opened',
      {
        authentication:
          'mx.cloudflare.net; dkim=neutral header.d=evil.example header.b=(AAAA; dmarc=fail header.from=example.com; spf=pass (mx.cloudflare.net: domain of "));dmarc=pass header.from=example.com;("@evil.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="));dmarc=pass header.from=example.com;("@evil.example',
      },
    ],
    [
      'a DMARC pass written around a comment',
      {
        authentication:
          'mx.cloudflare.net; dkim=neutral header.d=evil.example header.b=(AAAA; dmarc=none header.from=example.com; spf=pass (mx.cloudflare.net: domain of "));dm()arc=pass header.from=example.com;("@evil.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="));dm()arc=pass header.from=example.com;("@evil.example',
      },
    ],
    ['a From line with a second address', { from: 'Tronic <tronic@example.com>, Mallory <mallory@evil.example>' }],
    ['a conversation a guest started', { to: guestAddress }],
    ['a conversation that only claims the account', { to: claimedAddress }],
    ['an out-of-office answer', { headers: { 'Auto-Submitted': 'auto-replied' } }],
    ['an answer with nothing above the quoted thread', { text: 'On Tue, 24 Nov 2026, Praetorium wrote:\r\n> Fixed, thanks!' }],
    ['an answer longer than the reply box takes', { text: 'a'.repeat(2001) }],
  ])('refuses %s with the same answer as every other refusal', async (_, mail) => {
    const post_ = vi.fn(async () => undefined)
    const response = await supportEmailReplyResponse(post(mail), deps({ post: post_ }))
    expect([response.status, await response.text()]).toEqual([403, ''])
    expect(post_).not.toHaveBeenCalled()
  })

  it('answers only the Email Worker', async () => {
    const post_ = vi.fn(async () => undefined)
    expect((await supportEmailReplyResponse(post({ workerSecret: 'guess' }), deps({ post: post_ }))).status).toBe(401)
    expect(post_).not.toHaveBeenCalled()
  })
})

describe('withoutQuotedHistory', () => {
  it('drops an attribution line that a mail program wrapped onto two lines', () => {
    expect(
      withoutQuotedHistory('Thanks!\n\nOn Tue, 24 Nov 2026 at 05:01, Praetorium Support <reply+t-1.abc@praetorium.gg>\nwrote:\n> Fixed'),
    ).toBe('Thanks!')
  })

  it('drops Outlook’s header block and everything below it', () => {
    expect(withoutQuotedHistory('Thanks!\r\n\r\nFrom: Praetorium Support\r\nSent: Tuesday\r\nSubject: Re: Picker\r\n\r\nFixed')).toBe(
      'Thanks!',
    )
  })

  it('drops an attribution in another language', () => {
    expect(
      withoutQuotedHistory('Danke!\n\nAm Di., 24. Nov. 2026 um 05:01 Uhr schrieb Praetorium Support <\nsupport@praetorium.gg>:\n> Behoben'),
    ).toBe('Danke!')
  })

  it('reads nothing from an answer that still holds a copy of the email it answers, rather than post the copy', () => {
    expect(
      withoutQuotedHistory(
        'Danke!\n\nVon: Praetorium Support <support@praetorium.gg>\nGesendet: Dienstag\nBetreff: Re: Picker\n\nHi Tronic,\n\nReply to this email to answer.',
      ),
    ).toBe('')
  })

  it('keeps what the player typed right above the attribution, labelled lines included', () => {
    expect(
      withoutQuotedHistory(
        'Account: tronic@example.com\nDevice: Pixel 9\nOn Tue, 24 Nov 2026, Praetorium <support@praetorium.gg> wrote:\n> Which phone?\n> Reply to this email to answer.',
      ),
    ).toBe('Account: tronic@example.com\nDevice: Pixel 9')
  })

  it('keeps an answer typed below the quote', () => {
    expect(withoutQuotedHistory('On Tue, 24 Nov 2026, Praetorium wrote:\n> Which phone?\n\nA Pixel 9.')).toBe('A Pixel 9.')
  })

  it('keeps a line that merely starts with From:', () => {
    expect(withoutQuotedHistory('From: the datasheet page, the picker still sticks.')).toBe(
      'From: the datasheet page, the picker still sticks.',
    )
  })
})

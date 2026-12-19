import { describe, expect, it, vi } from 'vitest'
import { supportEmailReplyResponse, supportReplyAddress, withoutQuotedHistory, type SupportEmailReplyDeps } from './supportEmailReplies'

const SECRET = 'address-secret'
const address = supportReplyAddress(SECRET, 'praetorium.gg', 't-1')!

type Mail = { from?: string; envelopeFrom?: string; to?: string; text?: string; headers?: Record<string, string>; workerSecret?: string }

function post({
  from = 'Tronic <Tronic@Example.com>',
  envelopeFrom = 'tronic@example.com',
  to = address,
  text = 'Still broken on my phone.\r\n\r\nOn Tue, 24 Nov 2026 at 05:01, Praetorium <support@praetorium.gg> wrote:\r\n> Fixed, thanks!',
  headers = {},
  workerSecret = 'worker-secret',
}: Mail = {}) {
  const raw = [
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
      'x-praetorium-email-from': envelopeFrom,
      'x-praetorium-email-to': to,
    },
    body: raw,
  })
}

const deps = (overrides: Partial<SupportEmailReplyDeps> = {}): SupportEmailReplyDeps => ({
  addressSecret: SECRET,
  workerSecret: 'worker-secret',
  domain: 'praetorium.gg',
  readTicket: async (id) => (id === 't-1' || id === 't-2' ? { ticket: { distinct_id: id === 't-1' ? 'user-1' : 'guest-browser' } } : null),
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
  it.each<[string, Mail]>([
    ['an address this server did not sign', { to: supportReplyAddress('another-secret', 'praetorium.gg', 't-1') }],
    ['an address whose conversation was changed', { to: otherTicket }],
    ['an address on another domain', { to: address.replace('@praetorium.gg', '@example.org') }],
    ['a sender that is not the account’s address', { from: 'Mallory <mallory@example.com>' }],
    ['an envelope sender that is not the account’s address', { envelopeFrom: 'mallory@example.com' }],
    ['a conversation a guest started', { to: guestAddress }],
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

  it('keeps a line that merely starts with From:', () => {
    expect(withoutQuotedHistory('From: the datasheet page, the picker still sticks.')).toBe(
      'From: the datasheet page, the picker still sticks.',
    )
  })
})

import { describe, expect, it, vi } from 'vitest'
import { firstReplySincePlayer, supportReplyEmail, supportReplyResponse, type SupportReplyDeps } from './supportReplies'

const at = (minute: number) => new Date(Date.UTC(2026, 9, 24, 5, minute)).toISOString()
const player = (minute: number) => ({ author_type: 'customer', is_private: false, created_at: at(minute) })
const team = (minute: number, is_private = false) => ({ author_type: 'support', is_private, created_at: at(minute) })

describe('firstReplySincePlayer', () => {
  it('counts the first reply after the player wrote', () => {
    expect(firstReplySincePlayer([player(0), team(1)])).toBe(true)
  })

  it('stays quiet for a second reply before the player answers', () => {
    expect(firstReplySincePlayer([player(0), team(1), team(2)])).toBe(false)
  })

  it('counts our first reply again once the player has answered', () => {
    expect(firstReplySincePlayer([player(0), team(1), player(2), team(3)])).toBe(true)
  })

  it('leaves internal notes out, since the player never sees them', () => {
    expect(firstReplySincePlayer([player(0), team(1, true), team(2)])).toBe(true)
  })

  it('reads the thread in time order whatever order it arrives in', () => {
    expect(firstReplySincePlayer([team(3), player(2), team(1), player(0)])).toBe(true)
  })
})

describe('supportReplyEmail', () => {
  const url = 'https://praetorium.gg/support?conversation=t-1'

  it('fills the template with who replied to which message', () => {
    expect(supportReplyEmail({ name: 'Tronic', url, subject: 'The picker will not scroll', replier: 'Richard' }).data).toEqual({
      url,
      name: 'Tronic',
      subject: 'The picker will not scroll',
      replier: 'Richard',
    })
  })

  it('leaves out a missing name, which the template would otherwise greet as present', () => {
    expect(supportReplyEmail({ name: '', url }).data).toEqual({ url })
  })
})

describe('supportReplyResponse', () => {
  const post = (body: unknown, secret = 'webhook-secret') =>
    new Request('https://praetorium.gg/api/support-replies', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-praetorium-webhook-secret': secret },
      body: JSON.stringify(body),
    })
  const deps = (overrides: Partial<SupportReplyDeps> = {}): SupportReplyDeps => ({
    secret: 'webhook-secret',
    readTicket: async () => ({
      ticket: { distinct_id: 'user-1', anonymous_traits: { email: 'typed@example.com' } },
      messages: [player(0), team(1)],
    }),
    account: async (id) => (id === 'user-1' ? { name: 'Tronic', email: 'tronic@example.com' } : null),
    send: vi.fn(async () => undefined),
    appUrl: 'https://praetorium.gg',
    ...overrides,
  })

  it('emails the account that owns the conversation, linking straight to it', async () => {
    const send = vi.fn(async () => undefined)
    expect((await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send }))).status).toBe(204)
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: 'tronic@example.com',
        distinctId: 'user-1',
        data: expect.objectContaining({ url: 'https://praetorium.gg/support?conversation=t-1' }),
      }),
    )
  })

  it('names the conversation by the player’s first line and the reply by its author’s first name', async () => {
    const send = vi.fn(async () => undefined)
    const readTicket: SupportReplyDeps['readTicket'] = async () => ({
      ticket: { distinct_id: 'user-1' },
      messages: [
        { ...player(0), content: 'Picker will not scroll\n\nProblem · Praetorium 0.188.0' },
        { ...team(1), author_name: 'Richard Solomou', content: 'Fixed, thanks!' },
      ],
    })
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket }))
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ subject: 'Picker will not scroll', replier: 'Richard' }) }),
    )
  })

  it('keys the email by the reply, so a redelivered webhook sends it once', async () => {
    const send = vi.fn(async () => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send }))
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `supportReply:t-1:${at(1)}` }))
  })

  it('emails a guest at the address they left', async () => {
    const send = vi.fn(async () => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, account: async () => null }))
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'typed@example.com' }))
  })

  it('sends nothing for a guest who left no address', async () => {
    const send = vi.fn(async () => undefined)
    const readTicket: SupportReplyDeps['readTicket'] = async () => ({ ticket: { distinct_id: 'anon' }, messages: [player(0), team(1)] })
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket, account: async () => null }))
    expect(send).not.toHaveBeenCalled()
  })

  it('sends nothing for a later reply in the same run', async () => {
    const send = vi.fn(async () => undefined)
    const readTicket: SupportReplyDeps['readTicket'] = async () => ({
      ticket: { distinct_id: 'user-1' },
      messages: [player(0), team(1), team(2)],
    })
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket }))
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses a request without the webhook secret before reading anything', async () => {
    const readTicket = vi.fn()
    expect((await supportReplyResponse(post({ ticket_id: 't-1' }, 'guess'), deps({ readTicket }))).status).toBe(401)
    expect(readTicket).not.toHaveBeenCalled()
  })

  it('rejects a body without a ticket', async () => {
    expect((await supportReplyResponse(post({ ticket: 't-1' }), deps())).status).toBe(400)
  })

  const conversation: SupportReplyDeps['readTicket'] = async () => ({
    ticket: { distinct_id: 'user-1', channel_source: 'widget', identity_verified: true },
    messages: [
      { ...player(0), content: 'Picker will not scroll\n\nProblem · Praetorium 0.188.0' },
      { ...team(1), author_name: 'Richard Solomou', content: 'Which phone?' },
      { ...player(2), content: 'A Pixel <b>9</b>' },
      { ...team(3), author_name: 'Richard Solomou', content: 'Fixed in [the next release](https://praetorium.gg/changelog).' },
    ],
  })
  const replyAddress = (ticketId: string) => `reply+${ticketId}.signed@praetorium.gg`

  it('sends exactly today’s email where answering by email is not set up', async () => {
    const send = vi.fn(async () => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket: conversation }))
    expect(send).toHaveBeenCalledExactlyOnceWith({
      to: 'tronic@example.com',
      distinctId: 'user-1',
      template: 'supportReply',
      data: {
        url: 'https://praetorium.gg/support?conversation=t-1',
        name: 'Tronic',
        subject: 'Picker will not scroll',
        replier: 'Richard',
      },
      idempotencyKey: `supportReply:t-1:${at(3)}`,
    })
  })

  it('carries the reply and the message it answers to a signed-in player, who can answer it by email', async () => {
    const send = vi.fn(async (_email: unknown) => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket: conversation, replyAddress }))
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: 'tronic@example.com',
        distinctId: 'user-1',
        replyTo: 'reply+t-1.signed@praetorium.gg',
        subject: 'Re: Picker will not scroll',
      }),
    )
    const { html } = send.mock.calls[0]![0] as { html: string }
    expect(html).toContain('Fixed in <a href="https://praetorium.gg/changelog">the next release</a>.')
    expect(html).toContain('A Pixel &lt;b&gt;9&lt;/b&gt;')
    expect(html).not.toContain('Which phone?')
    expect(html).toContain('Reply to this email to answer.')
  })

  // PostHog Support stores each reply as Markdown, escapes included.
  const replying =
    (content: string): SupportReplyDeps['readTicket'] =>
    async (id) => {
      const found = (await conversation(id))!
      return { ...found, messages: [...found.messages.slice(0, 3), { ...team(3), author_name: 'Richard Solomou', content }] }
    }
  const sent = async (content: string) => {
    const send = vi.fn(async (_email: unknown) => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket: replying(content), replyAddress }))
    return send.mock.calls[0]![0] as { html: string; text: string }
  }

  it('reads the team’s Markdown cleanly in both parts of the email', async () => {
    const { html, text } = await sent('Fixed in 275\\. See **the** [changelog](https://praetorium.gg/changelog):\n\n- one\n- _two_')
    expect(html).toContain(
      '<p>Fixed in 275. See <strong>the</strong> <a href="https://praetorium.gg/changelog">changelog</a>:</p><ul><li>one</li><li><em>two</em></li></ul>',
    )
    expect(text).toContain('Fixed in 275. See the changelog (https://praetorium.gg/changelog):\n\n- one\n- two')
    expect(text).toContain('You wrote:\n\nA Pixel <b>9</b>')
    expect(text).toContain('Open the conversation: https://praetorium.gg/support?conversation=t-1')
  })

  it('keeps the address of a reference-style link in both parts', async () => {
    const { html, text } = await sent(
      'See [the changelog][notes].\n\n[notes]: https://praetorium.gg/changelog\n[notes]: https://example.com/later-definition',
    )
    expect(html).toContain('See <a href="https://praetorium.gg/changelog">the changelog</a>.')
    expect(text).toContain('See the changelog (https://praetorium.gg/changelog).')
  })

  it('keeps a reply that opens with indented code as code', async () => {
    const { html, text } = await sent('    **literal**')
    expect(html).toContain('<pre style="white-space:pre-wrap">**literal**</pre>')
    expect(text).toContain('**literal**')
  })

  it('lets nothing in a reply add markup or a script link to the email', async () => {
    const { html, text } = await sent(
      '<img src=x onerror=alert(1)> [click](javascript:alert(1)) [quote](https://example.com/"onclick="x) ![](https://example.com/a.png)',
    )
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; click <a href="https://example.com/&quot;onclick=&quot;x">quote</a>')
    expect(html).toContain('<a href="https://example.com/a.png">Image</a>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('javascript:')
    expect(text).not.toContain('javascript:')
  })

  it('keeps today’s email for a conversation PostHog did not verify the account opened', async () => {
    const send = vi.fn(async () => undefined)
    const claimed: SupportReplyDeps['readTicket'] = async (id) => {
      const found = (await conversation(id))!
      return { ...found, ticket: { ...found.ticket, identity_verified: false } }
    }
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, readTicket: claimed, replyAddress }))
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'tronic@example.com', template: 'supportReply' }))
  })

  it('keeps today’s email for a guest, whose conversation has no account to answer as', async () => {
    const send = vi.fn(async () => undefined)
    await supportReplyResponse(post({ ticket_id: 't-1' }), deps({ send, account: async () => null, replyAddress }))
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'typed@example.com', template: 'supportReply' }))
  })
})

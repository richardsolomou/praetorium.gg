import { z } from 'zod'
import type { EmailMessage } from '../adapters/email'
import { verifiedTicket, type SupportTicket, type SupportTicketMessage } from '../adapters/posthogSupport'
import { readTicketMessage, ticketSubject } from '../contracts/feedback'
import { escapeHtml } from './escapeHtml'
import { markdownEmailHtml, markdownEmailText } from './markdownEmail'
import { sameSecret } from './sameSecret'

/** What a PostHog Workflow posts for each public reply we send on a Support ticket. */
const replySchema = z.object({ ticket_id: z.string().min(1).max(100) })

type Recipient = { name: string; email: string }

export type SupportReplyDeps = {
  secret: string
  readTicket: (ticketId: string) => Promise<{ ticket: SupportTicket; messages: SupportTicketMessage[] } | null>
  account: (id: string) => Promise<Recipient | null | undefined>
  send: (email: EmailMessage) => Promise<unknown>
  appUrl: string
  /** Without an address that adds an emailed answer to the conversation, the email only says a reply is waiting. */
  replyAddress?: (ticketId: string) => string | undefined
}

/** So a run of replies is one email, and the player's next message starts another. */
export function firstReplySincePlayer(messages: readonly SupportTicketMessage[]) {
  const ordered = [...messages].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const lastFromPlayer = ordered.findLastIndex((message) => message.author_type === 'customer')
  return ordered.slice(lastFromPlayer + 1).filter((message) => message.author_type !== 'customer' && !message.is_private).length === 1
}

/** Only an account can answer by email, since a guest's conversation has no identity to post as. */
async function recipientFor(ticket: SupportTicket, account: SupportReplyDeps['account']): Promise<(Recipient & { account?: true }) | null> {
  const owner = ticket.distinct_id ? await account(ticket.distinct_id) : null
  if (owner) return { ...owner, account: true }
  const email = z.email().safeParse(ticket.anonymous_traits?.email)
  return email.success ? { name: ticket.anonymous_traits?.name ?? '', email: email.data } : null
}

type ReplyEmail = {
  name: string
  url: string
  subject?: string
  replier?: string
}

/** Never holds the reply itself, so the conversation stays in the app. */
export function supportReplyEmail({ name, url, subject, replier }: ReplyEmail) {
  return {
    template: 'supportReply' as const,
    // Liquid treats an empty string as true, so a missing value is left out rather than sent empty.
    data: { url, ...(name ? { name } : {}), ...(subject ? { subject } : {}), ...(replier ? { replier } : {}) },
  }
}

// Apple's Hide My Email relays mail to the player but sends their answer from their own address, which their account
// doesn't know, so it would bounce.
const APPLE_RELAY = /@privaterelay\.appleid\.com$/i

type ConversationEmail = ReplyEmail & {
  /** Oldest first. */
  replies: readonly string[]
  answered?: string
  replyTo: string
}

const plain = (text: string) => escapeHtml(text.trim()).replaceAll('\n', '<br>')

/** Answers reach the conversation, so the footer says so instead of telling the player to open the app. */
export function supportReplyConversationEmail({ name, url, subject, replier, replies, answered, replyTo }: ConversationEmail) {
  const greeting = name ? `Hi ${name},` : 'Hi,'
  const lead = `${replier ?? 'Praetorium Support'} replied${subject ? ` to “${subject}”` : ''}:`
  const footer = 'Reply to this email to answer. Your answer is added to the conversation, as if you wrote it in Praetorium.'
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(lead)}</p>`,
    ...replies.map(
      (reply) =>
        `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #d4d4d8">${markdownEmailHtml(reply)}</blockquote>`,
    ),
    ...(answered
      ? [
          `<p style="color:#71717a">You wrote:</p>`,
          `<blockquote style="margin:0 0 16px;padding-left:12px;border-left:3px solid #e4e4e7;color:#71717a">${plain(answered)}</blockquote>`,
        ]
      : []),
    `<p><a href="${escapeHtml(url)}">Open the conversation</a></p>`,
    `<p style="color:#71717a;font-size:13px">${escapeHtml(footer)}</p>`,
  ].join('\n')
  // PostHog would derive the plain-text part from the HTML, which can't read the team's Markdown as well as this does.
  const text = [
    greeting,
    lead,
    ...replies.map((reply) => markdownEmailText(reply)),
    ...(answered ? ['You wrote:', answered.trim()] : []),
    `Open the conversation: ${url}`,
    footer,
  ].join('\n\n')
  return { key: 'support-reply-conversation', subject: subject ? `Re: ${subject}` : 'Praetorium Support replied', html, text, replyTo }
}

function aboutReply(messages: readonly SupportTicketMessage[]) {
  const opening = messages.find((message) => message.author_type === 'customer')?.content
  const reply = messages.findLast((message) => message.author_type !== 'customer' && !message.is_private)
  const lastFromPlayer = messages.findLastIndex((message) => message.author_type === 'customer')
  const answered = messages[lastFromPlayer]?.content
  return {
    subject: opening ? ticketSubject(opening) || undefined : undefined,
    replier: reply?.author_name?.trim().split(/\s+/)[0] || undefined,
    replyAt: reply?.created_at,
    answered: answered ? readTicketMessage(answered).body.trim() || undefined : undefined,
    replies: messages
      .slice(lastFromPlayer + 1)
      .filter((message) => message.author_type !== 'customer' && !message.is_private && message.content?.trim())
      .map((message) => message.content!),
  }
}

/** At most one email per run of replies. */
export async function supportReplyResponse(request: Request, deps: SupportReplyDeps) {
  if (!sameSecret(request.headers.get('x-praetorium-webhook-secret') ?? '', deps.secret)) return new Response(null, { status: 401 })
  const reply = replySchema.safeParse(await request.json().catch(() => null))
  if (!reply.success) return new Response('expected a ticket_id', { status: 400 })
  const found = await deps.readTicket(reply.data.ticket_id)
  if (!found) return new Response('no such ticket', { status: 404 })
  if (!firstReplySincePlayer(found.messages)) return new Response(null, { status: 204 })
  const recipient = await recipientFor(found.ticket, deps.account)
  if (!recipient) return new Response(null, { status: 204 })
  const url = new URL('/support', deps.appUrl)
  url.searchParams.set('conversation', reply.data.ticket_id)
  const ordered = [...found.messages].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const { replyAt, answered, replies, ...about } = aboutReply(ordered)
  const envelope = { to: recipient.email, ...(found.ticket.distinct_id ? { distinctId: found.ticket.distinct_id } : {}) }
  const answerable = recipient.account && verifiedTicket(found.ticket) && !APPLE_RELAY.test(recipient.email) && replies.length
  const replyTo = answerable ? deps.replyAddress?.(reply.data.ticket_id) : undefined
  await deps.send(
    replyTo
      ? {
          ...envelope,
          ...supportReplyConversationEmail({
            name: recipient.name,
            url: url.href,
            ...about,
            replies,
            ...(answered ? { answered } : {}),
            replyTo,
          }),
          idempotencyKey: `supportReplyConversation:${reply.data.ticket_id}:${replyAt}`,
        }
      : {
          ...envelope,
          ...supportReplyEmail({ name: recipient.name, url: url.href, ...about }),
          // A redelivered webhook sends nothing more.
          idempotencyKey: `supportReply:${reply.data.ticket_id}:${replyAt}`,
        },
  )
  return new Response(null, { status: 204 })
}

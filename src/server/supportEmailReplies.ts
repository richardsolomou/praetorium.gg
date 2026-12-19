import { createHmac, timingSafeEqual } from 'node:crypto'
import PostalMime, { type Email } from 'postal-mime'
import { verifiedTicket, type SupportTicket } from '../adapters/posthogSupport'
import { FEEDBACK_MESSAGE_MAX_LENGTH } from '../contracts/feedback'
import { sameSecret } from './supportReplies'

/**
 * Answering support replies by email runs only where both secrets are set: one signs each conversation's reply address,
 * the other is what the Email Worker proves itself with. Until then reply emails stay as they were, and the route answers
 * as if it did not exist.
 */
export function supportEmailReplySettings(environment: NodeJS.ProcessEnv = process.env) {
  const addressSecret = environment.SUPPORT_EMAIL_REPLY_SECRET
  const workerSecret = environment.SUPPORT_EMAIL_WORKER_SECRET
  const appUrl = environment.APP_URL
  if (!addressSecret || !workerSecret || !appUrl) return undefined
  return { addressSecret, workerSecret, domain: new URL(appUrl).hostname }
}

/** Larger than any typed answer with a quoted thread; the Email Worker refuses anything bigger before sending it on. */
export const SUPPORT_EMAIL_MAX_BYTES = 256 * 1024

// A ticket id and its signature must fit the 64 characters an address's local part may hold, in letters no mail server
// changes the case of.
const TICKET_ID = /^[a-z0-9-]{1,36}$/
const SIGNATURE_LENGTH = 20
const ADDRESS = /^reply\+([a-z0-9-]{1,36})\.([0-9a-f]{20})@(.+)$/

const signature = (secret: string, ticketId: string) =>
  createHmac('sha256', secret).update(`support-email-reply:${ticketId}`).digest('hex').slice(0, SIGNATURE_LENGTH)

/** The address that adds an emailed answer to one conversation, or undefined for a ticket id it can't carry. */
export function supportReplyAddress(secret: string, domain: string, ticketId: string) {
  return TICKET_ID.test(ticketId) ? `reply+${ticketId}.${signature(secret, ticketId)}@${domain}` : undefined
}

/** The conversation a reply address names, when this server signed it. */
export function ticketFromReplyAddress(secret: string, domain: string, address: string) {
  const parts = ADDRESS.exec(address.trim().toLowerCase())
  if (!parts || parts[3] !== domain.toLowerCase()) return null
  const [, ticketId, given] = parts as unknown as [string, string, string]
  return timingSafeEqual(Buffer.from(given), Buffer.from(signature(secret, ticketId))) ? ticketId : null
}

// What a mail program puts below an answer. Gmail and Apple Mail quote the thread with `>` under a short attribution line
// that ends in a colon, in the program's own language ("On … wrote:", "Am … schrieb …:"), sometimes wrapped onto two
// lines. Outlook copies it unquoted under a divider or a block of header lines ("From:", "Von:"). A signature starts at
// "-- ".
const ENGLISH_DIVIDER = /^(?:-{2,}\s*original message\s*-{2,}|_{10,})$/i
const DIVIDER = /^-{2,}[^-]+-{2,}$/
const HEADER_LINE = /^\p{L}[\p{L} .-]{0,24}:\s/u
const SIGNATURE = /^-- $/
// The footer of the email the player answers, which Outlook's unquoted copy carries whatever its language.
const OWN_FOOTER = 'reply to this email to answer.'

/** What the player typed in an emailed answer, without the thread their mail program quoted with or below it. */
export function withoutQuotedHistory(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const quoted = (line: string | undefined) => line?.startsWith('>') ?? false
  const blank = (line: string | undefined) => !line?.trim()
  const copiesOwnEmail = (from: number) => lines.slice(from).join(' ').replace(/\s+/g, ' ').toLowerCase().includes(OWN_FOOTER)
  const headerBlock = (at: number) => HEADER_LINE.test(lines[at]!) && lines.slice(at + 1, at + 4).some((next) => HEADER_LINE.test(next))
  const end = lines.findIndex(
    (line, at) =>
      SIGNATURE.test(line) ||
      ENGLISH_DIVIDER.test(line.trim()) ||
      (/^from:\s/i.test(line) && lines.slice(at + 1, at + 4).some((next) => /^(?:sent|date):\s/i.test(next))) ||
      ((DIVIDER.test(line.trim()) || (headerBlock(at) && lines[at]!.includes('@'))) && copiesOwnEmail(at)),
  )
  const kept = end === -1 ? lines : lines.slice(0, end)

  // An attribution is the paragraph of at most two lines that ends in a colon just above a quote. Whatever the player
  // typed between or below quoted lines stays.
  const attribution = new Set<number>()
  kept.forEach((line, at) => {
    if (!quoted(line) || quoted(kept[at - 1])) return
    let last = at - 1
    while (last >= 0 && blank(kept[last])) last--
    if (last < 0 || quoted(kept[last]) || !kept[last]!.trimEnd().endsWith(':')) return
    const wrapped = !blank(kept[last - 1]) && !quoted(kept[last - 1]) && blank(kept[last - 2])
    const first = wrapped ? last - 1 : last
    for (let drop = first; drop <= last; drop++) attribution.add(drop)
  })
  return kept
    .filter((line, at) => !quoted(line) && !attribution.has(at))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const header = (email: Email, name: string) =>
  email.headers
    .find((line) => line.key === name)
    ?.value.trim()
    .toLowerCase()

/** Out-of-office answers and other automatic mail would otherwise post into the conversation as the player. */
function sentAutomatically(email: Email) {
  const auto = header(email, 'auto-submitted')
  const precedence = header(email, 'precedence')
  return (
    (auto !== undefined && auto !== 'no') ||
    ['bulk', 'junk', 'list', 'auto_reply'].includes(precedence ?? '') ||
    email.headers.some((line) => line.key === 'x-autoreply' || line.key === 'x-autorespond')
  )
}

/**
 * Whether Cloudflare found the message passes DMARC, which ties the From domain to the server that sent it. Email Routing
 * prepends its result, so only the first Authentication-Results field counts: a sender can write their own below it.
 */
function passesDmarc(email: Email) {
  const results = email.headers.find((line) => line.key === 'authentication-results')?.value
  if (!results) return false
  // RFC 8601: the authserv-id, then one result per method, separated by semicolons; comments are in parentheses.
  const [authservId, ...methods] = results.replace(/\([^()]*\)/g, ' ').split(';')
  return (
    authservId?.trim().split(/\s+/)[0]?.toLowerCase() === 'mx.cloudflare.net' &&
    methods.some((method) => /^dmarc\s*=\s*pass\b/i.test(method.trim()))
  )
}

/** The one address a message says it is from, or null for none or several. */
function fromAddress(email: Email) {
  const from = email.headers.filter((line) => line.key === 'from')
  return from.length === 1 && email.from?.address ? email.from.address.toLowerCase() : null
}

export type SupportEmailReplyDeps = {
  addressSecret: string
  workerSecret: string
  domain: string
  readTicket: (ticketId: string) => Promise<{ ticket: SupportTicket } | null>
  account: (id: string) => Promise<{ email: string } | null | undefined>
  /** Adds the message to the conversation as the player, as the app's reply box does. */
  post: (userId: string, ticketId: string, message: string) => Promise<unknown>
}

/**
 * The same answer for every message that isn't added, whichever check refused it, so a sender learns nothing about which
 * part of an address or account was wrong. The Email Worker turns it into a bounce that sends the player to the app.
 */
const refused = () => new Response(null, { status: 403 })

async function bodyWithin(request: Request, limit: number) {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null
  const body = new Uint8Array(await request.arrayBuffer())
  return body.byteLength > limit ? null : body
}

/**
 * Adds an emailed answer to the player's conversation. The Email Worker sends each message to a reply address here. It is
 * added only when this server signed the address, PostHog verified that the account opened the conversation, and the
 * message is from that account's email address, which Cloudflare's DMARC pass proves.
 */
export async function supportEmailReplyResponse(request: Request, deps: SupportEmailReplyDeps) {
  if (!sameSecret(request.headers.get('x-praetorium-email-secret') ?? '', deps.workerSecret)) return new Response(null, { status: 401 })
  const ticketId = ticketFromReplyAddress(deps.addressSecret, deps.domain, request.headers.get('x-praetorium-email-to') ?? '')
  if (!ticketId) return refused()
  const raw = await bodyWithin(request, SUPPORT_EMAIL_MAX_BYTES)
  if (!raw) return refused()
  const email = await PostalMime.parse(raw).catch(() => null)
  if (!email || sentAutomatically(email) || !passesDmarc(email)) return refused()

  const found = await deps.readTicket(ticketId)
  const userId = found && verifiedTicket(found.ticket) ? found.ticket.distinct_id : null
  const owner = userId ? await deps.account(userId) : null
  if (!userId || !owner || fromAddress(email) !== owner.email.toLowerCase()) return refused()

  const message = withoutQuotedHistory(email.text ?? '')
  if (!message || message.length > FEEDBACK_MESSAGE_MAX_LENGTH) return refused()
  await deps.post(userId, ticketId, message)
  return new Response(null, { status: 204 })
}

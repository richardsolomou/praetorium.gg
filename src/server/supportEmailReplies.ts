import { createHmac, timingSafeEqual } from 'node:crypto'
import PostalMime, { addressParser, type Email } from 'postal-mime'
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

// What a mail program puts below an answer. Gmail and Apple Mail quote the thread with `>` under a short attribution, in
// the program's own language ("On … wrote:", "Am … schrieb …:"), sometimes wrapped onto two lines. English Outlook copies
// it unquoted under a divider or a From and Sent block. A signature starts at "-- ".
const OUTLOOK_DIVIDER = /^(?:-{2,}\s*original message\s*-{2,}|_{10,})$/i
const OUTLOOK_HEADER = /^from:\s.+/i
const SIGNATURE = /^-- $/
// The footer of the email the player answers. Left in what remains, it means a quoted copy went unrecognized.
const OWN_FOOTER = 'reply to this email to answer.'

/**
 * What the player typed in an emailed answer, without the thread their mail program quoted with or below it; empty when
 * a copy of the email it answers remains that no rule recognized, such as a translated Outlook header block.
 */
export function withoutQuotedHistory(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const end = lines.findIndex(
    (line, at) =>
      SIGNATURE.test(line) ||
      OUTLOOK_DIVIDER.test(line.trim()) ||
      (OUTLOOK_HEADER.test(line) && lines.slice(at + 1, at + 4).some((next) => /^(?:sent|date):\s/i.test(next))),
  )
  const kept = end === -1 ? lines : lines.slice(0, end)
  const quoted = (at: number) => kept[at]?.startsWith('>') ?? false
  // Only a real empty line ends a paragraph; the start of the text does not, so a typed line above an attribution stays.
  const blank = (at: number) => at >= 0 && !kept[at]!.trim()

  // An attribution is the line ending in a colon just above a quote, or two lines when the first starts its paragraph
  // and ends at the sender's address, which a mail program wrapped. It names a date or an address, which "This one:" doesn't.
  const attribution = new Set<number>()
  kept.forEach((_, at) => {
    if (!quoted(at) || quoted(at - 1)) return
    let last = at - 1
    while (blank(last)) last--
    if (last < 0 || quoted(last) || !kept[last]!.trimEnd().endsWith(':')) return
    const first = last - 1
    const wrapped = first >= 0 && !blank(first) && !quoted(first) && (first === 0 || blank(first - 1)) && /[<>]\s*$/.test(kept[first]!)
    const marked = wrapped ? [first, last] : [last]
    if (!/\d|@/.test(marked.map((index) => kept[index]).join(' '))) return
    for (const index of marked) attribution.add(index)
  })
  const answer = kept
    .filter((_, at) => !quoted(at) && !attribution.has(at))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return answer.replace(/\s+/g, ' ').toLowerCase().includes(OWN_FOOTER) ? '' : answer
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

/** An RFC 8601 field without its quoted strings and comments, which may echo what the sender chose; null if unbalanced. */
function withoutQuotesAndComments(field: string) {
  let out = ''
  let depth = 0
  let inQuote = false
  for (let at = 0; at < field.length; at++) {
    const character = field[at]!
    if (character === '\\' && (inQuote || depth > 0)) at++
    else if (inQuote) inQuote = character !== '"'
    else if (character === '(') depth++
    else if (character === ')') {
      if (--depth < 0) return null
    } else if (depth > 0) continue
    else if (character === '"') inQuote = true
    else out += character
  }
  return depth === 0 && !inQuote ? out : null
}

/**
 * Whether Cloudflare found that the message passes DMARC for its From domain, which ties that domain to the server that
 * sent it. Email Routing prepends its result, so only the first Authentication-Results field counts: a sender can write
 * their own below it. The field must hold exactly one DMARC result, a pass for the From address's domain.
 */
function passesDmarc(email: Email, from: string) {
  const field = email.headers.find((line) => line.key === 'authentication-results')?.value
  // Cloudflare writes one DMARC result. A second "dmarc=" anywhere, such as in an echoed sender, means someone wrote it.
  if (!field || field.match(/dmarc\s*=/gi)?.length !== 1) return false
  const results = withoutQuotesAndComments(field)
  if (!results) return false
  const [authservId, ...methods] = results.split(';').map((part) => part.trim())
  const dmarc = methods.filter((method) => /^dmarc\s*=/i.test(method))
  const domain = from.slice(from.lastIndexOf('@') + 1)
  return (
    authservId?.split(/\s+/)[0]?.toLowerCase() === 'mx.cloudflare.net' &&
    dmarc.length === 1 &&
    /^dmarc\s*=\s*pass\b/i.test(dmarc[0]!) &&
    dmarc[0]!.toLowerCase().split(/\s+/).includes(`header.from=${domain}`)
  )
}

/** The one address a message says it is from, or null for none or several. */
function fromAddress(email: Email) {
  const from = email.headers.filter((line) => line.key === 'from')
  const addresses = from.length === 1 ? addressParser(from[0]!.value) : []
  const only = addresses.length === 1 ? addresses[0] : undefined
  return only && !only.group && only.address ? only.address.toLowerCase() : null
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
  const from = email && fromAddress(email)
  if (!email || !from || sentAutomatically(email) || !passesDmarc(email, from)) return refused()

  const found = await deps.readTicket(ticketId)
  const userId = found && verifiedTicket(found.ticket) ? found.ticket.distinct_id : null
  const owner = userId ? await deps.account(userId) : null
  if (!userId || !owner || from !== owner.email.toLowerCase()) return refused()

  const message = withoutQuotedHistory(email.text ?? '')
  if (!message || message.length > FEEDBACK_MESSAGE_MAX_LENGTH) return refused()
  await deps.post(userId, ticketId, message)
  return new Response(null, { status: 204 })
}

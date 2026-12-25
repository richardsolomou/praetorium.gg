import { createHmac, timingSafeEqual } from 'node:crypto'
import PostalMime, { addressParser, type Email } from 'postal-mime'
import { verifiedTicket, type SupportTicket } from '../adapters/posthogSupport'
import { FEEDBACK_MESSAGE_MAX_LENGTH } from '../contracts/feedback'
import { boundedBody } from './boundedBody'
import { sameSecret } from './sameSecret'

/**
 * Runs only where both secrets are set, one signing each conversation's reply address and one proving the Email Worker;
 * until then the route answers as if it did not exist.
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

/** Undefined for a ticket id an address can't carry. */
export function supportReplyAddress(secret: string, domain: string, ticketId: string) {
  return TICKET_ID.test(ticketId) ? `reply+${ticketId}.${signature(secret, ticketId)}@${domain}` : undefined
}

/** Undefined unless this server signed the address. */
export function ticketFromReplyAddress(secret: string, domain: string, address: string) {
  const parts = ADDRESS.exec(address.trim().toLowerCase())
  if (!parts || parts[3] !== domain.toLowerCase()) return null
  const [, ticketId, given] = parts as unknown as [string, string, string]
  return timingSafeEqual(Buffer.from(given), Buffer.from(signature(secret, ticketId))) ? ticketId : null
}

// Gmail and Apple Mail quote the thread with `>` under an attribution in the program's own language, sometimes wrapped
// onto two lines; English Outlook copies it unquoted under a divider or a From and Sent block, and a signature starts
// at "-- ".
const OUTLOOK_DIVIDER = /^(?:-{2,}\s*original message\s*-{2,}|_{10,})$/i
const OUTLOOK_HEADER = /^from:\s.+/i
const SIGNATURE = /^-- $/
// The footer of the email the player answers, which left in what remains means a quoted copy went unrecognized.
const OWN_FOOTER = 'reply to this email to answer.'

/**
 * Empty when a copy of the email it answers remains that no rule recognized, such as a translated Outlook header block.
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

  // The line ending in a colon just above a quote, or two when the first ends at the sender's address, wrapped by a
  // mail program; it names a date or an address, which "This one:" doesn't.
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

/**
 * Only the first Authentication-Results field, which Email Routing prepends, and its first DMARC result count, and only
 * when no quote or parenthesis comes before or in it, so nothing a sender wrote or shaped can stand in for Cloudflare's
 * answer.
 */
function passesDmarc(email: Email, from: string) {
  const segments = email.headers.find((line) => line.key === 'authentication-results')?.value.split(';') ?? []
  const at = segments.findIndex((segment, index) => index > 0 && /^\s*dmarc\s*=/i.test(segment))
  if (at < 1 || /["()\\]/.test(segments.slice(0, at + 1).join(';'))) return false
  const dmarc = segments[at]!.trim().toLowerCase()
  return (
    segments[0]!.trim().split(/\s+/)[0]?.toLowerCase() === 'mx.cloudflare.net' &&
    /^dmarc\s*=\s*pass\b/.test(dmarc) &&
    dmarc.split(/\s+/).includes(`header.from=${from.slice(from.lastIndexOf('@') + 1)}`)
  )
}

/** Null for none or several. */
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
  post: (userId: string, ticketId: string, message: string) => Promise<unknown>
}

/**
 * The same answer whichever check refused the message, so a sender learns nothing about an address or account; the
 * Email Worker turns it into a bounce that sends the player to the app.
 */
const refused = () => new Response(null, { status: 403 })

/**
 * Added only when this server signed the address, PostHog verified that the account opened the conversation, and
 * Cloudflare's DMARC pass proves the message is from that account's email address.
 */
export async function supportEmailReplyResponse(request: Request, deps: SupportEmailReplyDeps) {
  if (!sameSecret(request.headers.get('x-praetorium-email-secret') ?? '', deps.workerSecret)) return new Response(null, { status: 401 })
  const ticketId = ticketFromReplyAddress(deps.addressSecret, deps.domain, request.headers.get('x-praetorium-email-to') ?? '')
  if (!ticketId) return refused()
  const raw = await boundedBody(request, SUPPORT_EMAIL_MAX_BYTES)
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

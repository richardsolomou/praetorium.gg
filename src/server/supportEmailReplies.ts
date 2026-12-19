import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import PostalMime from 'postal-mime'
import type { SupportTicket } from '../adapters/posthogSupport'
import { FEEDBACK_MESSAGE_MAX_LENGTH } from '../contracts/feedback'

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

// Lines that start what a mail program quotes below an answer: "On … wrote:" (Gmail and Apple Mail, which may wrap it onto
// a second line), Outlook's divider and header block, and a signature.
const ATTRIBUTION = /^on\b.*\bwrote:$/i
const OUTLOOK_DIVIDER = /^(?:-{2,}\s*original message\s*-{2,}|_{10,})$/i
const OUTLOOK_HEADER = /^from:\s.+/i
const SIGNATURE = /^-- $/

/** What the player typed in an emailed answer, without the thread their mail program quoted below it. */
export function withoutQuotedHistory(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const end = lines.findIndex(
    (line, at) =>
      ATTRIBUTION.test(line.trim()) ||
      (/^on\b/i.test(line.trim()) && ATTRIBUTION.test(`${line.trim()} ${lines[at + 1]?.trim() ?? ''}`)) ||
      OUTLOOK_DIVIDER.test(line.trim()) ||
      (OUTLOOK_HEADER.test(line) && lines.slice(at + 1, at + 4).some((next) => /^(?:sent|date):\s/i.test(next))) ||
      SIGNATURE.test(line),
  )
  return (end === -1 ? lines : lines.slice(0, end))
    .filter((line) => !line.startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const header = (email: PostalMime.Email, name: string) =>
  email.headers
    .find((line) => line.key === name)
    ?.value.trim()
    .toLowerCase()

/** Out-of-office answers and other automatic mail would otherwise post into the conversation as the player. */
function sentAutomatically(email: PostalMime.Email) {
  const auto = header(email, 'auto-submitted')
  const precedence = header(email, 'precedence')
  return (
    (auto !== undefined && auto !== 'no') ||
    ['bulk', 'junk', 'list', 'auto_reply'].includes(precedence ?? '') ||
    email.headers.some((line) => line.key === 'x-autoreply' || line.key === 'x-autorespond')
  )
}

/** The one address a message says it is from, or null for none or several. */
function fromAddress(email: PostalMime.Email) {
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

const sameSecret = (given: string, expected: string) =>
  timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest())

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
 * Adds an emailed answer to the player's conversation. The Email Worker sends each message to a reply address here, with
 * its envelope. It is added only when this server signed the address, the conversation belongs to an account, and the
 * message comes from that account's email address in both its envelope and its From line.
 */
export async function supportEmailReplyResponse(request: Request, deps: SupportEmailReplyDeps) {
  if (!sameSecret(request.headers.get('x-praetorium-email-secret') ?? '', deps.workerSecret)) return new Response(null, { status: 401 })
  const ticketId = ticketFromReplyAddress(deps.addressSecret, deps.domain, request.headers.get('x-praetorium-email-to') ?? '')
  if (!ticketId) return refused()
  const raw = await bodyWithin(request, SUPPORT_EMAIL_MAX_BYTES)
  if (!raw) return refused()
  const email = await PostalMime.parse(raw).catch(() => null)
  if (!email || sentAutomatically(email)) return refused()

  const found = await deps.readTicket(ticketId)
  const userId = found?.ticket.distinct_id
  const owner = userId ? await deps.account(userId) : null
  if (!userId || !owner) return refused()
  const sender = owner.email.toLowerCase()
  if ((request.headers.get('x-praetorium-email-from') ?? '').trim().toLowerCase() !== sender || fromAddress(email) !== sender)
    return refused()

  const message = withoutQuotedHistory(email.text ?? '')
  if (!message || message.length > FEEDBACK_MESSAGE_MAX_LENGTH) return refused()
  await deps.post(userId, ticketId, message)
  return new Response(null, { status: 204 })
}

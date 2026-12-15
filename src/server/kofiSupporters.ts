import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { DAY_MS } from '../core/listFilter'
import { boundedText } from './boundedBody'

/** A one-off tip lasts as long as a one-time GitHub sponsorship. */
const DONATION_DAYS = 30
/** A membership renews monthly; the extra days let a late renewal land before the badge drops. */
const MEMBERSHIP_DAYS = 35

/**
 * The part of Ko-fi's webhook payload a supporter is read from. Ko-fi posts it
 * form-encoded as JSON in a `data` field and sends `discord_userid` when the
 * supporter connected Discord on Ko-fi.
 */
const paymentSchema = z.object({
  verification_token: z.string(),
  type: z.string(),
  timestamp: z.iso.datetime({ offset: true }),
  // A payment that does not say it is public stays private.
  is_public: z.boolean().catch(false),
  is_subscription_payment: z.boolean().catch(false),
  discord_userid: z.string().nullish(),
})

/** A Discord snowflake; Ko-fi sends an empty string when the supporter never connected Discord. */
const DISCORD_ID = /^\d{1,20}$/

/** A payment is a few hundred bytes; a shop order lists its items, so this leaves room for a long one. */
const BODY_LIMIT = 64 * 1024

/** Shop orders and commissions buy something; only a tip or a membership is support. */
const SUPPORT_TYPES = new Set(['Donation', 'Subscription'])

/** `paidAt` orders payments, since Ko-fi may deliver them out of order or again on a retry. */
export type KofiSupporter = { discordId: string; public: boolean; paidAt: number; expiresAt: number }

export type KofiWebhookDeps = {
  token: string
  /** Stores the payment, keeping the later of the stored and the new expiry. */
  record: (supporter: KofiSupporter) => Promise<void>
}

const sameToken = (given: string, expected: string) =>
  timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest())

/** The supporter a payment makes, or null when it is not support or names no Discord account. */
export function supporterFromPayment(payment: z.infer<typeof paymentSchema>): KofiSupporter | null {
  if (!SUPPORT_TYPES.has(payment.type) || !payment.discord_userid || !DISCORD_ID.test(payment.discord_userid)) return null
  const days = payment.is_subscription_payment ? MEMBERSHIP_DAYS : DONATION_DAYS
  const paidAt = Date.parse(payment.timestamp)
  return { discordId: payment.discord_userid, public: payment.is_public, paidAt, expiresAt: paidAt + days * DAY_MS }
}

/**
 * Answers Ko-fi's payment webhook. Ko-fi retries anything but a 200, so a
 * payment that is valid but not support is still acknowledged.
 */
export async function kofiWebhookResponse(request: Request, { token, record }: KofiWebhookDeps): Promise<Response> {
  // The token is inside the body, so the body is read before anything is checked; the limit keeps that cheap.
  const body = await boundedText(request, BODY_LIMIT)
  if (body === null) return new Response(null, { status: 413 })
  const data = new URLSearchParams(body).get('data')
  if (data === null) return new Response(null, { status: 400 })
  let json: unknown
  try {
    json = JSON.parse(data)
  } catch {
    return new Response(null, { status: 400 })
  }
  const payment = paymentSchema.safeParse(json)
  if (!payment.success) return new Response(null, { status: 400 })
  if (!sameToken(payment.data.verification_token, token)) return new Response(null, { status: 401 })
  const supporter = supporterFromPayment(payment.data)
  if (supporter) await record(supporter)
  return new Response(null, { status: 200 })
}

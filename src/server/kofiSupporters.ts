import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { DAY_MS } from '../core/listFilter'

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

/** Shop orders and commissions buy something; only a tip or a membership is support. */
const SUPPORT_TYPES = new Set(['Donation', 'Subscription'])

export type KofiSupporter = { discordId: string; public: boolean; expiresAt: number }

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
  return { discordId: payment.discord_userid, public: payment.is_public, expiresAt: Date.parse(payment.timestamp) + days * DAY_MS }
}

/**
 * Answers Ko-fi's payment webhook. Ko-fi retries anything but a 200, so a
 * payment that is valid but not support is still acknowledged.
 */
export async function kofiWebhookResponse(request: Request, { token, record }: KofiWebhookDeps): Promise<Response> {
  const form = await request.formData().catch(() => null)
  const data = form?.get('data')
  if (typeof data !== 'string') return new Response(null, { status: 400 })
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

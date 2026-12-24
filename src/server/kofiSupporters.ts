import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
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
  shop_items: z.array(z.unknown()).nullish().catch(null),
})

/** A Discord snowflake; Ko-fi sends an empty string when the supporter never connected Discord. */
const DISCORD_ID = /^\d{1,20}$/

/** A payment is a few hundred bytes; a shop order lists its items, so this leaves room for a long one. */
const BODY_LIMIT = 64 * 1024

/**
 * Shop orders and commissions buy something; every other payment is support. Ko-fi's sample payload says `Donation` where
 * its pages say tip, and it lists no other values, so a type it renames or adds counts unless it reads as a purchase: a
 * badge too many is better than a supporter who paid and got nothing.
 */
const PURCHASE_TYPE = /shop|order|commission/i

/** `paidAt` orders payments, since Ko-fi may deliver them out of order or again on a retry. */
export type KofiSupporter = { discordId: string; public: boolean; paidAt: number; expiresAt: number }

/**
 * What became of one delivery, for telemetry. It never carries who paid, how much, their message, their Discord ID or the
 * token. Only a delivery that proved it came from Ko-fi names its type.
 */
export type KofiDelivery =
  | { outcome: 'stored'; type: string; public: boolean }
  | { outcome: 'no_discord' | 'not_support' | 'store_failed'; type: string }
  | { outcome: 'refused_token' }
  | { outcome: 'unreadable'; reason: 'too_large' | 'no_data' | 'not_json' | 'not_a_payment' }

export type KofiWebhookDeps = {
  token: string
  /** Stores the payment, keeping the later of the stored and the new expiry. */
  record: (supporter: KofiSupporter) => Promise<void>
  /** Told once how each delivery ended. */
  report: (delivery: KofiDelivery) => void
}

const sameToken = (given: string, expected: string) =>
  timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest())

const isPurchase = (payment: z.infer<typeof paymentSchema>) => PURCHASE_TYPE.test(payment.type) || Boolean(payment.shop_items?.length)

/** A type's name as telemetry keeps it: letters and spaces only, so a changed payload cannot slip an ID or an amount in. */
const typeName = (type: string) =>
  type
    .replace(/[^\p{L} ]/gu, '')
    .trim()
    .slice(0, 40)

/** The supporter a payment makes, or why it makes none. */
function supporterFromPayment(payment: z.infer<typeof paymentSchema>): KofiSupporter | 'no_discord' | 'not_support' {
  if (isPurchase(payment)) return 'not_support'
  if (!payment.discord_userid || !DISCORD_ID.test(payment.discord_userid)) return 'no_discord'
  const days = payment.is_subscription_payment ? MEMBERSHIP_DAYS : DONATION_DAYS
  const paidAt = Date.parse(payment.timestamp)
  return { discordId: payment.discord_userid, public: payment.is_public, paidAt, expiresAt: paidAt + days * DAY_MS }
}

/**
 * Answers Ko-fi's payment webhook. Ko-fi retries anything but a 200, so a
 * payment that is valid but makes no supporter is still acknowledged.
 */
export async function kofiWebhookResponse(request: Request, { token, record, report }: KofiWebhookDeps): Promise<Response> {
  const ended = (status: number, delivery: KofiDelivery) => {
    report(delivery)
    return new Response(null, { status })
  }
  // The token is inside the body, so the body is read before anything is checked; the limit keeps that cheap.
  const body = await boundedText(request, BODY_LIMIT)
  if (body === null) return ended(413, { outcome: 'unreadable', reason: 'too_large' })
  const data = new URLSearchParams(body).get('data')
  if (data === null) return ended(400, { outcome: 'unreadable', reason: 'no_data' })
  let json: unknown
  try {
    json = JSON.parse(data)
  } catch {
    return ended(400, { outcome: 'unreadable', reason: 'not_json' })
  }
  const payment = paymentSchema.safeParse(json)
  if (!payment.success) return ended(400, { outcome: 'unreadable', reason: 'not_a_payment' })
  if (!sameToken(payment.data.verification_token, token)) return ended(401, { outcome: 'refused_token' })
  const type = typeName(payment.data.type)
  const supporter = supporterFromPayment(payment.data)
  if (typeof supporter === 'string') return ended(200, { outcome: supporter, type })
  try {
    await record(supporter)
  } catch (error) {
    report({ outcome: 'store_failed', type })
    throw error
  }
  return ended(200, { outcome: 'stored', type, public: supporter.public })
}

/** One delivery's event, tied to nobody. */
export const kofiDeliveryEvent = (delivery: KofiDelivery) => ({
  distinctId: randomUUID(),
  event: 'kofi_payment_received',
  properties: { ...delivery, $process_person_profile: false, $geoip_disable: true },
})

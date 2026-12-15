import { expect, it } from 'vitest'
import { kofiWebhookResponse, type KofiSupporter } from './kofiSupporters'

const TOKEN = 'kofi-token'
const PAID_AT = '2026-12-14T10:00:00Z'
const DAY = 86_400_000

/** Ko-fi's webhook: the payment as JSON in a form-encoded `data` field. */
function payment(overrides: Record<string, unknown> = {}) {
  const data = {
    verification_token: TOKEN,
    message_id: 'm-1',
    timestamp: PAID_AT,
    type: 'Donation',
    is_public: true,
    from_name: 'Supporter',
    amount: '3.00',
    is_subscription_payment: false,
    discord_userid: '123456789012345678',
    ...overrides,
  }
  return new Request('https://praetorium.gg/api/kofi', { method: 'POST', body: new URLSearchParams({ data: JSON.stringify(data) }) })
}

async function deliver(request: Request) {
  const recorded: KofiSupporter[] = []
  const response = await kofiWebhookResponse(request, { token: TOKEN, record: async (supporter) => void recorded.push(supporter) })
  return { status: response.status, recorded }
}

it('makes a one-off tip support the project for 30 days', async () => {
  expect(await deliver(payment())).toEqual({
    status: 200,
    recorded: [{ discordId: '123456789012345678', public: true, paidAt: Date.parse(PAID_AT), expiresAt: Date.parse(PAID_AT) + 30 * DAY }],
  })
})

it('makes a membership payment last 35 days, so a renewal lands before it ends', async () => {
  const { recorded } = await deliver(payment({ type: 'Subscription', is_subscription_payment: true, is_public: false }))
  expect(recorded).toEqual([
    { discordId: '123456789012345678', public: false, paidAt: Date.parse(PAID_AT), expiresAt: Date.parse(PAID_AT) + 35 * DAY },
  ])
})

it('refuses a payment that does not carry the verification token', async () => {
  expect(await deliver(payment({ verification_token: 'guess' }))).toEqual({ status: 401, recorded: [] })
})

it.each([
  ['a shop order', { type: 'Shop Order' }],
  ['a payment from someone who never connected Discord on Ko-fi', { discord_userid: '' }],
  ['a payment without a Discord field', { discord_userid: null }],
])('acknowledges %s without making a supporter, so Ko-fi stops retrying', async (_, overrides) => {
  expect(await deliver(payment(overrides))).toEqual({ status: 200, recorded: [] })
})

it('refuses an oversized body before reading the token out of it', async () => {
  const request = new Request('https://praetorium.gg/api/kofi', {
    method: 'POST',
    body: new URLSearchParams({ data: JSON.stringify({ verification_token: TOKEN, padding: 'x'.repeat(100_000) }) }),
  })
  expect(await deliver(request)).toEqual({ status: 413, recorded: [] })
})

it('rejects a body that is not a Ko-fi payment', async () => {
  const request = new Request('https://praetorium.gg/api/kofi', { method: 'POST', body: new URLSearchParams({ data: '{' }) })
  expect(await deliver(request)).toEqual({ status: 400, recorded: [] })
})

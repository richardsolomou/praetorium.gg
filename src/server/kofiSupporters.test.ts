import { expect, it } from 'vitest'
import { kofiWebhookResponse, type KofiDelivery, type KofiSupporter } from './kofiSupporters'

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
  const reported: KofiDelivery[] = []
  const response = await kofiWebhookResponse(request, {
    token: TOKEN,
    record: async (supporter) => void recorded.push(supporter),
    report: (delivery) => void reported.push(delivery),
  })
  return { status: response.status, recorded, reported }
}

it.each(['Donation', 'Tip', 'Something New'])('makes a one-off payment Ko-fi calls %s support the project for 30 days', async (type) => {
  expect(await deliver(payment({ type }))).toEqual({
    status: 200,
    recorded: [{ discordId: '123456789012345678', public: true, paidAt: Date.parse(PAID_AT), expiresAt: Date.parse(PAID_AT) + 30 * DAY }],
    reported: [{ outcome: 'stored', type, public: true }],
  })
})

it('makes a membership payment last 35 days, so a renewal lands before it ends', async () => {
  const { recorded, reported } = await deliver(payment({ type: 'Subscription', is_subscription_payment: true, is_public: false }))
  expect(recorded).toEqual([
    { discordId: '123456789012345678', public: false, paidAt: Date.parse(PAID_AT), expiresAt: Date.parse(PAID_AT) + 35 * DAY },
  ])
  expect(reported).toEqual([{ outcome: 'stored', type: 'Subscription', public: false }])
})

it('refuses a payment that does not carry the verification token, and keeps nothing it said', async () => {
  expect(await deliver(payment({ verification_token: 'guess' }))).toEqual({
    status: 401,
    recorded: [],
    reported: [{ outcome: 'refused_token' }],
  })
})

it.each([
  ['a shop order', { type: 'Shop Order' }, { outcome: 'not_support', type: 'Shop Order' }],
  ['a commission', { type: 'Commission' }, { outcome: 'not_support', type: 'Commission' }],
  [
    'a purchase under a new name',
    { type: 'Sale', shop_items: [{ direct_link_code: 'a1b2', quantity: 1 }] },
    { outcome: 'not_support', type: 'Sale' },
  ],
  ['a payment from someone who never connected Discord on Ko-fi', { discord_userid: '' }, { outcome: 'no_discord', type: 'Donation' }],
  ['a payment without a Discord field', { discord_userid: null }, { outcome: 'no_discord', type: 'Donation' }],
  ['a type that carries an ID', { type: 'Tip 123456', discord_userid: null }, { outcome: 'no_discord', type: 'Tip' }],
])('acknowledges %s without making a supporter, so Ko-fi stops retrying', async (_, overrides, delivery) => {
  expect(await deliver(payment(overrides))).toEqual({ status: 200, recorded: [], reported: [delivery] })
})

it('reports a payment it could not store, and fails so Ko-fi sends it again', async () => {
  const reported: KofiDelivery[] = []
  const response = kofiWebhookResponse(payment(), {
    token: TOKEN,
    record: async () => Promise.reject(new Error('database down')),
    report: (delivery) => void reported.push(delivery),
  })
  await expect(response).rejects.toThrow('database down')
  expect(reported).toEqual([{ outcome: 'store_failed', type: 'Donation' }])
})

it('refuses an oversized body before reading the token out of it', async () => {
  const request = new Request('https://praetorium.gg/api/kofi', {
    method: 'POST',
    body: new URLSearchParams({ data: JSON.stringify({ verification_token: TOKEN, padding: 'x'.repeat(100_000) }) }),
  })
  expect(await deliver(request)).toEqual({ status: 413, recorded: [], reported: [{ outcome: 'unreadable', reason: 'too_large' }] })
})

it.each([
  ['no data field', new URLSearchParams({ other: '{}' }), 'no_data'],
  ['broken JSON', new URLSearchParams({ data: '{' }), 'not_json'],
  ['JSON that is not a payment', new URLSearchParams({ data: '{}' }), 'not_a_payment'],
])('rejects a body with %s', async (_, body, reason) => {
  const request = new Request('https://praetorium.gg/api/kofi', { method: 'POST', body })
  expect(await deliver(request)).toEqual({ status: 400, recorded: [], reported: [{ outcome: 'unreadable', reason }] })
})

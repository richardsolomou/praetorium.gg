import { generateKeyPairSync, sign } from 'node:crypto'
import { expect, it, vi } from 'vitest'

vi.mock('./app', () => ({ app: () => ({ sync: () => ({ status: 'working' }) }) }))

import { discordInteractionResponse, discordRulesKey, type DiscordEvent } from './discordInteractions'

const NOW = Date.parse('2026-12-24T12:00:00Z')
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const shownKey = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('hex')
const key = discordRulesKey({ DISCORD_RULES_PUBLIC_KEY: shownKey })!

type Signing = { sent?: string; signedAt?: number; signer?: typeof privateKey }

async function deliver(payload: unknown, { sent, signedAt = NOW, signer = privateKey }: Signing = {}) {
  const body = JSON.stringify(payload)
  const timestamp = String(signedAt / 1000)
  const events: DiscordEvent[] = []
  const request = new Request('https://praetorium.gg/api/discord/interactions', {
    method: 'POST',
    headers: {
      'x-signature-ed25519': sign(null, Buffer.from(timestamp + body), signer).toString('hex'),
      'x-signature-timestamp': timestamp,
    },
    body: sent ?? body,
  })
  const response = await discordInteractionResponse(request, { key, capture: (event) => void events.push(event), now: () => NOW })
  const text = await response.text()
  return { status: response.status, answer: text ? (JSON.parse(text) as { type: number; data: Record<string, unknown> }) : null, events }
}

const command = (name: string, options: Record<string, string | number>, person: string, server = `${person}-server`) => ({
  type: 2,
  guild_id: server,
  member: { user: { id: person } },
  authorizing_integration_owners: { 0: server },
  data: { name, options: Object.entries(options).map(([option, value]) => ({ name: option, value })) },
})

it('answers the signed ping Discord sends when the address is saved', async () => {
  expect(await deliver({ type: 1 })).toMatchObject({ status: 200, answer: { type: 1 } })
})

it.each<[string, Signing]>([
  ['whose bytes changed after signing, though they say the same', { sent: '{ "type": 1 }' }],
  ['signed by another application', { signer: generateKeyPairSync('ed25519').privateKey }],
  ['signed longer ago than a replay may be', { signedAt: NOW - 301_000 }],
  ['signed for a later time', { signedAt: NOW + 301_000 }],
])('answers 401 to a request %s', async (_name, signing) => {
  expect(await deliver({ type: 1 }, signing)).toMatchObject({ status: 401, answer: null })
})

it.each<[string, Record<string, string>]>([
  ['with no signature', {}],
  ['with a signature that is not one', { 'x-signature-ed25519': 'zz', 'x-signature-timestamp': String(NOW / 1000) }],
])('answers 401 to a request %s, as Discord sends to test the address', async (_name, headers) => {
  const request = new Request('https://praetorium.gg/api/discord/interactions', { method: 'POST', headers, body: '{"type":1}' })
  expect((await discordInteractionResponse(request, { key, capture: () => undefined, now: () => NOW })).status).toBe(401)
})

it('refuses a body larger than any interaction', async () => {
  expect((await deliver({ type: 1, padding: 'x'.repeat(65_536) })).status).toBe(413)
})

it('posts a roll to the channel, with nothing in it able to notify anyone', async () => {
  const { answer, events } = await deliver(command('roll', { dice: '3d6+2', target: 2 }, 'roller'))
  expect(answer).toEqual({
    type: 4,
    data: {
      embeds: [{ title: '3D6+2', description: expect.stringMatching(/^(?:\*\*[1-6]\*\* ){3}\+ 2\nTotal \d+\n[0-3] of 3 rolled 2\+$/) }],
      allowed_mentions: { parse: [] },
    },
  })
  // The event says which command ran and how it went: no person, no server, nothing typed.
  expect(events).toEqual([{ command: 'roll', outcome: 'answered', install: 'server', duration_ms: expect.any(Number) }])
})

it('counts each face of a roll too long to list, up to 100 dice', async () => {
  const { answer } = await deliver(command('roll', { dice: '100d6', target: 4 }, 'horde'))
  const { description } = (answer!.data.embeds as { description: string }[])[0]!
  const faces = [...description.matchAll(/\*\*([1-6])\*\* × (\d+)/g)].map(([, face, count]) => ({
    face: Number(face),
    count: Number(count),
  }))
  const counted = (from: number) => faces.reduce((sum, { face, count }) => sum + (face >= from ? count : 0), 0)
  expect(faces.map(({ face }) => face)).toEqual([6, 5, 4, 3, 2, 1])
  expect(counted(1)).toBe(100)
  expect(description).toContain(`Total ${faces.reduce((sum, { face, count }) => sum + face * count, 0)}\n${counted(4)} of 100 rolled 4+`)
})

it.each([
  ['a dice expression it cannot roll', command('roll', { dice: '@everyone 99d100' }, 'typist'), 'invalid'],
  ['more dice than it rolls', command('roll', { dice: '101D6' }, 'greedy'), 'invalid'],
  ['a lookup while the reference loads', command('unit', { name: '@everyone' }, 'early'), 'unavailable'],
])('tells only the asker about %s, without repeating what they typed', async (_name, interaction, outcome) => {
  const { answer, events } = await deliver(interaction)
  expect(answer?.data).toMatchObject({ flags: 64 })
  expect(JSON.stringify(answer)).not.toContain('everyone')
  expect(events).toMatchObject([{ outcome }])
})

it('stops answering one person past 20 commands a minute, and still answers the rest of their server', async () => {
  const outcomes: unknown[] = []
  for (let at = 0; at < 21; at++) outcomes.push((await deliver(command('roll', { dice: 'D6' }, 'keen', 'table'))).events[0]?.outcome)
  expect(outcomes).toEqual([...Array.from({ length: 20 }, () => 'answered'), 'limited'])
  expect((await deliver(command('roll', { dice: 'D6' }, 'patient', 'table'))).events[0]?.outcome).toBe('answered')
})

it('has no key where none is set or the value is not one, so the address does not exist there', () => {
  expect([discordRulesKey({}), discordRulesKey({ DISCORD_RULES_PUBLIC_KEY: shownKey.slice(2) })]).toEqual([null, null])
})

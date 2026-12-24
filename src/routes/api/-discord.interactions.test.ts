import { generateKeyPairSync, sign } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { Route } from './discord.interactions'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
afterEach(() => vi.unstubAllEnvs())

async function ping() {
  const handlers = Route.options.server?.handlers
  if (!handlers || typeof handlers === 'function' || typeof handlers.POST !== 'function') throw new Error('Missing interactions handler')
  const [body, timestamp] = ['{"type":1}', String(Math.floor(Date.now() / 1000))]
  const headers = {
    'x-signature-ed25519': sign(null, Buffer.from(timestamp + body), privateKey).toString('hex'),
    'x-signature-timestamp': timestamp,
  }
  const request = new Request('https://praetorium.gg/api/discord/interactions', { method: 'POST', headers, body })
  return ((await handlers.POST({ request } as never)) as Response).status
}

it('answers Discord only where the bot has a key', async () => {
  vi.stubEnv('DISCORD_RULES_PUBLIC_KEY', '')
  expect(await ping()).toBe(404)
  vi.stubEnv('DISCORD_RULES_PUBLIC_KEY', Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('hex'))
  expect(await ping()).toBe(200)
})

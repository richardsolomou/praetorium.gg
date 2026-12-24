import { expect, it } from 'vitest'
import { registerDiscordCommands } from './registerDiscordCommands'

const applicationId = '123456789012345678'
const clientSecret = 'client-secret'

it('replaces the application’s commands with the token its own credentials get', async () => {
  const sent: { url: string; method: string | undefined; authorization: string | null }[] = []
  const names = await registerDiscordCommands({
    applicationId,
    clientSecret,
    request: async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString()
      sent.push({ url, method: init?.method, authorization: new Headers(init?.headers).get('authorization') })
      return url.endsWith('/oauth2/token') ? Response.json({ access_token: 'token' }) : Response.json([{ name: 'unit' }])
    },
  })
  expect(names).toEqual(['unit'])
  expect(sent.at(-1)).toEqual({
    url: `https://discord.com/api/v10/applications/${applicationId}/commands`,
    method: 'PUT',
    authorization: 'Bearer token',
  })
})

it.each([
  ['a refusal', () => Response.json({ error: `bad ${clientSecret}` }, { status: 401 }), 'Discord answered HTTP 401'],
  ['an answer that is not JSON', () => new Response(clientSecret), 'Discord’s answer was not JSON'],
])('names the step of %s, never the secret or what Discord wrote', async (_name, answer, reason) => {
  const refusal = registerDiscordCommands({ applicationId, clientSecret, request: async () => answer() })
  await expect(refusal).rejects.toThrow(new Error(`Signing in as the application failed: ${reason}`))
})

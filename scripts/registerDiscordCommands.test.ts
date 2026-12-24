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

it('names the step and status of a refusal, never the secret or what Discord wrote', async () => {
  const refusal = registerDiscordCommands({
    applicationId,
    clientSecret,
    request: async () => Response.json({ error: `bad ${clientSecret}` }, { status: 401 }),
  })
  await expect(refusal).rejects.toThrow(/^Signing in as the application failed: Discord answered HTTP 401$/)
})

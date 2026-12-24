import { parseArgs } from 'node:util'
import { z } from 'zod'
import { DISCORD_COMMANDS } from '../src/contracts/discordCommands.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { requiredEnv } from './lib/requiredEnv.ts'

const DISCORD_API = 'https://discord.com/api/v10'

type Options = { applicationId: string; clientSecret: string; request?: typeof fetch }

/**
 * Replaces the rules bot's slash commands with `DISCORD_COMMANDS`, everywhere it is installed. The application's own client
 * credentials allow that, so the bot needs no bot token. Discord's answers can hold the token or the secret, so a failure
 * names only the step and the status.
 */
export async function registerDiscordCommands({ applicationId, clientSecret, request = fetch }: Options) {
  if (!/^\d{17,20}$/.test(applicationId)) throw new Error('DISCORD_RULES_APPLICATION_ID must be the application’s numeric ID')
  const send = async (step: string, path: string, init: RequestInit) => {
    const response = await request(`${DISCORD_API}${path}`, { ...init, signal: AbortSignal.timeout(30_000), redirect: 'error' }).catch(
      () => null,
    )
    if (!response?.ok) throw new Error(`${step} failed: Discord answered ${response ? `HTTP ${response.status}` : 'nothing'}`)
    return response.json().catch(() => {
      throw new Error(`${step} failed: Discord’s answer was not JSON`)
    })
  }
  const granted = await send('Signing in as the application', '/oauth2/token', {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${applicationId}:${clientSecret}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'applications.commands.update' }),
  })
  const { access_token: token } = z.object({ access_token: z.string().min(1) }).parse(granted)
  const registered = await send('Registering the commands', `/applications/${applicationId}/commands`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(DISCORD_COMMANDS),
  })
  return z
    .array(z.object({ name: z.string() }))
    .parse(registered)
    .map(({ name }) => name)
}

if (isEntryPoint(import.meta.url)) {
  const { values } = parseArgs({ options: { apply: { type: 'boolean', default: false } } })
  if (values.apply) {
    const names = await registerDiscordCommands({
      applicationId: requiredEnv('DISCORD_RULES_APPLICATION_ID'),
      clientSecret: requiredEnv('DISCORD_RULES_CLIENT_SECRET'),
    })
    console.log(`Discord now offers: ${names.map((name) => `/${name}`).join(', ')}`)
  } else {
    console.log(JSON.stringify(DISCORD_COMMANDS, null, 2))
    console.log('Nothing sent. Run again with --apply to replace the bot’s commands with these.')
  }
}

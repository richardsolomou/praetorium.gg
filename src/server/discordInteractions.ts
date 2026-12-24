import { createPublicKey, randomUUID, verify, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { DISCORD_COMMAND_NAMES } from '../contracts/discordCommands'
import { boundedBody } from './boundedBody'
import { discordAnswer, discordChoices, type DiscordAnswer, type DiscordOptions, type DiscordOutcome } from './discordAnswers'
import { publicOrigin } from './origins'
import { fixedWindowLimit } from './rateLimit'
import { reportServerFailure } from './serverTelemetry'

/** An interaction is a few kilobytes: the member, the command and its options. */
const BODY_LIMIT = 64 * 1024
/** How far a signed request's time may be from now, so a captured one cannot be sent again later. */
const SIGNED_WITHIN_MS = 5 * 60_000

// Discord's interaction and callback types, as its API numbers them.
const PING = 1
const COMMAND = 2
const AUTOCOMPLETE = 4
const PONG = 1
const MESSAGE = 4
const CHOICES = 8
/** A message only whoever ran the command sees. */
const EPHEMERAL = 1 << 6

const id = z.string().max(30)
const interactionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(PING) }),
  z.object({
    type: z.union([z.literal(COMMAND), z.literal(AUTOCOMPLETE)]),
    guild_id: id.optional(),
    member: z.object({ user: z.object({ id }) }).optional(),
    user: z.object({ id }).optional(),
    /** Who added the bot, by install: `0` for the server, `1` for the account. */
    authorizing_integration_owners: z.record(z.string(), z.unknown()).optional(),
    data: z.object({
      name: z.enum(DISCORD_COMMAND_NAMES),
      options: z
        .array(z.object({ name: z.string().max(32), value: z.union([z.string().max(6000), z.number()]), focused: z.boolean().optional() }))
        .max(25)
        .default([]),
    }),
  }),
])
type CommandInteraction = Extract<z.infer<typeof interactionSchema>, { data: unknown }>

/**
 * The rules bot's public key, as the Discord developer portal shows it, or null where none is set or it is not one. The bot
 * holds no secret: Discord proves itself with a signature, and every answer is the response to its request.
 */
export function discordRulesKey(environment: Record<string, string | undefined> = process.env): KeyObject | null {
  const key = environment.DISCORD_RULES_PUBLIC_KEY?.trim() ?? ''
  if (!/^[0-9a-f]{64}$/i.test(key)) return null
  return createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(key, 'hex').toString('base64url') } })
}

/** Whether Discord signed exactly these bytes, recently. */
function signedByDiscord(request: Request, body: Buffer, key: KeyObject, now: number) {
  const signature = request.headers.get('x-signature-ed25519') ?? ''
  const timestamp = request.headers.get('x-signature-timestamp') ?? ''
  if (!/^[0-9a-f]{128}$/i.test(signature) || !/^\d{1,12}$/.test(timestamp)) return false
  if (Math.abs(now - Number(timestamp) * 1000) > SIGNED_WITHIN_MS) return false
  return verify(null, Buffer.concat([Buffer.from(timestamp), body]), key, Buffer.from(signature, 'hex'))
}

// Every request arrives from Discord, so an address says nothing: a person and a server are limited by their Discord ids,
// which stay in this process's memory. Completing a name asks once per keystroke, so it counts apart from the commands.
const limits = {
  [COMMAND]: { user: fixedWindowLimit('too many commands', 20), guild: fixedWindowLimit('too many commands', 120) },
  [AUTOCOMPLETE]: { user: fixedWindowLimit('too many completions', 120), guild: fixedWindowLimit('too many completions', 600) },
}

/** Whether this person or server is past its limit. Someone past their own no longer uses up their server's. */
function limited({ type, guild_id: guild, member, user }: CommandInteraction) {
  const person = member?.user.id ?? user?.id ?? 'unknown'
  return Boolean(limits[type].user(person) ?? (guild ? limits[type].guild(guild) : null))
}

export type DiscordEvent = { command: string; outcome: DiscordOutcome | 'limited'; install: 'server' | 'account'; duration_ms: number }
type Deps = { key: KeyObject; capture: (event: DiscordEvent) => void; now?: () => number }

const reply = (body: unknown) => Response.json(body, { headers: { 'cache-control': 'no-store' } })
const refused = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

/** An answer as Discord posts it: to the channel when it is one, else to whoever asked. No text in it can notify anyone. */
const message = (answer: DiscordAnswer) => ({
  type: MESSAGE,
  data: {
    ...('embed' in answer ? { embeds: [answer.embed] } : { content: answer.text }),
    ...(answer.outcome === 'answered' ? {} : { flags: EPHEMERAL }),
    allowed_mentions: { parse: [] },
  },
})

/**
 * Answers Discord's interaction webhook. Discord sends unsigned and wrongly signed requests on purpose and drops an endpoint
 * that accepts one or answers it with anything but a 401, so nothing is limited before the signature is checked.
 */
export async function discordInteractionResponse(request: Request, { key, capture, now = Date.now }: Deps): Promise<Response> {
  const body = await boundedBody(request, BODY_LIMIT)
  if (!body) return refused(413)
  if (!signedByDiscord(request, body, key, now())) return refused(401)
  let json: unknown
  try {
    json = JSON.parse(body.toString('utf8'))
  } catch {
    return refused(400)
  }
  const parsed = interactionSchema.safeParse(json)
  if (!parsed.success) return refused(400)
  if (parsed.data.type === PING) return reply({ type: PONG })
  return parsed.data.type === AUTOCOMPLETE
    ? reply({ type: CHOICES, data: { choices: await completed(parsed.data) } })
    : reply(message(await commanded(parsed.data, publicOrigin(request), capture)))
}

async function completed(interaction: CommandInteraction) {
  const { name, options } = interaction.data
  const typed = options.find((option) => option.focused)?.value
  if (typed === undefined || limited(interaction)) return []
  return discordChoices(name, String(typed)).catch((error: unknown) => {
    reportServerFailure({ event: 'discord_completion_failed', error })
    return []
  })
}

async function commanded(interaction: CommandInteraction, origin: string, capture: Deps['capture']): Promise<DiscordAnswer> {
  const { name, options } = interaction.data
  const startedAt = performance.now()
  const done = (answer: DiscordAnswer, outcome: DiscordEvent['outcome'] = answer.outcome) => {
    const install = interaction.authorizing_integration_owners?.['0'] === undefined ? 'account' : 'server'
    capture({ command: name, outcome, install, duration_ms: Math.round(performance.now() - startedAt) })
    return answer
  }
  if (limited(interaction)) return done({ outcome: 'unavailable', text: 'That’s a lot of lookups. Try again in a minute.' }, 'limited')
  try {
    const values: DiscordOptions = Object.fromEntries(options.map((option) => [option.name, option.value]))
    return done(await discordAnswer(name, values, origin))
  } catch (error) {
    reportServerFailure({ event: 'discord_command_failed', error })
    return done({ outcome: 'unavailable', text: 'Praetorium couldn’t answer that. Try again in a minute.' })
  }
}

/** One command's event: which command and how it went, with no person, server or anything they typed. */
export const discordCommandEvent = (event: DiscordEvent) => ({
  distinctId: randomUUID(),
  event: 'discord_command_answered',
  properties: { ...event, $process_person_profile: false, $geoip_disable: true },
})

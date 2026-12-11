import { z } from 'zod'
import { saveRosterSchema } from '../contracts/schemas'
import { idSchema, rosterPickSchema, vsPickSchema } from '../core/commands'
import { ROSTER_PICKS_MAX } from '../core/roster'
import { remember } from '../core/collections'
import { patchedPicks } from '../core/rosterPatch'
import { toolError } from './agentTools'
import { app } from './app'
import { configuredOrigin, loopback } from './origins'

/**
 * Who may read their own private rosters by id: the signed-in player when their grant includes reading their
 * account, otherwise nobody. It is asked only once a roster turns out to be neither public nor unlisted.
 */
export type PrivateRosterReader = () => Promise<string | null>
export const NO_PRIVATE_READER: PrivateRosterReader = async () => null

/** The tools that read a caller's own private roster by id, and the grant they read it under. */
export const ROSTER_READ_SCOPES = { check_roster: 'mcp:read', grade_roster: 'mcp:read', compare_rosters: 'mcp:read' } as const

const LEGACY_PICK_FIELDS = ['models', 'choices', 'spreads', 'toggles'] as const

/**
 * A pick as an agent sends it. A field the pick doesn't hold is refused by name rather than stripped, and so is a pick
 * that sends `vs` with any of the fields it stands for, which pricing would ignore: either way a save would report
 * success and the reader would show a Warlord, Enhancement or wargear the agent never sees go missing.
 */
const agentPickFields = rosterPickSchema
  .extend({
    vs: vsPickSchema
      .strict()
      .optional()
      .describe(rosterPickSchema.shape.vs.description ?? ''),
    // get_my_roster serves a translation beside a pick saved before VS Data defined its unit; no save keeps it.
    translatedVs: vsPickSchema
      .optional()
      .describe('A translation get_my_roster served beside this pick; pass it back as read, never set it.'),
  })
  .strict()

type AgentPick = z.output<typeof agentPickFields>

function vsAlone(pick: AgentPick, context: z.RefinementCtx) {
  const beside = pick.vs ? LEGACY_PICK_FIELDS.filter((field) => pick[field] !== undefined) : []
  if (beside.length)
    context.addIssue({
      code: 'custom',
      path: [beside[0]!],
      message: `A pick with vs leaves out ${beside.join(', ')}: set its models in vs.models, its wargear in vs.options, its Enhancement in vs.enhancement and the Warlord in vs.warlord.`,
    })
}

const withoutServed = <T extends AgentPick>({ translatedVs: _served, ...pick }: T) => pick

/** A roster as an agent sends it: the save shape, with each pick checked as `agentPickFields` says. */
export const agentRosterSchema = saveRosterSchema.safeExtend({
  picks: z
    .array(agentPickFields.superRefine(vsAlone).transform(withoutServed))
    .max(ROSTER_PICKS_MAX)
    .describe(saveRosterSchema.shape.picks.description ?? ''),
})

/** A list as a roster tool takes it: a saved roster's id or link, or the roster itself. */
export const rosterSourceSchema = (roster: string) =>
  z
    .union([
      z.string().min(1).max(2_000).describe('A saved roster id or link, such as https://praetorium.gg/rosters/<id>.'),
      agentRosterSchema.describe(roster),
    ])
    .describe(
      `${roster} Or a saved roster's id or praetorium.gg link: a public or unlisted roster, or one of the player's own when connected over MCP with read access; elsewhere pass the roster get_my_roster returns.`,
    )

// A patch's picks index the roster's picks and the added ones before removal, which can pass 99 while the patched
// roster, checked once renumbered, keeps to 100 picks.
const patchPosition = z.int().min(0).max(199)
const patchPickSchema = agentPickFields
  .extend({
    attachedTo: patchPosition.optional().describe(rosterPickSchema.shape.attachedTo.description ?? ''),
    embarkedIn: patchPosition.optional().describe(rosterPickSchema.shape.embarkedIn.description ?? ''),
  })
  .superRefine(vsAlone)
  .transform(withoutServed)

export const rosterPatchSchema = z
  .object({
    remove: z
      .array(z.int().min(1).max(100))
      .max(100)
      .optional()
      .describe('Entries to take out, numbered from 1 as check_roster numbers them.'),
    replace: z
      .array(z.object({ entry: z.int().min(1).max(100), pick: patchPickSchema }))
      .max(100)
      .optional()
      .describe(
        'Entries to swap for a new pick, numbered from 1; the pick replaces the entry whole, so repeat its attachedTo to keep it joined.',
      ),
    add: z.array(patchPickSchema).max(100).optional().describe('Picks to add after the last entry.'),
  })
  .describe(
    "Changes to try on the roster without saving them, applied in one step. Every pick's attachedTo and embarkedIn index the roster's picks followed by the added ones, before anything is removed; they are renumbered once removed entries close up, and a pick left joined to a removed entry is refused.",
  )

type Roster = z.output<typeof saveRosterSchema>
type Patch = z.output<typeof rosterPatchSchema>

// One answer for a roster that doesn't exist and one the caller may not read, so a private roster's existence never shows.
const NOT_FOUND =
  "No roster you can read has this id or link. Use a public or unlisted roster's id or link. For the player's own private roster, pass the roster get_my_roster returns, or its id when connected over MCP with read access."

// A roster's page or editor, or a link shared before rosters lived under /rosters.
const ROSTER_PATH = /^\/(?:rosters\/([^/]+)(?:\/edit)?|r\/([^/]+))\/?$/

/** Praetorium's own addresses: the site, its previews, this deployment's `APP_URL`, and a local server. */
function isPraetoriumHost(hostname: string) {
  const configured = configuredOrigin()
  return (
    hostname === 'praetorium.gg' ||
    hostname.endsWith('.praetorium.gg') ||
    loopback(hostname) ||
    (configured !== undefined && hostname === new URL(configured).hostname)
  )
}

/** The roster id a link or bare id names, or null for a link that names no Praetorium roster. */
function rosterIdOf(reference: string) {
  // Only a reference with its scheme is a link: a saved id may hold anything else a link would. A pasted link can carry
  // spaces around it, which an id keeps.
  if (!/^https?:\/\//i.test(reference.trim())) return reference
  const link = URL.parse(reference.trim())
  const named = link && isPraetoriumHost(link.hostname) ? link.pathname.match(ROSTER_PATH) : null
  const path = named?.[1] ?? named?.[2]
  if (!path) return null
  try {
    return decodeURIComponent(path)
  } catch {
    return null
  }
}

// Ids are printable; a control character, which Postgres text can't hold, names no roster.
const isRosterId = (id: string) => idSchema.safeParse(id).success && !/\p{Cc}/u.test(id)

/** A saved roster anyone with its id may read, or the reader's own; null for any other id, so both answer alike. */
async function savedRoster(id: string, reader: PrivateRosterReader) {
  if (!isRosterId(id)) return null
  const { rosterService, sealedEventService } = app().service
  const shared = await rosterService.rosterAccess(id, null)
  if (shared) return shared.roster
  const readerId = await reader()
  return readerId ? sealedEventService.ownRoster(readerId, id) : null
}

type Read = { roster: Roster } | { refusal: ReturnType<typeof toolError> }

/** The roster a tool works on, the saved one read as if its JSON had been sent; or the refusal. */
export async function rosterOfSource(source: string | Roster, reader: PrivateRosterReader): Promise<Read> {
  if (typeof source !== 'string') return { roster: source }
  const id = rosterIdOf(source)
  if (id === null)
    return {
      refusal: toolError('validation', 'This link is not a Praetorium roster link; use one like https://praetorium.gg/rosters/<id>.'),
    }
  const saved = await savedRoster(id, reader)
  if (!saved) return { refusal: toolError('not_found', NOT_FOUND) }
  // Read as its JSON reads when pasted, so a roster grades the same whichever way it is passed.
  const read = saveRosterSchema.safeParse(saved)
  if (!read.success)
    return { refusal: toolError('refused', 'This saved roster can no longer be read as a roster; open it on Praetorium to fix it.') }
  return { roster: read.data }
}

/**
 * Each source's roster, a saved roster named by more than one read once, however each names it, so a roster compared
 * with a patched copy of itself starts from one save on both sides.
 */
export function rostersOfSources(sources: readonly (string | Roster)[], reader: PrivateRosterReader): Promise<Read[]> {
  const reads = new Map<string, Promise<Read>>()
  return Promise.all(
    sources.map((source) => {
      const id = typeof source === 'string' ? rosterIdOf(source) : null
      return id === null ? rosterOfSource(source, reader) : remember(reads, id, () => rosterOfSource(source, reader))
    }),
  )
}

/** A read roster with the patch applied in one step, or why it can't apply. */
export function patchedRoster(read: Read, patch: Patch | undefined): Read {
  if ('refusal' in read || !patch) return read
  const { roster } = read
  const patched = patchedPicks(roster.picks, patch)
  if ('refused' in patched) return { refusal: toolError('validation', patched.refused) }
  const parsed = saveRosterSchema.safeParse({ ...roster, picks: patched.picks })
  if (!parsed.success)
    return { refusal: toolError('validation', 'The patched roster is not one save_roster takes, such as one with more than 100 picks.') }
  return { roster: parsed.data }
}

/** The roster a tool works on, read and then patched. */
export const rosterFromSource = async (source: string | Roster, patch: Patch | undefined, reader: PrivateRosterReader) =>
  patchedRoster(await rosterOfSource(source, reader), patch)

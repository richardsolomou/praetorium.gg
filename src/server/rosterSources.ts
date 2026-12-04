import { z } from 'zod'
import { saveRosterSchema } from '../contracts/schemas'
import { idSchema, rosterPickSchema } from '../core/commands'
import { patchedPicks } from '../core/rosterPatch'
import { withHeldVs } from '../core/savedPicks'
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

/** A list as a roster tool takes it: a saved roster's id or link, or the roster itself. */
export const rosterSourceSchema = (roster: string) =>
  z
    .union([
      z.string().trim().min(1).max(2_000).describe('A saved roster id or link, such as https://praetorium.gg/rosters/<id>.'),
      saveRosterSchema.describe(roster),
    ])
    .describe(
      `${roster} Or a saved roster's id or praetorium.gg link: a public or unlisted roster, or one of the player's own when connected over MCP with read access; elsewhere pass the roster get_my_roster returns.`,
    )

export const rosterPatchSchema = z
  .object({
    remove: z
      .array(z.int().min(1).max(100))
      .max(100)
      .optional()
      .describe('Entries to take out, numbered from 1 as check_roster numbers them.'),
    replace: z
      .array(z.object({ entry: z.int().min(1).max(100), pick: rosterPickSchema }))
      .max(100)
      .optional()
      .describe(
        'Entries to swap for a new pick, numbered from 1; the pick replaces the entry whole, so repeat its attachedTo to keep it joined.',
      ),
    add: z.array(rosterPickSchema).max(100).optional().describe('Picks to add after the last entry.'),
  })
  .describe(
    "Changes to try on the roster without saving them, applied in one step. Every pick's attachedTo and embarkedIn index the roster's picks followed by the added ones, before anything is removed; they are renumbered once removed entries close up, and a pick left joined to a removed entry is refused.",
  )

type Roster = z.output<typeof saveRosterSchema>
type Patch = z.output<typeof rosterPatchSchema>

// One answer for a roster that doesn't exist and one the caller may not read, so a private roster's existence never shows.
const NOT_FOUND =
  "No roster you can read has this id or link. Use a public or unlisted roster's id or link. For the player's own private roster, pass the roster get_my_roster returns, or its id when connected over MCP with read access."

const ROSTER_PATH = /^\/rosters\/([^/]+)(?:\/edit)?\/?$/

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
  // A link copied from an address bar can leave out its scheme; an id can hold a slash but no host before it.
  const bare = !/^https?:\/\//i.test(reference)
  if (bare && !/^(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?\/rosters\//i.test(reference)) return reference
  const link = URL.parse(bare ? `https://${reference}` : reference)
  const path = link && isPraetoriumHost(link.hostname) ? link.pathname.match(ROSTER_PATH)?.[1] : undefined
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

/** The roster a tool works on, the saved one read as if its JSON had been sent, with the patch applied; or the refusal. */
export async function rosterFromSource(
  source: string | Roster,
  patch: Patch | undefined,
  reader: PrivateRosterReader,
): Promise<{ roster: Roster } | { refusal: ReturnType<typeof toolError> }> {
  let roster = source
  if (typeof roster === 'string') {
    const id = rosterIdOf(roster)
    if (id === null)
      return {
        refusal: toolError('validation', 'This link is not a Praetorium roster link; use one like https://praetorium.gg/rosters/<id>.'),
      }
    const saved = await savedRoster(id, reader)
    if (!saved) return { refusal: toolError('not_found', NOT_FOUND) }
    // Read as the builder shows it: a pick saved before VS Data keeps the translation it is served with.
    const read = saveRosterSchema.safeParse({ ...saved, picks: saved.picks.map(withHeldVs) })
    if (!read.success)
      return { refusal: toolError('refused', 'This saved roster can no longer be read as a roster; open it on Praetorium to fix it.') }
    roster = read.data
  }
  if (!patch) return { roster }
  const patched = patchedPicks(roster.picks, patch)
  if ('refused' in patched) return { refusal: toolError('validation', patched.refused) }
  const read = saveRosterSchema.safeParse({ ...roster, picks: patched.picks })
  if (!read.success)
    return { refusal: toolError('validation', 'The patched roster is not one save_roster takes, such as one with more than 100 picks.') }
  return { roster: read.data }
}

import { z } from 'zod'
import { saveRosterSchema } from '../contracts/schemas'
import { agentCustomUnitSchema, idSchema, rosterPickSchema, vsPickSchema } from '../core/commands'
import { ROSTER_PICKS_MAX } from '../core/roster'
import { isPatrolList } from '../core/combatPatrol'
import { remember } from '../core/collections'
import { patchedPicks } from '../core/rosterPatch'
import { withHeldVs } from '../core/savedPicks'
import { toolError } from './agentTools'
import { app } from './app'
import { datasheetName } from '../shared/vsDataNames'
import { staleRosterMessage } from '../core/rosterLock'
import { configuredOrigin, loopback } from './origins'

/**
 * Who may read their own private rosters by id: the signed-in player when their grant includes reading their
 * account, otherwise nobody. It is asked only once a roster turns out to be neither public nor unlisted.
 */
export type PrivateRosterReader = () => Promise<string | null>
export const NO_PRIVATE_READER: PrivateRosterReader = async () => null

/** The tools that read a caller's own private roster by id, and the grant they read it under. */
export const ROSTER_READ_SCOPES = {
  check_roster: 'mcp:read',
  compare_rosters: 'mcp:read',
  simulate_combat: 'mcp:read',
  simulate_focus_fire: 'mcp:read',
  optimize_loadout: 'mcp:read',
  compare_enhancements: 'mcp:read',
  compare_units: 'mcp:read',
} as const

/**
 * A pick as an agent sends it. A field the pick doesn't hold, its `custom` included, is refused by name rather than stripped, which would let a
 * save report success while the reader shows a Warlord, Enhancement or wargear the agent never sees go missing. Catalogue
 * fields beside `vs` stay allowed: the builder and the save keep a translated pick's own choices beside its `vs`, so
 * get_my_roster serves that shape, and pricing reads `vs` alone wherever it builds the unit.
 */
const agentPickFields = rosterPickSchema
  .extend({
    vs: vsPickSchema
      .strict()
      .optional()
      .describe(rosterPickSchema.shape.vs.description ?? ''),
    custom: agentCustomUnitSchema.optional().describe(rosterPickSchema.shape.custom.description ?? ''),
    // get_my_roster serves a translation beside a pick saved before VS Data defined its unit; no save keeps it.
    translatedVs: vsPickSchema
      .optional()
      .describe('A translation get_my_roster served beside this pick; pass it back as read, never set it.'),
  })
  .strict()

const withoutServed = <T extends z.output<typeof agentPickFields>>({ translatedVs: _served, ...pick }: T) => pick

const agentPicks = <T extends z.ZodType>(pick: T) =>
  z
    .array(pick)
    .max(ROSTER_PICKS_MAX)
    .describe(saveRosterSchema.shape.picks.description ?? '')

/** A roster as an agent sends it: the save shape, with each pick checked as `agentPickFields` says. */
export const agentRosterSchema = saveRosterSchema.safeExtend({ picks: agentPicks(agentPickFields.transform(withoutServed)) })

/** A roster as save_roster takes it: as `agentRosterSchema`, each pick keeping a served translation for the save to weigh. */
export const agentSavedRosterSchema = saveRosterSchema.safeExtend({ picks: agentPicks(agentPickFields) })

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
  .transform(withoutServed)

export const rosterPatchSchema = z
  .object({
    remove: z
      .array(z.int().min(1).max(100))
      .max(100)
      .optional()
      .describe('Entries to take out, numbered from 1 as check_roster numbers them, unlike the 0-based attachedTo and embarkedIn.'),
    replace: z
      .array(z.object({ entry: z.int().min(1).max(100), pick: patchPickSchema }))
      .max(100)
      .optional()
      .describe(
        'Entries to swap for a new pick, numbered from 1 as check_roster numbers them; the pick replaces the entry whole, so repeat its attachedTo, a 0-based index, to keep it joined.',
      ),
    add: z.array(patchPickSchema).max(100).optional().describe('Picks to add after the last entry.'),
    baseUpdatedAt: z
      .int()
      .min(0)
      .optional()
      .describe(
        "The saved roster's updatedAt as the read this patch is written against gave it: get_my_roster's roster.updatedAt, or check_roster's updatedAt for a roster passed by id or link. The patch is refused when the saved roster has changed since, as when the player edits it in the app, since its entry numbers may then name other units. A roster passed whole has no saved version: the patch applies to the picks as sent, and baseUpdatedAt is not checked.",
      ),
  })
  .describe(
    "Changes to try on the roster without saving them, applied in one step. remove and replace name entries numbered from 1, while every pick's attachedTo and embarkedIn are 0-based indexes, so entry 3 is index 2. They index the roster's picks followed by the added ones, before anything is removed; they are renumbered once removed entries close up, and a pick left joined to a removed entry is refused. The answer's patched names each entry removed or replaced, by its number and unit name before the patch: check it is the unit you meant.",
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
export function rosterIdOf(reference: string) {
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

/**
 * A roster a tool reads: a saved one's `updatedAt`, which a patch's `baseUpdatedAt` is checked against, and once patched
 * the entries the patch changed, as they were before it.
 */
type Read =
  | {
      roster: Roster
      updatedAt?: number
      changed?: { removed: ChangedEntry[]; replaced: ChangedEntry[] }
      /** The positions of the picks the caller wrote: every one of a roster passed whole, else those a patch added or replaced. */
      written: readonly number[]
    }
  | { refusal: ReturnType<typeof toolError> }
type ChangedEntry = { entry: number; pick: Roster['picks'][number] }

/**
 * How a saved roster is read. `held` reads each pick as the builder prices and fields it, the translation its reader
 * served standing in for the `vs` it lacks (`withHeldVs`); otherwise a served translation is dropped, as a pasted one is.
 */
type ReadOptions = { held?: boolean }

/** The roster a tool works on, the saved one read as if its JSON had been sent; or the refusal. */
export async function rosterOfSource(
  source: string | Roster,
  reader: PrivateRosterReader,
  { held = false }: ReadOptions = {},
): Promise<Read> {
  if (typeof source !== 'string') return { roster: source, written: source.picks.map((_, at) => at) }
  const id = rosterIdOf(source)
  if (id === null)
    return {
      refusal: toolError('validation', 'This link is not a Praetorium roster link; use one like https://praetorium.gg/rosters/<id>.'),
    }
  const saved = await savedRoster(id, reader)
  if (!saved) return { refusal: toolError('not_found', NOT_FOUND) }
  // Read as its JSON reads when pasted, so a roster reads the same whichever way it is passed.
  const read = saveRosterSchema.safeParse(held ? { ...saved, picks: saved.picks.map(withHeldVs) } : saved)
  if (!read.success)
    return { refusal: toolError('refused', 'This saved roster can no longer be read as a roster; open it on Praetorium to fix it.') }
  return { roster: read.data, ...(typeof saved.updatedAt === 'number' ? { updatedAt: saved.updatedAt } : {}), written: [] }
}

/**
 * Each source's roster, a saved roster named by more than one read once, however each names it, so a roster compared
 * with a patched copy of itself starts from one save on both sides.
 */
export function rostersOfSources(
  sources: readonly (string | Roster)[],
  reader: PrivateRosterReader,
  options: ReadOptions = {},
): Promise<Read[]> {
  const reads = new Map<string, Promise<Read>>()
  return Promise.all(
    sources.map((source) => {
      const id = typeof source === 'string' ? rosterIdOf(source) : null
      const read = () => rosterOfSource(source, reader, options)
      return id === null ? read() : remember(reads, id, read)
    }),
  )
}

/** Whether a read names a Combat Patrol, which the combat tools refuse, as its units have no datasheet to calculate from. */
export const readsPatrol = (read: Read) => 'roster' in read && isPatrolList(read.roster)

const STALE_PATCH = staleRosterMessage('patch', "the patch's entry numbers may name other units")

/**
 * A read roster with the patch applied in one step, or why it can't apply: a saved roster that changed since the
 * patch's `baseUpdatedAt` is refused, while a roster passed whole has no saved version to check.
 */
export function patchedRoster(read: Read, patch: Patch | undefined): Read {
  if ('refusal' in read || !patch) return read
  const { roster, updatedAt } = read
  if (patch.baseUpdatedAt !== undefined && updatedAt !== undefined && patch.baseUpdatedAt !== updatedAt)
    return { refusal: toolError('refused', STALE_PATCH) }
  const patched = patchedPicks(roster.picks, patch)
  if ('refused' in patched) return { refusal: toolError('validation', patched.refused) }
  const parsed = saveRosterSchema.safeParse({ ...roster, picks: patched.picks })
  if (!parsed.success)
    return { refusal: toolError('validation', 'The patched roster is not one save_roster takes, such as one with more than 100 picks.') }
  // patchedPicks refuses an entry past the roster's picks, so each names one of them.
  const changed = (entries: readonly number[]) => entries.map((entry) => ({ entry, pick: roster.picks[entry - 1]! }))
  // Where each replaced and added pick lands once removed entries close up, as `patchedPicks` places them.
  const removed = patch.remove ?? []
  const landed = (at: number) => at - removed.filter((entry) => entry - 1 < at).length
  const added = (patch.add ?? []).map((_, at) => roster.picks.length + at)
  const written = new Set([...read.written, ...(patch.replace ?? []).map((swap) => swap.entry - 1), ...added])
  return {
    roster: parsed.data,
    ...(updatedAt === undefined ? {} : { updatedAt }),
    written: [...written].filter((at) => !removed.includes(at + 1)).map(landed),
    changed: { removed: changed(patch.remove ?? []), replaced: changed((patch.replace ?? []).map((swap) => swap.entry)) },
  }
}

/**
 * The entries a patch removed and replaced, each by its number and its unit's name as the roster held them before the
 * patch, so an agent sees a patch written against another read of the list land on other units; none for an unpatched
 * read. A unit keeps its nickname beside its name, as two copies of a datasheet are told apart.
 */
export async function patchedEntries(read: Read) {
  if ('refusal' in read || !read.changed) return undefined
  const { catalogueId } = read.roster
  const loaded = await app().catalogueFor(catalogueId)
  const named = ({ entry, pick }: ChangedEntry) => ({
    entry,
    name: (loaded && datasheetName(loaded, catalogueId, pick.entryId)) ?? pick.entryId,
    ...(pick.nickname ? { nickname: pick.nickname } : {}),
  })
  return { removed: read.changed.removed.map(named), replaced: read.changed.replaced.map(named) }
}

/** What a tool's answer says of the roster it read: a saved roster's `updatedAt`, and the entries its patch changed. */
export async function rosterReadFacts(read: Read) {
  if ('refusal' in read) return {}
  const patched = await patchedEntries(read)
  return { ...(read.updatedAt === undefined ? {} : { updatedAt: read.updatedAt }), ...(patched ? { patched } : {}) }
}

/** The roster a tool works on, read and then patched. */
export const rosterFromSource = async (source: string | Roster, patch: Patch | undefined, reader: PrivateRosterReader) =>
  patchedRoster(await rosterOfSource(source, reader), patch)

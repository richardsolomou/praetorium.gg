import { z } from 'zod'
import { editionFamilyId } from './catalogueEdition'
import { fnv1a64 } from './fnv1a64'
import type { RosterPick } from './roster'
import { canonicalJson } from './text'

/**
 * The BSData catalogue's last build of a pick VS Data can't take over, read only while the pick can't be built and still
 * holds what this was built from (`servedFrozenPick`); nothing writes new ones, a save keeps it, and an edit leaves it
 * stale.
 */
export type FrozenPick = z.infer<typeof frozenPickSchema>

const label = z.string().min(1).max(200)
export const frozenPickSchema = z.object({
  /** `frozenPickKey` of the pick it was built from. */
  key: z.string().regex(/^[0-9a-f]{16}$/),
  rulesVersion: z.string().min(1).max(64),
  capturedAt: z.number().int().nonnegative(),
  name: label,
  points: z.number().int().min(0).max(100_000),
  models: z.number().int().min(0).max(200),
  wargear: z.array(z.object({ name: label, count: z.number().int().min(1).max(200) })).max(100),
  enhancements: z.array(label).max(10),
  upgrades: z.array(label).max(10),
  /** None where the pick was legal. */
  errors: z.array(z.string().min(1).max(500)).max(20),
  /** The simulator's read of it (`savedPickGate`'s), as JSON; null where it fielded none. */
  combat: z.string().max(20_000).nullable(),
})

/**
 * Hashes only what decides how a pick builds, with spellings that build alike keyed alike and the allied book without its
 * rules version, which a move rewrites; read it on the pick as `rosterFromRow` gives it.
 */
export function frozenPickKey(pick: RosterPick) {
  const toggles = Object.fromEntries(Object.entries(pick.toggles ?? {}).filter(([, on]) => on))
  const filled = <T extends object>(value: T | undefined) => (value && Object.keys(value).length ? value : null)
  return fnv1a64(
    canonicalJson({
      entryId: pick.entryId,
      catalogueId: pick.catalogueId ? editionFamilyId(pick.catalogueId) : null,
      models: pick.models ?? null,
      choices: filled(pick.choices),
      spreads: filled(pick.spreads),
      toggles: filled(toggles),
      floor: pick.floor ?? null,
    }),
  )
}

/** A VS pick, or one served a translation, builds from VS Data and takes none. */
export const servedFrozenPick = (pick: RosterPick): FrozenPick | undefined =>
  pick.frozen && !pick.vs && !pick.translatedVs && pick.frozen.key === frozenPickKey(pick) ? pick.frozen : undefined

/** Whatever record a pick brings is dropped for the one `held` stores for its build. */
export function withHeldRecords<T extends RosterPick>(picks: readonly T[], held: readonly RosterPick[]): T[] {
  const issued = new Map<string, FrozenPick>()
  for (const pick of held) if (pick.frozen && !issued.has(pick.frozen.key)) issued.set(pick.frozen.key, pick.frozen)
  return picks.map((pick) => {
    if (pick.vs) return pick
    const { frozen: _frozen, ...rest } = pick
    const frozen = issued.get(frozenPickKey(pick))
    return (frozen ? { ...rest, frozen } : rest) as T
  })
}

/**
 * Runs at the moment of writing, so a record captured after the server read the roster is never overwritten; every argument
 * is JSON, and `stored` the picks whose records the write keeps, as the list's and a version's being restored.
 */
export function picksHoldingRecords(picks: string, ...stored: string[]) {
  if (!picks.includes('"frozen"') && stored.every((held) => !held.includes('"frozen"'))) return picks
  const held = stored.flatMap((list) => JSON.parse(list) as RosterPick[])
  return JSON.stringify(withHeldRecords(JSON.parse(picks) as RosterPick[], held))
}

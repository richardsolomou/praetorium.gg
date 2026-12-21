import { z } from 'zod'
import { editionFamilyId } from './catalogueEdition'
import { fnv1a64 } from './fnv1a64'
import type { RosterPick } from './roster'
import { canonicalJson } from './text'

/**
 * A saved pick as the BSData catalogue last built it, kept on the stored pick by `scripts/freezeSavedPicks.ts` before the
 * catalogue goes, for a pick VS Data can't take over (`scripts/translateSavedPicks.ts`): what it is called, costs, fields
 * and carries, what the list's checks said of it, and what the simulator read of it. A reader takes it only where it can
 * no longer build the pick and the pick still holds what it was built from (`servedFrozenPick`), and reads the pick as
 * one to reselect. Nothing but that script writes one: a save keeps it as stored, and an edit leaves it stale.
 */
export type FrozenPick = z.infer<typeof frozenPickSchema>

const label = z.string().min(1).max(200)
export const frozenPickSchema = z.object({
  /** `frozenPickKey` of the pick it was built from. */
  key: z.string().regex(/^[0-9a-f]{16}$/),
  /** The rules version that built it. */
  rulesVersion: z.string().min(1).max(64),
  capturedAt: z.number().int().nonnegative(),
  name: label,
  points: z.number().int().min(0).max(100_000),
  models: z.number().int().min(0).max(200),
  wargear: z.array(z.object({ name: label, count: z.number().int().min(1).max(200) })).max(100),
  enhancements: z.array(label).max(10),
  upgrades: z.array(label).max(10),
  /** What the list's checks said of the pick, in their words; none where it was legal. */
  errors: z.array(z.string().min(1).max(500)).max(20),
  /** The simulator's read of it (`savedPickGate`'s), as JSON; null where it fielded none. */
  combat: z.string().max(20_000).nullable(),
})

/**
 * A stored pick's own key: what decides how it builds (datasheet, allied book, size, choices, spreads, toggles and floor),
 * never its list, a nickname, note, attachment or transport. Spellings that build alike key alike, as `savedPickKey`'s.
 * The allied book counts without its rules version, which a move to another version rewrites (`picksForCatalogueEdition`),
 * so a kept pick keeps its record there; a plain book ID keys as it always did. Read it on the pick as `rosterFromRow`
 * gives it.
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

/**
 * The frozen record a reader takes for a pick it can't build: the pick's own, while the pick still holds what it was
 * built from. A VS pick, or one served a translation, builds from VS Data and takes none.
 */
export const servedFrozenPick = (pick: RosterPick): FrozenPick | undefined =>
  pick.frozen && !pick.vs && !pick.translatedVs && pick.frozen.key === frozenPickKey(pick) ? pick.frozen : undefined

/**
 * Each pick off VS Data with the record `held` stores for its own build, and no other: whatever record a pick brings is
 * dropped. A pick on VS Data is left as it is.
 */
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
 * Stored picks as a save writes them over a roster whose stored picks are `stored`, both as JSON: each pick off VS Data
 * with the record the roster stores for its build at the moment of writing, so a capture that wrote one after the server
 * read the roster is never overwritten. Unchanged where neither holds a record.
 */
export function picksHoldingRecords(picks: string, stored: string) {
  if (!picks.includes('"frozen"') && !stored.includes('"frozen"')) return picks
  return JSON.stringify(withHeldRecords(JSON.parse(picks) as RosterPick[], JSON.parse(stored) as RosterPick[]))
}

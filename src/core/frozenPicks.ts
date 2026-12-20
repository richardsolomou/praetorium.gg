import { z } from 'zod'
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
 * Read it on the pick as `rosterFromRow` gives it.
 */
export function frozenPickKey(pick: RosterPick) {
  const toggles = Object.fromEntries(Object.entries(pick.toggles ?? {}).filter(([, on]) => on))
  const filled = <T extends object>(value: T | undefined) => (value && Object.keys(value).length ? value : null)
  return fnv1a64(
    canonicalJson({
      entryId: pick.entryId,
      catalogueId: pick.catalogueId ?? null,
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

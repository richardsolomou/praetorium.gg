import { historyList } from './historyIds'
import type { RosterPick } from './roster'
import { currentCatalogueFamilyId, picksForRulesVersion } from './retiredCatalogueIds'
import type { UnitLoadout } from './unitLoadouts'
import { picksWithoutPlan } from './startingPlan'
import { withoutUnitNotes } from './unitNotes'

/** Drops the owner's notes and moves the units to the roster's rules version as a conversion does. */
export const copiedPicks = (picks: readonly RosterPick[], catalogueId: string, from?: string): RosterPick[] =>
  picksForRulesVersion(withoutUnitNotes(picks), catalogueId, from)

/**
 * The unit itself comes first and `attachedTo` is a position within the result; empty for another army's roster, while
 * choices the destination lacks stay in the pick so its pricing reports them for reselection.
 */
export function loadoutPicks(loadout: Pick<UnitLoadout, 'catalogueId' | 'pick' | 'joined'>, catalogueId: string): RosterPick[] | null {
  if (currentCatalogueFamilyId(loadout.catalogueId) !== currentCatalogueFamilyId(catalogueId)) return null
  const saved = [loadout.pick, ...(loadout.joined ?? [])].map((pick) => ({ ...pick, catalogueId: loadout.catalogueId }))
  return copiedPicks(saved, catalogueId, loadout.catalogueId).map((copy) => ({ ...copy, catalogueId }))
}

/**
 * Without its player's notes or starting plan, and on the rules version it was fielded under, so the builder reports what that version no
 * longer allows and offers conversion itself.
 */
export function copiedArmy<
  T extends { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[]; playedAt?: number },
>(army: T): T & { picks: RosterPick[] } {
  // A fielded army was last changed when it was played, so its plain book ID resolves as a roster saved then would.
  const { updatedAt: _updatedAt, ...current } = historyList({
    ...army,
    picks: withoutUnitNotes(picksWithoutPlan(army.picks)),
    updatedAt: army.playedAt,
  })
  return { ...(current as unknown as T), picks: [...current.picks] }
}

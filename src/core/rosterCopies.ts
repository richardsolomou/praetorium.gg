import { editionFamilyId } from './catalogueEdition'
import type { RosterPick } from './roster'
import {
  currentCatalogueFamilyId,
  currentRosterIds,
  fieldedRosterIds,
  picksForRulesVersion,
  withCurrentFamily,
} from './retiredCatalogueIds'
import type { UnitLoadout } from './unitLoadouts'
import { withoutUnitNotes } from './unitNotes'

/**
 * Units copied from a list of `from` into a roster of `catalogueId`, without their owner's notes and moved to its rules
 * version as a conversion moves them.
 */
export const copiedPicks = (picks: readonly RosterPick[], catalogueId: string, from?: string): RosterPick[] =>
  picksForRulesVersion(withoutUnitNotes(picks), catalogueId, from)

/**
 * A loadout as new units of a roster, its own unit first, or nothing when the roster is another army's.
 * A joined unit's `attachedTo` is the position of the unit it joins within the result.
 *
 * Choices the destination does not offer stay in the pick, so the roster's own pricing reports
 * them for reselection rather than the copy dropping them unseen.
 */
export function loadoutPicks(loadout: Pick<UnitLoadout, 'catalogueId' | 'pick' | 'joined'>, catalogueId: string): RosterPick[] | null {
  if (currentCatalogueFamilyId(loadout.catalogueId) !== currentCatalogueFamilyId(catalogueId)) return null
  const saved = [loadout.pick, ...(loadout.joined ?? [])].map((pick) => ({ ...pick, catalogueId: loadout.catalogueId }))
  return copiedPicks(saved, catalogueId, loadout.catalogueId).map((copy) => ({ ...copy, catalogueId }))
}

/**
 * A fielded army as the setup of a new roster, without its player's notes.
 *
 * It keeps the rules version it was fielded under, read against current IDs as every saved roster
 * is, so the builder reports what that version no longer allows and offers conversion itself.
 */
export function copiedArmy<
  T extends { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[]; playedAt?: number },
>(army: T): T & { picks: RosterPick[] } {
  // A fielded army was last changed when it was played, so its plain book ID resolves as a roster saved then would.
  const { updatedAt: _updatedAt, ...current } = currentRosterIds({ ...army, picks: withoutUnitNotes(army.picks), updatedAt: army.playedAt })
  return { ...(current as unknown as T), picks: [...current.picks] }
}

/**
 * A battle seat's copy (`copiedArmy`'s book and Detachments) as the history reader reads it today. A digest stored before
 * a fold or a retired-ID map holds the IDs its fold gave then, so every reader of a stored digest's copy reads it here. A
 * frozen book no fold covers keeps its book as stored, which only that rules version knows; its `familyId` is read
 * through the retired-book map (`withCurrentFamily`), and the faction readers group by it.
 */
export function currentCopy<T extends { catalogueId: string; detachmentIds: readonly string[] }>(copied: T): T & { familyId: string } {
  const read = fieldedRosterIds({ catalogueId: copied.catalogueId, detachmentIds: copied.detachmentIds })
  return {
    ...copied,
    catalogueId: read.catalogueId,
    detachmentIds: [...read.detachmentIds],
    familyId: editionFamilyId(withCurrentFamily(read.catalogueId)),
  }
}

/**
 * The faction family of a book a battle fielded, as the history reader reads it today: a book on a rules version folded
 * since, or one a retired-ID map replaced, reads as the current one's family.
 */
export const fieldedFamilyId = (catalogueId: string) => currentCopy({ catalogueId, detachmentIds: [] }).familyId

/**
 * The datasheets a battle seat fielded (its digest's `fielded`), as the history reader reads them under the book it
 * fielded them from: a datasheet on a rules version folded since reads as the current one.
 */
export const currentFielded = (catalogueId: string, fielded: readonly string[]) =>
  fieldedRosterIds({ catalogueId, detachmentIds: [], picks: fielded.map((entryId) => ({ entryId })) }).picks.map(({ entryId }) => entryId)

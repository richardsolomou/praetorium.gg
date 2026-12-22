import type { VsPick } from '../core/roster'
import { vsFirstPick } from '../core/unitChoices'
import { vsResized } from '../core/vsDataUnit'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import native from './vsNativeUnits.json' with { type: 'json' }
import { vsSwornIn } from './vsDataShell'
import { isVsOnlyEntry } from './vsDataPoints'
import type { LoadedCatalogue } from './catalogueIndex'
import { holdsNoBsdataBooks } from './vsDataOffers'

/**
 * Each rules version's datasheets the builder offers what that version's catalogue does, as the choice parity found
 * while the snapshot held BSData's tree, or differs only where VS Data follows the app.
 */
const NATIVE = new Map(Object.entries(native as Record<string, string[]>).map(([version, units]) => [version, new Set(units)]))

/** Whether this release of the app builds lists of a rules version by its VS Data, as it does every one it offers. */
export const buildsRulesVersion = (rulesVersion: string) => NATIVE.has(rulesVersion)

/**
 * Whether the builder adds a VS Data unit as a VS pick in the rules version whose VS Data `loaded` reads, whether the list
 * names that version by its bare or its qualified ID.
 */
export const isVsNative = (loaded: VsLoaded, unit: string) =>
  Boolean(loaded.vsRoster?.rulesVersion && NATIVE.get(loaded.vsRoster.rulesVersion)?.has(unit))

/**
 * Whether the rules version `loaded` reads leaves a VS Data unit out of the picker and out of every saved list: a Legends or
 * Crucible copy whose release marks it not exact (`exact: false`), and that the builder doesn't field natively, as the
 * catalogue still builds it. A release that marks no unit leaves none out.
 */
export function isVsUnoffered(loaded: VsLoaded, unit: string | undefined) {
  const data = unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data : undefined
  return Boolean(unit && data && !isVsNative(loaded, unit) && data.exact === false)
}

/**
 * The VS Data unit a book's datasheet is gated as: one the current rules version defines, holds available and fields
 * models for, read through `loaded.vs`.
 */
function gatedUnit(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const id = loaded.vs?.saved.unit(catalogueId, entryId)
  const definitions = loaded.vs?.definitions
  return id && definitions?.get('unit', id) && !definitions.unavailable.has(id) && definitions.modelsOf(id).length ? id : undefined
}

/**
 * Whether a list may take a book's datasheet, by its VS Data unit (`isVsUnoffered`). The current rules version offers no
 * datasheet without one: one its release retires, as MFM 1.7 does the Tactical Squad, which the catalogue still builds.
 * Only what offers units to a list reads it: the reference pages, search and the simulator still list every datasheet, and
 * a list that holds an unoffered one still builds and counts it until the player replaces it.
 */
export function isOfferedToLists(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const unit = gatedUnit(loaded, catalogueId, entryId)
  return Boolean(unit) && !isVsUnoffered(loaded, unit)
}

/**
 * The army a list of `catalogueId` is in, its VS Data faction, which opens or closes a roster option gated on the army
 * (`armyOpens`); undefined where the release files no faction under the book.
 */
export const vsArmyOf = (loaded: VsLoaded, catalogueId: string): string | undefined =>
  loaded.vsRoster?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]

/**
 * The pick a newly added unit starts as, by VS Data IDs, for a datasheet the builder fields by VS Data or a unit only VS
 * Data defines: as its datasheet first fields it in the list's book and Detachments, in the list's own rules version. Any
 * other starts as the catalogue builds it.
 */
export function vsFirstPickOf(
  loaded: VsLoaded,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  entryId: string,
): VsPick | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, list.catalogueId, entryId)
  if (!definitions || !unit || !(isVsNative(loaded, unit) || isVsOnlyEntry(entryId))) return undefined
  const roster = {
    faction: vsArmyOf(loaded, list.catalogueId) ?? '',
    detachments: list.detachmentIds.flatMap((id) => loaded.vsRoster?.detachments[id] ?? []),
  }
  const sworn = vsSwornIn(loaded.vsRoster, entryId)
  const { unit: _unit, size: _size, models = {}, options = {}, ...held } = vsFirstPick(definitions, unit, { roster }, sworn)
  return { models, options, ...held }
}

/**
 * The VS pick get_unit_options offers a unit of `models` models (its first pick where none are given), which a VS pick's
 * choices, Enhancement among them, are read from; undefined where the unit is fielded as the catalogue builds it.
 */
export function vsOfferedPickOf(
  loaded: VsLoaded,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  entryId: string,
  models?: number,
): VsPick | undefined {
  const first = vsFirstPickOf(loaded, list, entryId)
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, list.catalogueId, entryId)
  if (!first || !definitions || !unit || !models) return first
  const sized = vsResized(definitions, { unit, models: first.models, options: first.options }, models, vsArmyOf(loaded, list.catalogueId))
  return { ...first, models: sized.models ?? first.models, options: sized.options ?? {} }
}

/**
 * The VS pick each pick of a side no list holds is fielded as, where the catalogue holds no BSData tree to build a pick
 * without one: a link saved before VS picks, the example matchup and a benchmark target name a unit by its entry alone.
 * Each is the pick get_unit_options offers in the side's book and Detachments at the pick's size; null for a pick that
 * has one, or that the tree builds.
 */
export function vsOfferedPicksOf(
  loaded: LoadedCatalogue,
  side: {
    catalogueId: string
    detachmentIds: readonly string[]
    picks: readonly { entryId: string; catalogueId?: string; models?: number; vs?: VsPick }[]
  },
): (VsPick | null)[] {
  const treeless = holdsNoBsdataBooks(loaded)
  return side.picks.map((pick) =>
    treeless && !pick.vs
      ? (vsOfferedPickOf(
          loaded,
          { catalogueId: pick.catalogueId ?? side.catalogueId, detachmentIds: side.detachmentIds },
          pick.entryId,
          pick.models,
        ) ?? null)
      : null,
  )
}

import type { VsPick } from '../core/roster'
import { vsFirstPick } from '../core/unitChoices'
import { vsResized } from '../core/vsDataUnit'
import { bareBookId } from '../core/bareBookId'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import native from './vsNativeUnits.json' with { type: 'json' }
import { vsSwornIn } from './vsDataShell'
import { isVsOnlyEntry } from './vsDataPoints'
import type { LoadedCatalogue } from './catalogueIndex'

/**
 * Per rules version, the datasheets whose VS Data choices matched the catalogue's, or differ only
 * where VS Data follows the app.
 */
const NATIVE = new Map(Object.entries(native as Record<string, string[]>).map(([version, units]) => [version, new Set(units)]))

export const buildsRulesVersion = (rulesVersion: string) => NATIVE.has(rulesVersion)

/** The list may name its rules version by its bare or its qualified ID. */
export const isVsNative = (loaded: VsLoaded, unit: string) =>
  Boolean(loaded.vsRoster?.rulesVersion && NATIVE.get(loaded.vsRoster.rulesVersion)?.has(unit))

/**
 * A Legends or Crucible copy its release marks not exact (`exact: false`) and the builder doesn't
 * field natively stays out of the picker and saved lists.
 */
export function isVsUnoffered(loaded: VsLoaded, unit: string | undefined) {
  const data = unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data : undefined
  return Boolean(unit && data && !isVsNative(loaded, unit) && data.exact === false)
}

/** One the current rules version defines, holds available and fields models for. */
function gatedUnit(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const id = loaded.vs?.saved.unit(catalogueId, entryId)
  const definitions = loaded.vs?.definitions
  return id && definitions?.get('unit', id) && !definitions.unavailable.has(id) && definitions.modelsOf(id).length ? id : undefined
}

/**
 * A datasheet with no VS Data unit is one its release retires, as MFM 1.7 does the Tactical Squad;
 * only what offers units to a list reads this, and a list holding one still counts it until the
 * player replaces it.
 */
export function isOfferedToLists(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const unit = gatedUnit(loaded, catalogueId, entryId)
  return Boolean(unit) && !isVsUnoffered(loaded, unit)
}

/**
 * Opens or closes a roster option gated on the army (`armyOpens`); undefined where the release
 * files no faction under the book.
 */
export const vsArmyOf = (loaded: VsLoaded, catalogueId: string): string | undefined => loaded.vsRoster?.books[bareBookId(catalogueId)]

/**
 * As its datasheet first fields it in the list's book, Detachments and rules version; undefined
 * where the unit starts as the catalogue builds it.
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
 * The first pick where `models` is not given; undefined where the unit is fielded as the catalogue
 * builds it.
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
 * A link saved before VS picks, the example matchup and a benchmark target name a unit by its entry
 * alone; null for a pick that has a VS pick.
 */
export function vsOfferedPicksOf(
  loaded: LoadedCatalogue,
  side: {
    catalogueId: string
    detachmentIds: readonly string[]
    picks: readonly { entryId: string; catalogueId?: string; models?: number; vs?: VsPick }[]
  },
): (VsPick | null)[] {
  return side.picks.map((pick) =>
    !pick.vs
      ? (vsOfferedPickOf(
          loaded,
          { catalogueId: pick.catalogueId ?? side.catalogueId, detachmentIds: side.detachmentIds },
          pick.entryId,
          pick.models,
        ) ?? null)
      : null,
  )
}

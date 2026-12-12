import type { VsPick } from '../core/roster'
import { vsFirstPick } from '../core/unitChoices'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import native from './vsNativeUnits.json' with { type: 'json' }
import unoffered from './vsUnofferedUnits.json' with { type: 'json' }
import { vsSwornIn } from './vsDataShell'
import { isVsOnlyEntry } from './vsDataPoints'

/**
 * Each rules version's datasheets the builder offers what that version's catalogue does, by
 * `scripts/vsDataChoiceParity.ts`, or differs only where VS Data follows the app.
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
 * Each rules version's VS Data units no list may take, though the catalogue still builds them: Legends and Crucible copies
 * that are neither native nor exact. A list, because no release says which copies are exact; a unit leaves it once it is.
 */
const UNOFFERED = new Map(Object.entries(unoffered as Record<string, string[]>).map(([version, units]) => [version, new Set(units)]))

/** Whether the rules version `loaded` reads leaves a VS Data unit out of the picker and out of every saved list. */
export const isVsUnoffered = (loaded: VsLoaded, unit: string | undefined) => {
  const version = loaded.vs?.rulesVersion ?? loaded.vsRoster?.rulesVersion
  return Boolean(unit && version && UNOFFERED.get(version)?.has(unit))
}

/**
 * The VS Data unit a book's datasheet is gated as: one the current rules version defines, holds available and fields
 * models for, read through `loaded.vs`; a rules version without it reads the roster data as before.
 */
function gatedUnit(loaded: VsLoaded, catalogueId: string, entryId: string) {
  if (!loaded.vs) return vsUnitIdOf(loaded, catalogueId, entryId)
  const id = loaded.vs.saved.unit(catalogueId, entryId)
  const { definitions } = loaded.vs
  return id && definitions.get('unit', id) && !definitions.unavailable.has(id) && definitions.modelsOf(id).length ? id : undefined
}

/**
 * Whether a list may take a book's datasheet, by its VS Data unit (`isVsUnoffered`). The current rules version offers no
 * datasheet without one: one its release retires, as MFM 1.7 does the Tactical Squad, which the catalogue still builds.
 * Only what offers units to a list reads it: the reference pages, search and the simulator still list every datasheet, and
 * a list that holds an unoffered one still builds and counts it until the player replaces it.
 */
export function isOfferedToLists(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const unit = gatedUnit(loaded, catalogueId, entryId)
  return !(loaded.vs && !unit) && !isVsUnoffered(loaded, unit)
}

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
    faction: loaded.vsRoster?.books[list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)] ?? '',
    detachments: list.detachmentIds.flatMap((id) => loaded.vsRoster?.detachments[id] ?? []),
  }
  const sworn = vsSwornIn(loaded.vsRoster, entryId)
  const { unit: _unit, size: _size, models = {}, options = {}, ...held } = vsFirstPick(definitions, unit, { roster }, sworn)
  return { models, options, ...held }
}

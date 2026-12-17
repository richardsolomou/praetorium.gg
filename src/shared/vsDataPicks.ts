import type { VsPick } from '../core/roster'
import { vsFirstPick } from '../core/unitChoices'
import type { VsLoaded } from './vsLoaded'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import native from './vsNativeUnits.json' with { type: 'json' }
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
 * Units each rules version leaves out as if its release marked them not exact: copies VS Data marks exact that
 * `scripts/vsDataChoiceParity.ts` still finds differing from the catalogue, so the catalogue would build them. Each entry
 * names its difference, so a release that settles it can lift it on its own. The choice parity reads past them (`held`),
 * so it can still enrol one, which offers it natively.
 */
const HELD_COPIES: Readonly<Record<string, ReadonlySet<string>>> = {
  'mfm-1-7': new Set([
    // Only BSData's default loadout has a 4+ invulnerable save; BSData allows two twin lightning claws, VS Data one.
    'space-wolves.wolf-guard-pack-leader',
    // Only BSData's default loadout has a 4+ invulnerable save; only BSData offers a close combat weapon and a boltgun.
    'space-wolves.wolf-guard-pack-leader-with-jump-pack',
    // Only BSData's default loadout has an invulnerable save; only VS Data offers a power weapon and twin lightning claws.
    'space-wolves.wolf-guard-pack-leader-in-terminator-armour',
    // Only VS Data offers a combi-bolter and a combi-weapon.
    'chaos-space-marines.chaos-lord-on-steed-of-slaanesh',
    // BSData's keywords are the Adeptus Mechanicus ones, VS Data's the Grey Knights ones.
    'grey-knights.servitors',
    // Only VS Data adds the Asuryani keyword, offers a scatter laser and fields 7 models.
    'aeldari-2.corsair-cloud-dancer-band',
    // Only VS Data adds the Asuryani keyword and fields 11 models; BSData allows one spar-glaive, VS Data 11.
    'aeldari-2.corsair-reaver-band',
  ]),
}

/**
 * Whether the rules version `loaded` reads leaves a VS Data unit out of the picker and out of every saved list: a Legends or
 * Crucible copy whose release marks it not exact (`exact: false`), or that the version holds (`HELD_COPIES`), and that the
 * builder doesn't field natively, as the catalogue still builds it. A release that marks no unit, as no rules version
 * without VS Data does, leaves none out. `held: false` reads a held copy as its release marks it.
 */
export function isVsUnoffered(loaded: VsLoaded, unit: string | undefined, { held = true } = {}) {
  const data = unit ? vsDefinitionsOf(loaded)?.get('unit', unit)?.data : undefined
  if (!unit || !data || isVsNative(loaded, unit)) return false
  const rulesVersion = loaded.vsRoster?.rulesVersion
  return data.exact === false || (held && Boolean(rulesVersion && HELD_COPIES[rulesVersion]?.has(unit)))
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
export function isOfferedToLists(loaded: VsLoaded, catalogueId: string, entryId: string, options?: { held?: boolean }) {
  const unit = gatedUnit(loaded, catalogueId, entryId)
  return !(loaded.vs && !unit) && !isVsUnoffered(loaded, unit, options)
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

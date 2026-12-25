import { groupBy, RecentlyUsed, uniqueBy, remember } from '../core/collections'
import {
  type AttachmentIndex,
  type OwnSelections,
  armyIds,
  attachmentPartyOf,
  carriedNamesOf,
  inArmy,
  listAttachmentErrors,
  roleOn,
} from '../core/attach'
import { attachmentHost } from '../core/attachedUnits'
import { routeSlug } from '../core/slug'
import { vsPickReadIn } from '../core/vsPickUpgrade'
import {
  borrowedDispositionError,
  detachmentPointBudget,
  detachmentPointsError,
  enforces,
  isKotcLimit,
  type ModelLine,
} from '../core/battle'
import { type LabelUnit, rosterLabel } from '../core/rosterLabel'
import { type BuiltUnit, type Selection } from '../core/roster'
import { countedEnhancements, holdsAutomatically, leadsByOwnRule } from '../core/vsDataRoster'
import { pointsAt } from '../core/vsDataPoints'
import { type UnavailableSelection, unavailableRosterSelections } from '../core/rosterSelections'
import { hasWarlordToggle, type UnitChoice } from '../core/unitChoices'
import { rulesReferencedIn } from './catalogueRules'
import { vsUnitRecords } from '../core/vsDataUnit'
import { isOfferedToLists, vsArmyOf, vsFirstPickOf } from './vsDataPicks'
import {
  battleSizesOf,
  buildPick,
  rosterSelectionOf,
  savedVersionOf,
  vsDefinitionsOf,
  vsOwnSelections,
  vsPickFieldedKeywordsFor,
  vsPickKeywordsFor,
  vsPickShelfReadFor,
  vsUnitIdOf,
  vsPickPrices,
} from './vsDataBuild'
import {
  contextualAbilitiesIn,
  contextualAbilityNamesIn,
  modelKindLinesOf,
  modelLinesOf,
  offeredPicksIn,
  removedAbilitiesIn,
  vsEnhancementGrantsOf,
  vsWargearGrantsOf,
  vsDetachmentRules,
  fieldedWoundsOf,
  woundsOf,
} from './catalogue'
import { type CombatCarrier, defendingCarrier } from '../core/combatLoadout'
import { onVsLines, vsCharacteristicGrants } from './vsCarrierProfiles'
import { defendingSheet } from '../core/datasheetStructure'
import { matchesKeywordSelector } from '../core/keywords'
import type { GrantPick } from '../core/battle'
import type { PickedGrant } from '../core/textFacts'
import { describedEnhancements } from './catalogueDescriptions'
import { cardName } from './cardName'
import { descriptionKey } from './datacards'
import { bookNameIn, factionDisplayName, frozenBookName } from './factionNames'
import { detachmentDispositions, detachmentNamed } from './factionReferences'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import { constructionFactsOf, contextualUnitLimit, detachmentsUnlocking, shelfOfNames, unitIdsIn, vsShelfOf } from './cataloguePicker'
import { conditionalKeywordsUnmetIn, detachmentKeywordsIn, withoutUnmet } from './fieldedKeywords'
import { boughtDetachmentIds, rosterDetachments } from './rosterDetachments'
import { boughtEnhancements, unboughtEnhancementNeeds, withBoughtChoices } from './boughtEnhancements'
import { choiceOptionsForPricing, vsDataUnitPoints } from './unitPoints'
import { customPointsOf, isCustomPick } from '../core/customUnits'
import { withCustomLines } from './customLines'
import { vsLinesWounds } from './unitBattleDetails'
import { isUpgrade, withoutUpgrade } from './mfm'
import { deploymentRules, grantedDeployment } from './rosterDeployment'
import {
  type CheckedUnit,
  vsDataEnhancementsRefused,
  vsDataCheck,
  isUnnamedWarlordError,
  vsDataPlaces,
  vsDataWithoutDetachments,
  SAVED_CHOICE_UNAVAILABLE,
  vsPickErrors,
  vsPickFacts,
  vsRecordFactsOf,
  vsRuleCombatOf,
} from './vsDataLegality'
import { vsCoreAbilitiesOf } from './vsDataCoreAbilities'
import { vsOnlyLines, vsOnlySheet } from './vsOnlySheet'
import { vsDetachmentRecord } from './detachmentRecords'
import { kotcViolations, warlordCountProblem } from './formatRestrictions'
import { listedAsIn, vsDataRefusedUnits, vsDataUnofferedAllies, vsUnitName } from './vsDataOffers'
import { inBook, pickBookOf, vsMfmDetachment, vsMfmUnit } from './vsDataPoints'
import { attachmentIndexFor } from './vsBookAttachments'
import { transportSizedModels } from './vsDataAttachments'
import { type LoadedCatalogue } from './catalogueIndex'
import { type LoadedRules, rulesFaction } from './rules'
import { type ImportNames, storedNames } from './importNames'
import { nonMatchedPlayKindIn } from './catalogueUnit'
import { savedEnhancementIds } from './savedAlertKeys'
import type { NonMatchedPlayKind } from '../core/name'
import type { Datasheet } from '../contracts/catalogue'
import type { PriceInput } from '../contracts/schemas'
import { COMBAT_PATROL, isPatrolList } from '../core/combatPatrol'
import { listPatrol } from './combatPatrols'
import { type FrozenPick, servedFrozenPick } from '../core/frozenPicks'

/** A priced unit's Legends or Crucible mark; a matched-play one carries none. */
const nonMatchedPlayOf = (kind: NonMatchedPlayKind | null) => (kind ? { nonMatchedPlay: kind } : {})

/** A built unit depends only on its pick, the battle size and the detachments, so every price on one catalogue shares it. */
const sharedBuiltUnits = new WeakMap<LoadedCatalogue, Map<string, BuiltUnit | null>>()
const sharedBuiltUnitsFor = (loaded: LoadedCatalogue) =>
  remember(sharedBuiltUnits, loaded, () => new RecentlyUsed<string, BuiltUnit | null>(2_000))

/** Projections of one built unit, kept for as long as the unit itself is. */
// By the attachment index it was read against, as one built unit can stand in lists of different books.
const builtAttachments = new WeakMap<AttachmentIndex, WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>>()
const builtModelLines = new WeakMap<BuiltUnit, { modelLines: ModelLine[] | undefined; wounds?: number | null }>()

/** A built pick's name, its VS Data unit's in the release that built it; none where that names none. */
const builtNameOf = (loaded: LoadedCatalogue, vs: BuiltUnit['vs']) => {
  const unit = vsDefinitionsIn(loaded, vs)?.get('unit', vs.unit.unit)
  return unit && vsUnitName(unit)
}

/**
 * A list as its picks are built: every pick built beside the list's Detachments. The whole price and the points alone
 * both start here, so a library row and the editor cannot disagree on a total.
 */
function rosterForces(
  loaded: LoadedCatalogue,
  data: PriceInput,
  detachmentSelection: readonly Selection[],
  unitCache?: Map<string, BuiltUnit | null>,
) {
  const roster = [...detachmentSelection]
  const rosterKey = unitCache && JSON.stringify([loaded.revision, data.catalogueId, roster])
  const picked = data.units.flatMap((wanted, key) => {
    const cacheKey = rosterKey && `${rosterKey}${JSON.stringify(wanted)}`
    let built = cacheKey ? unitCache?.get(cacheKey) : undefined
    if (built === undefined) {
      built = buildPick(loaded, wanted, data, {})
      if (cacheKey) unitCache?.set(cacheKey, built)
    }
    if (!built) return []
    const source = built
    const named = builtNameOf(loaded, built.vs)
    // A unit with no name of its own is named by its entry ID, and says so, so nothing stores or shows that as its name.
    return [{ key, entryId: wanted.entryId, name: named ?? wanted.entryId, ...(named ? {} : { unnamed: true as const }), source, ...built }]
  })
  // Each pick is built without the others, so a Warlord it must hold only while no other unit of its kind does, as a
  // SUPREME COMMANDER, reads as required beside one that already holds it; asked again beside the Warlord, it is not.
  const warlords = picked.filter((unit) => hasWarlordToggle(unit.toggles))
  for (const unit of picked) {
    if (!unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required && !toggle.selected)) continue
    // Only a Warlord who must hold it too frees this one, as one of two SUPREME COMMANDERs: beside any other Warlord this
    // one still must be it. A catalogue tree reads that from the roster itself; a VS pick only hears `warlordElsewhere`.
    // A VS pick's toggle is keyed by its Warlord's model, which frees this one only if it must lead by its own rule, as
    // `checkVsRoster` reads it, not because a Detachment requires it.
    const frees = (other: (typeof picked)[number]) => {
      const definitions = vsDefinitionsIn(loaded, other.vs)
      return other.toggles.some(
        (toggle) => toggle.name === 'Warlord' && toggle.required && (!definitions || leadsByOwnRule(definitions, toggle.key)),
      )
    }
    const others = warlords.filter((other) => other !== unit && frees(other))
    if (!others.length) continue
    const context = { warlordElsewhere: true as const }
    const beside = buildPick(loaded, data.units[unit.key]!, data, context)?.toggles
    unit.toggles = unit.toggles.map((toggle) => {
      if (toggle.name !== 'Warlord' || beside?.some((other) => other.key === toggle.key && other.required)) return toggle
      const { required: _met, ...free } = toggle
      return free
    })
  }
  // A VS pick's price is VS Data's for the whole list, copies counted across it; one VS Data leaves unpriced has none.
  return { picked, roster, vsPrices: vsPickPrices(loaded, data, vsUnitsOf(data, picked)) }
}

/** A VS pick's shelf from what it is shelved by (`vsPickShelfReadFor`), else from its keywords alone. */
const vsShelfGroup = (read: { definitions: VsDataDefinitions; unit: string; keywords: string[] } | null, keywords: readonly string[]) =>
  read ? vsShelfOf(read.definitions, read.unit, read.keywords) : shelfOfNames(keywords)

/**
 * The Warlord is asked of a list once something in it could be one. A list of squads alone, or an empty one kept to
 * track a game, has nothing the Warlord choice could fix.
 */
function armyWarlordErrors(picked: readonly { toggles: BuiltUnit['toggles'] }[]) {
  if (!picked.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord'))) return []
  const problem = warlordCountProblem(picked.filter((unit) => hasWarlordToggle(unit.toggles)).length)
  return problem ? [{ entryId: 'warlord', entryName: 'Army', message: problem }] : []
}

/** Units the chosen detachments do not offer, such as Deathwatch in a chapter army without Deathwatch Support. */
function detachmentLockErrors(loaded: LoadedCatalogue, data: PriceInput, picked: ReturnType<typeof rosterForces>['picked']) {
  return picked.flatMap((unit) => {
    if (data.units[unit.key]?.catalogueId) return []
    const offeredBy = detachmentsUnlocking(loaded, data.catalogueId, unit.entryId, data.detachmentIds)
    if (!offeredBy) return []
    const message = offeredBy.length ? `needs the ${offeredBy.join(' or ')} detachment` : 'is not available with the chosen detachments'
    return [{ entryId: unit.entryId, entryName: unit.name, message }]
  })
}

/**
 * What each pick is called, what it cost, and whether it is the Warlord.
 *
 * The three facts `rosterLabel` folds a name out of. Gathered here because the
 * library's cheap total and the builder's whole price both hand them over, and a
 * library row and the editor suggesting different names for one list would be the
 * plainest possible version of the same question answered twice.
 */
function labelUnitsOf(
  picked: readonly { key: number; name: string; toggles: BuiltUnit['toggles'] }[],
  unitPoints: ReadonlyMap<number, number>,
): LabelUnit[] {
  return picked.map((unit) => ({
    name: unit.name,
    points: unitPoints.get(unit.key) ?? 0,
    warlord: hasWarlordToggle(unit.toggles),
  }))
}

type PickedUnit = { key: number; entryId: string }

/** The book a picked unit is drawn from: the one the pick names, else the roster's own. */
// A pick that names no book belongs to the army, as the builder's own picks do: the
// book defining the entry is often one the army imports, such as a chapter's Space Marines.
const unitCatalogueId = (data: PriceInput, unit: PickedUnit) => data.units[unit.key]?.catalogueId ?? data.catalogueId

/** Errors that say the list breaks a rule rather than that it can't be read, so a roster may waive them (`list-rules`). */
const waivable = <E extends object>(errors: readonly E[]) => errors.map((error) => ({ ...error, waivable: true as const }))

/** One error's identity, so a sentence about the same entry is said once. */
const errorKey = (error: { entryId: string; entryName: string; message: string }) =>
  JSON.stringify([error.entryId, error.entryName, error.message])

/**
 * What each pick costs, by its place in the list, and what they add up to: VS Data's price of the list for a pick it
 * prices there, else VS Data's price of its datasheet as the copy of it the pick is.
 */
function unitPointsOf(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  vsPrices: ReadonlyMap<number, number>,
) {
  const points = new Map<number, number>()
  // What each priced pick costs without its customisation's points, for the points stepper to show the total. A pick nothing
  // prices has none, so its points take no total against a cost the list never charges.
  const printed = new Map<number, number>()
  let adjustment = 0
  // Each pick nothing prices, by position.
  const unpriced = new Set<number>()
  const copies = new Map<string, number>()
  // Enhancement prices are VS Data's alone: one its Detachment leaves out keeps the catalogue's price.
  const detachments = rosterDetachments(loaded, data.catalogueId, data.detachmentIds).chosen.flatMap(
    (option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [],
  )
  for (const unit of picked) {
    const copy = (copies.get(unit.entryId) ?? 0) + 1
    copies.set(unit.entryId, copy)
    const priced =
      vsPrices.get(unit.key) ?? vsDataUnitPoints(loaded, data.catalogueId, unit.entryId, data.detachmentIds, detachments, unit, copy)
    // A pick VS Data prices at none of its sizes has no price to read: it counts at nothing and the list reports it
    // (`UNPRICED_PICK`), so it never stands as free in a legal list. A VS pick takes no kept record (`servedFrozenPick`),
    // whose key never says its VS size. A catalogue with no VS Data points at all, as a device's offline copy saved
    // without them (`constructionSource`), prices no such pick, so it reports none.
    if (priced === null && loaded.vsPoints) unpriced.add(unit.key)
    // A custom unit's points change applies here alone, so its list total, label and ally limits all count it; a unit
    // never costs less than nothing.
    const custom = customPointsOf(data.units[unit.key])
    const cost = priced === null ? 0 : Math.max(0, priced + custom)
    points.set(unit.key, cost)
    if (priced !== null) printed.set(unit.key, priced)
    adjustment += cost
  }
  return { points, printed, adjustment, unpriced }
}

/**
 * What the saved picks nothing builds still add to the list, so one is never free while the list reports it unavailable
 * (`savedSelectionErrors`): VS Data's price of the datasheet it was saved as, at its saved size, else at the nearest size
 * VS Data prices, as the copy of that datasheet it is among the list's picks. Without a build its choices can't be read,
 * so it counts at its unit's price alone. One VS Data prices at no size, as a retired datasheet, adds nothing. One kept
 * as last built counts at its frozen points instead (`frozenPicksOf`), still taking its place among the copies.
 */
function unbuiltPointsOf(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  frozen: ReadonlyMap<number, FrozenPick>,
) {
  const built = new Set(picked.map((unit) => unit.key))
  if (data.units.every((_, key) => built.has(key) || frozen.has(key))) return 0
  const detachments = rosterDetachments(loaded, data.catalogueId, data.detachmentIds).chosen.flatMap(
    (option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [],
  )
  // An ally filed under another book is the unit this list's book reads its ID as, as everywhere a list reads it.
  const bookOf = (saved: PriceInput['units'][number]) => pickBookOf(data.catalogueId, saved.catalogueId)
  // A datasheet is the VS Data unit its saved ID stands for, as VS Data numbers copies by unit (`priceVsRoster`), so two
  // saved IDs of one unit, as an older catalogue file and a newer one name it, count as copies of it; else the
  // catalogue's datasheet the entry links to, else the ID itself.
  const sheetOf = (saved: PriceInput['units'][number]) => {
    const vsUnit = inBook(loaded.vsRoster?.units, bookOf(saved), saved.entryId)
    return vsUnit ? `vs:${vsUnit}` : saved.entryId
  }
  // Copies are counted by datasheet in list order across every saved pick, built or not, as VS Data's price of the list
  // counts them (`vsPickPrices`), so an unbuilt pick and a built one are never charged as the same copy.
  const copies = new Map<string, number>()
  let total = 0
  data.units.forEach((saved, key) => {
    const sheetId = sheetOf(saved)
    const copy = (copies.get(sheetId) ?? 0) + 1
    copies.set(sheetId, copy)
    if (built.has(key) || frozen.has(key)) return
    const priceAt = (models: number) =>
      vsDataUnitPoints(loaded, data.catalogueId, saved.entryId, data.detachmentIds, detachments, { choices: [], size: { models } }, copy)
    // Uncached: a saved entry ID is the caller's, and `mfmUnitFor` would keep every unknown one with the catalogue.
    const table = vsMfmUnit(loaded.vsPoints, bookOf(saved), saved.entryId, data.detachmentIds)
    const sizes = [...new Set(table?.pricing.flatMap((tier) => tier.costs.flatMap((cost) => (cost.addon ? [] : [cost.models]))))].toSorted(
      (left, right) => left - right,
    )
    // A VS pick saves its size as its models, a catalogue pick as its count. A pick with both, as a translated pick
    // keeps the count it was saved with before VS Data, reads its models (`RosterPick.vs`).
    const vsModels = saved.vs && Object.values(saved.vs.models).reduce((sum, count) => sum + count, 0)
    const wanted = (vsModels || undefined) ?? saved.models ?? sizes[0]
    if (wanted === undefined) return
    const nearest = sizes.length ? sizes.reduce((best, size) => (Math.abs(size - wanted) < Math.abs(best - wanted) ? size : best)) : wanted
    total += priceAt(wanted) ?? (nearest === wanted ? null : priceAt(nearest)) ?? 0
  })
  return total
}

/** Each pick read in its saved rules version, said once: the list's own checks read it by its datasheet alone. */
function savedVersionNotes(loaded: LoadedCatalogue, picked: readonly { name: string; vs?: BuiltUnit['vs'] }[]) {
  const current = loaded.vsRoster?.construction.rulesVersion.update
  return picked.flatMap((unit) => {
    const rulesVersion = unit.vs?.rulesVersion
    const saved = rulesVersion ? savedVersionOf(loaded, rulesVersion)?.vsRoster?.construction.rulesVersion.update : undefined
    return saved && current
      ? [
          `${unit.name} is kept as saved under ${saved}, since ${current} no longer has its loadout. Remove it and add it again to field it under ${current}.`,
        ]
      : []
  })
}

/** The list beside the Detachments it buys, which alone give its units keywords where it stores others (`vsDataCheck`). */
const withBought = (loaded: LoadedCatalogue, data: PriceInput) => ({
  ...data,
  boughtDetachmentIds: boughtDetachmentIds(loaded, data.catalogueId, data.detachmentIds),
})

/** What is wrong with a pick read in its saved rules version, by that version's VS Data: its own models and wargear. */
function savedVersionErrors(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: readonly { key: number; vs?: BuiltUnit['vs'] }[],
  checkedUnits: readonly CheckedUnit[],
) {
  const versions = new Set(picked.flatMap((unit) => unit.vs?.rulesVersion ?? []))
  return [...versions].flatMap((rulesVersion) => {
    const kept = new Set(picked.flatMap((unit) => (unit.vs?.rulesVersion === rulesVersion ? [unit.key] : [])))
    const units = checkedUnits.flatMap((unit) => {
      const vs = kept.has(unit.key) ? picked.find((candidate) => candidate.key === unit.key)?.vs?.unit : undefined
      return vs ? [{ ...unit, vs }] : []
    })
    return vsPickErrors(savedVersionOf(loaded, rulesVersion)?.vsRoster, withBought(loaded, data), units)
  })
}

/** Each saved pick's datasheet and, for a VS pick, the unit VS Data built, by its place in the list. */
const vsUnitsOf = (data: PriceInput, picked: readonly { key: number; vs?: BuiltUnit['vs'] }[]) => {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  return data.units.map((pick, key) => ({ entryId: pick.entryId, vs: byKey.get(key)?.vs }))
}

/**
 * A VS pick's Enhancement as the list shows it, where the catalogue's tree holds none: one of a Detachment the list does
 * not take still costs its points, so it is named, and VS Data's checker refuses it.
 */
/** The VS Data a VS pick reads: its saved rules version's where it is read there, else the list's. */
const vsDefinitionsIn = (loaded: LoadedCatalogue, vs: NonNullable<BuiltUnit['vs']>) =>
  vsDefinitionsOf((vs.rulesVersion && savedVersionOf(loaded, vs.rulesVersion)) || loaded)

/** A VS pick's Enhancement or Upgrade, as VS Data names the one it takes. */
function vsSpecials(
  loaded: LoadedCatalogue,
  vs: NonNullable<BuiltUnit['vs']>,
  automatic: readonly Definition<'enhancement'>[] = [],
): { enhancements: string[]; upgrades: string[] } {
  const enhancement = vs.unit.enhancement ? vsDefinitionsIn(loaded, vs)?.get('enhancement', vs.unit.enhancement) : undefined
  // One its Detachment gives it on its own is named beside the one it takes, but is no choice the list prices.
  const held = uniqueBy([...(enhancement ? [enhancement] : []), ...automatic], (candidate) => candidate.id)
  const named = (upgrade: boolean) => held.filter((candidate) => (candidate.data.type === 'upgrade') === upgrade).map(({ name }) => name)
  return {
    enhancements: named(false),
    upgrades: named(true).map(withoutUpgrade),
  }
}

/** What a saved datasheet nothing names any more is called, so it never shows as its ID. */
export const RETIRED_DATASHEET_NAME = 'A retired unit'

/** What a pick VS Data builds but prices at none of its sizes is reported with, so the list it stands in is never legal. */
export const UNPRICED_PICK = 'has no points cost in this rules version; choose a current unit or size'

/** What a saved datasheet the data no longer builds is reported with; its error is matched by entry ID, never by name. */
export const SAVED_DATASHEET_UNAVAILABLE = 'this saved datasheet is no longer available; choose a current unit'

/**
 * A saved datasheet's name: the catalogue's while it defines the entry, else as BSData named it, which only the frozen
 * import names still hold, newest last. The rules version the pick was saved in names it as its player knew it: under its
 * own key where it named the ID differently from the base, else under the bare ID, which holds the base names (the base
 * version's own included). A pick that names no version reads the loaded version's, then the base's. Failing those,
 * earlier versions name it only where they all agree, as the same ID can be named differently in each. A device without
 * them says only that it was a unit.
 */
function savedDatasheetName(
  loaded: LoadedCatalogue,
  names: ImportNames['datasheetNames'] | undefined,
  catalogueId: string,
  entryId: string,
  rulesVersion: string | undefined,
) {
  const known = rulesVersion
    ? (names?.get(`${rulesVersion}~${entryId}`) ?? names?.get(entryId))?.at(-1)
    : names && storedNames(names, loaded, entryId)?.at(-1)
  if (known) return known
  const named = new Set(
    [...(names ?? [])].flatMap(([id, spelled]) => (id.endsWith(`~${entryId}`) && spelled.length ? [spelled.at(-1)!] : [])),
  )
  if (named.size === 1) return [...named][0]!
  // A datasheet VS Data still defines, saved as a pick it can't build, as one never translated, is named as VS Data names
  // its unit rather than as retired: in the rules version the pick was saved in where the host holds it, as pricing reads
  // such a pick there, else in the list's.
  const release = (rulesVersion && savedVersionOf(loaded, rulesVersion)) || loaded
  const unit = vsUnitIdOf(release, catalogueId, entryId)
  const defined = unit && vsDefinitionsOf(release)?.get('unit', unit)
  return defined ? vsUnitName(defined) : RETIRED_DATASHEET_NAME
}

/**
 * What a saved pick nothing builds is called in the list's checks, as its saved change names it (`savedSelectionErrors`):
 * its kept record's name, else its saved datasheet's, never its ID.
 */
const unbuiltNameOf = (
  loaded: LoadedCatalogue,
  data: Pick<PriceInput, 'catalogueId'>,
  names: ImportNames['datasheetNames'] | undefined,
  saved: PriceInput['units'][number],
) => servedFrozenPick(saved)?.name ?? savedDatasheetName(loaded, names, data.catalogueId, saved.entryId, saved.rulesVersion)

/** A saved selection the data no longer offers, with the choices resetting it takes where it is a choice. */
type SavedChange = {
  entryId: string
  entryName: string
  message: string
  unavailable?: UnavailableSelection[]
  /** The positions of the saved picks an unbuilt datasheet's error stands for, as copies can carry different names. */
  picks?: number[]
}

function savedSelectionErrors(
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  loaded: LoadedCatalogue,
  names?: ImportNames['datasheetNames'],
): SavedChange[] {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const problems = selectionProblems(data, picked, loaded)
  // A choice dropped because the list doesn't buy its Detachment says which Detachment it needs, not to reselect it.
  const needsByProblem = new Map(unboughtSelections(loaded, data, picked).map(({ problem, needs }) => [problemKey(problem), needs]))
  const needsOf = (problem: (typeof problems)[number]) => needsByProblem.get(problemKey(problem)) ?? null
  const unavailable = new Set(problems.flatMap((problem) => (needsOf(problem) ? [] : [problem.pickIndex])))
  // Copies of one datasheet may each be named by the rules version they were saved in: each name is said once, with the
  // picks it stands for, so a card and the setup review name every copy from its own pick.
  const missing = new Map<string, SavedChange & { picks: number[] }>()
  return data.units.flatMap((saved, key): SavedChange[] => {
    const unit = byKey.get(key)
    // An unoffered datasheet is still built, so it counts towards the list's points and caps until it is replaced.
    if (!unit || !isOfferedToLists(loaded, pickBookOf(data.catalogueId, saved.catalogueId), saved.entryId)) {
      // One the catalogue no longer builds but keeps as last built is said by its record's name, as a unit to reselect;
      // kept copies of one name join one error, as unbuilt ones do, so every copy's card still reads from its own pick.
      const frozen = unit ? undefined : servedFrozenPick(saved)
      const entryName = frozen?.name ?? savedDatasheetName(loaded, names, data.catalogueId, saved.entryId, saved.rulesVersion)
      const message = frozen ? SAVED_CHOICE_UNAVAILABLE : SAVED_DATASHEET_UNAVAILABLE
      const said = missing.get(JSON.stringify([saved.entryId, entryName, message]))
      if (said) {
        said.picks.push(key)
        return []
      }
      const change = { entryId: saved.entryId, entryName, message, picks: [key] }
      missing.set(JSON.stringify([saved.entryId, entryName, message]), change)
      return [change]
    }
    // Errors are said once per datasheet, so each carries what every copy needs reset.
    const copies = problems.filter((problem) => problem.entryId === saved.entryId)
    const needed = new Set(
      problems.flatMap((problem) => {
        const message = problem.pickIndex === key ? needsOf(problem) : null
        return message ? [message] : []
      }),
    )
    return [
      ...(unavailable.has(key)
        ? [
            {
              entryId: saved.entryId,
              entryName: unit.name,
              message: SAVED_CHOICE_UNAVAILABLE,
              unavailable: copies.filter((problem) => !needsOf(problem)),
            },
          ]
        : []),
      ...[...needed].map((message) => ({
        entryId: saved.entryId,
        entryName: unit.name,
        message,
        unavailable: copies.filter((problem) => needsOf(problem) === message),
      })),
    ]
  })
}

/**
 * The picks the catalogue no longer builds that are kept as last built (`servedFrozenPick`), by position. Each counts at its
 * frozen points and reads as a unit to reselect (`savedSelectionErrors`); it stands in no force and in none of the list's
 * checks, as it has no build for them to read.
 */
function frozenPicksOf(data: PriceInput, picked: readonly { key: number }[]): ReadonlyMap<number, FrozenPick> {
  const built = new Set(picked.map((unit) => unit.key))
  return new Map(
    data.units.flatMap((pick, key) => {
      const frozen = built.has(key) ? undefined : servedFrozenPick(pick)
      return frozen ? [[key, frozen] as const] : []
    }),
  )
}
const frozenPointsOf = (frozen: ReadonlyMap<number, FrozenPick>) => [...frozen.values()].reduce((total, pick) => total + pick.points, 0)

function selectionProblems(data: PriceInput, picked: ReturnType<typeof rosterForces>['picked'], loaded: LoadedCatalogue) {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const saved = data.units.map((pick, key) => (byKey.get(key)?.vs ? { entryId: pick.entryId } : pick))
  // A VS pick built without its VS Data loadout where VS Data defines its datasheet names what this release no longer
  // holds, as retired wargear, and is built by the catalogue instead: its datasheet's default, or the older catalogue
  // choices a translation kept beside it, neither of which is what it was saved as (#2657). So it is reported, and
  // resetting it takes the unit's first VS pick, or none where the builder now adds its datasheet by the catalogue. One
  // whose datasheet has left VS Data is no longer offered, so it is reported as a datasheet to replace instead. One saved
  // in another rules version is left to that version's release, which a device's main thread cannot read.
  const lost = data.units.flatMap((pick, pickIndex) => {
    const unit = byKey.get(pickIndex)
    if (!pick.vs || !unit || pick.rulesVersion) return []
    const definitions = vsDefinitionsOf(loaded)
    // In the book the builder read it in (`buildPick`), as a pick saved under a rules version's prefix of its book.
    const book = { catalogueId: pickBookOf(data.catalogueId, pick.catalogueId), detachmentIds: data.detachmentIds }
    const vsUnit = definitions && vsUnitIdOf(loaded, book.catalogueId, pick.entryId)
    if (!definitions || !vsUnit) return []
    // Where its loadout no longer reads, it stands as its first VS pick instead (`buildPick`).
    if (vsPickReadIn(definitions, vsUnit, pick.vs)) return []
    const vs = vsFirstPickOf(loaded, book, pick.entryId) ?? vsFirstPickOf(loaded, data, pick.entryId)
    return [{ pickIndex, entryId: pick.entryId, kind: 'vs' as const, ...(vs ? { vs } : {}) }]
  })
  const found = [...unavailableRosterSelections(saved, picked), ...lost]
  // Each Enhancement or Upgrade built without because the list doesn't buy it is its own problem, beside any other.
  const said = new Set(found.map(problemKey))
  return [...found, ...unboughtSelections(loaded, data, picked).flatMap(({ problem }) => (said.has(problemKey(problem)) ? [] : [problem]))]
}

/** A problem by its pick and what of it: the choice or spread group and option, so no two collide. */
const problemKey = (problem: { pickIndex: number; kind: string; key?: string; optionId?: string }) =>
  JSON.stringify([problem.pickIndex, problem.kind, problem.key ?? null, problem.optionId ?? null])

/**
 * Each Enhancement or Upgrade a pick is built without because its list doesn't buy its Detachment (`boughtEnhancements`),
 * with what it needs in the records' words: a catalogue choice or spread drops it, and a VS Data pick, read in the release
 * that built it, resets to the pick without it.
 */
function unboughtSelections(loaded: LoadedCatalogue, data: PriceInput, picked: ReturnType<typeof rosterForces>['picked']) {
  const bought = boughtEnhancements(loaded, data)
  const current = loaded.vsRoster
  if (!bought || !current) return []
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  return data.units.flatMap((pick, pickIndex) => {
    // Read in the release that built the pick, as building read it: a VS Data pick's own, else the current one.
    const unit = byKey.get(pickIndex)
    const release = (unit?.vs?.rulesVersion ? loaded.vsRosterIn?.(unit.vs.rulesVersion) : current) ?? current
    const optionNeeds = (option: string) => unboughtEnhancementNeeds(release, { option })
    const kept = withBoughtChoices(bought, release, pick)
    const choices = Object.entries(pick.choices ?? {}).flatMap(([key, optionId]) =>
      kept.choices?.[key] === optionId
        ? []
        : [{ problem: { pickIndex, entryId: pick.entryId, kind: 'choice' as const, key, optionId }, needs: optionNeeds(optionId) }],
    )
    const spreads = Object.entries(pick.spreads ?? {}).flatMap(([key, options]) =>
      Object.entries(options).flatMap(([optionId, count]) =>
        count === 0 || kept.spreads?.[key]?.[optionId] !== undefined
          ? []
          : [{ problem: { pickIndex, entryId: pick.entryId, kind: 'spread' as const, key, optionId }, needs: optionNeeds(optionId) }],
      ),
    )
    const enhancement = pick.vs?.enhancement
    if (!enhancement || !unit?.vs || unit.vs.unit.enhancement || bought.vs(release, enhancement)) return [...choices, ...spreads]
    const { enhancement: _dropped, ...vs } = pick.vs!
    return [
      { problem: { pickIndex, entryId: pick.entryId, kind: 'vs' as const, vs }, needs: unboughtEnhancementNeeds(release, { enhancement }) },
      ...choices,
      ...spreads,
    ]
  })
}

/**
 * The list as its costs read it: holding only the Detachments it buys (`boughtDetachmentIds`), its borrowed one included.
 * Its cost rows read this; the catalogue's trees, VS Data's placement and checks read the list as it is stored, and its
 * Enhancements are each build's to decide (`withBoughtEnhancements`).
 */
function costsOf(loaded: LoadedCatalogue, list: PriceInput): PriceInput {
  const detachmentIds = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds)
  const borrowed = list.borrowedDetachmentId ? boughtDetachmentIds(loaded, list.catalogueId, [list.borrowedDetachmentId]) : []
  const borrowedDetachmentId = list.borrowedDetachmentId && borrowed.length ? list.borrowedDetachmentId : null
  return detachmentIds === list.detachmentIds && borrowedDetachmentId === (list.borrowedDetachmentId ?? null)
    ? list
    : { ...list, detachmentIds, borrowedDetachmentId }
}

export function unavailablePriceSelections(data: PriceInput, loaded: LoadedCatalogue | null) {
  if (isPatrolList(data)) return []
  if (!loaded) return unavailableRosterSelections(data.units, [])
  const { selections } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  return selectionProblems(data, rosterForces(loaded, data, selections).picked, loaded)
}

// A book's name as its rules version serves it, else as BSData last named it (`frozenBookName`), which names a book with no
// datasheets too, as the catalogue's tree did: the served books leave such a book out, and its Detachment's card
// dispositions are found by that name.
const bookNameOf = (loaded: LoadedCatalogue, catalogueId: string) => bookNameIn(loaded, catalogueId) ?? frozenBookName(catalogueId) ?? ''

const factionNameOf = (loaded: LoadedCatalogue, catalogueId: string, rules: Pick<LoadedRules, 'factionNames'> | null | undefined) =>
  factionDisplayName(bookNameOf(loaded, catalogueId), rules?.factionNames)

/**
 * A list's total and display name. Saved names need no new label; legacy unnamed
 * rows get one from the same evaluated units used to total their points.
 */
export function calculateRosterTotals(
  data: PriceInput,
  loaded: LoadedCatalogue | null,
  loadedRules: Pick<LoadedRules, 'factionNames'> | null,
  storedName = '',
) {
  if (!loaded) return null
  if (isPatrolList(data)) {
    const patrol = listPatrol(loaded, data)
    return patrol && { points: 0, label: storedName || patrol.name }
  }
  const costs = costsOf(loaded, data)
  const { chosen: stored, selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const chosen = stored.filter((option) => costs.detachmentIds.includes(option.id))
  const { picked, vsPrices } = rosterForces(loaded, data, detachmentSelection, sharedBuiltUnitsFor(loaded))
  // A pick kept as last built counts at its frozen points; any other saved change leaves the list without a total.
  const frozen = frozenPicksOf(data, picked)
  if (savedSelectionErrors(data, picked, loaded).some((change) => !change.picks?.every((key) => frozen.has(key)))) return null
  const { points: unitPoints, adjustment, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices)
  // A pick nothing prices leaves the list without a total.
  if (unpriced.size) return null
  return {
    points: adjustment + frozenPointsOf(frozen),
    label:
      storedName ||
      rosterLabel({
        factionName: factionNameOf(loaded, data.catalogueId, loadedRules),
        detachmentNames: chosen.map((option) => option.name),
        limit: data.limit,
        units: labelUnitsOf(picked, unitPoints),
      }),
  }
}

/**
 * What a saved list is priced as, built in one place.
 *
 * Every field here changes what the price is allowed to answer, so a caller that
 * assembles its own literal can silently drop one: a missing borrow leaves the
 * borrowed disposition out of the allowed set, and `resolveDisposition` then
 * drops the borrowed card without reporting anything. Callers pass the saved
 * list, not a shape they built themselves.
 */
export function savedRosterPriceInput(saved: {
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string | null
  limit: number
  picks: PriceInput['units']
  waivedRules?: PriceInput['waivedRules']
  optionalRules?: PriceInput['optionalRules']
  borrowedDetachmentId?: string | null
}): PriceInput {
  return {
    catalogueId: saved.catalogueId,
    detachmentIds: [...saved.detachmentIds],
    disposition: saved.disposition,
    borrowedDetachmentId: saved.borrowedDetachmentId ?? null,
    limit: saved.limit,
    units: saved.picks,
    waivedRules: saved.waivedRules,
    optionalRules: saved.optionalRules,
  }
}

type SpecialOption = { id: string; name: string }

function specialKind(choice: UnitChoice, upgradeOption: (option: SpecialOption) => boolean) {
  if (!/enhancement|upgrade/i.test(choice.name)) return null
  return choiceOptionsForPricing(choice).every(upgradeOption)
    ? ('upgrade' as const)
    : /enhancement/i.test(choice.name)
      ? ('enhancement' as const)
      : null
}

function calculatePointsRoster(
  data: PriceInput,
  loaded: LoadedCatalogue | null,
  rules: LoadedRules | null,
  /** `export` is `full` with each unit's models by kind as a list writes them (`modelKindLinesOf`). */
  mode: 'full' | 'assessment' | 'export',
  unitCache?: Map<string, BuiltUnit | null>,
) {
  if (!loaded) return null
  // The list holds every Detachment it stored, which the catalogue evaluates and VS Data places and checks; it pays for,
  // and takes the rules of, only those its book offers (`costsOf`).
  const costs = costsOf(loaded, data)

  // Enhancements and unit limits can depend on the detachment already being in
  // the roster when units are expanded.
  const { chosen: stored, selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const chosen = stored.filter((option) => costs.detachmentIds.includes(option.id))
  const factionSlug = routeSlug(bookNameOf(loaded, data.catalogueId))
  const factionName = factionNameOf(loaded, data.catalogueId, rules)
  const rulesId = rulesFaction(rules, factionSlug)
  const references = rules?.detachmentReferences.get(rulesId)
  const details = rules?.detachmentDetails.get(rulesId)
  const detailFor = (option: (typeof chosen)[number]) => detachmentNamed(details, option.name)
  const referenceFor = (option: (typeof chosen)[number]) => detachmentNamed(references, option.name)
  // A faction that takes no Detachment, as a Titan army does, plays its own dispositions whatever its list holds.
  const withoutDetachments = vsDataWithoutDetachments(loaded.vsRoster, data.catalogueId)
  const allowedDispositions = withoutDetachments ?? [
    ...new Set(chosen.flatMap((option) => detachmentDispositions(loaded, referenceFor(option), option))),
  ]
  const purchased = chosen.map((option) => ({
    id: option.id,
    name: option.name,
    points: vsMfmDetachment(loaded.vsPoints, option.id)?.dp ?? null,
  }))
  // The King of the Colosseum optional rule. The borrowed detachment is never added to the
  // roster, so it brings no rules, enhancements or stratagems: it sells its Force
  // Disposition and nothing else, for the detachment points this roster left unspent. An
  // unaffordable or unpriced borrow grants nothing, so an illegal list cannot quietly
  // play a mission matchup it did not pay for.
  // A faction that takes no Detachment, as a Titan army does, borrows none either.
  const takesNone = withoutDetachments !== null
  const borrowedDetachment =
    costs.borrowedDetachmentId && !takesNone
      ? (rosterDetachments(loaded, data.catalogueId, [costs.borrowedDetachmentId]).chosen[0] ?? null)
      : null
  const borrowedPoints = borrowedDetachment ? (vsMfmDetachment(loaded.vsPoints, borrowedDetachment.id)?.dp ?? null) : null
  const ownPoints = purchased.some((option) => option.points === null)
    ? null
    : purchased.reduce((total, option) => total + (option.points ?? 0), 0)
  // VS Data's check says a faction that takes no Detachment borrows none, so the borrow raises nothing more here.
  const borrowedError = takesNone
    ? null
    : borrowedDispositionError(
        data.limit,
        data.optionalRules,
        { points: ownPoints },
        data.borrowedDetachmentId ? { points: borrowedPoints } : null,
      )
  const borrowedDispositions =
    borrowedError || !borrowedDetachment ? [] : detachmentDispositions(loaded, referenceFor(borrowedDetachment), borrowedDetachment)
  const disposition = resolveDisposition([...allowedDispositions, ...borrowedDispositions], data.disposition)
  const detachmentSpecials = chosen.map((option) => {
    const detail = detailFor(option)
    return { option, detail, described: describedEnhancements(option, detail) }
  })
  const mfmDetachments = chosen.flatMap((option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [])
  // A Detachment's rules are read by the facts VS Data holds for each rule it names, by its ID (`named`): the units they
  // keep out of the Strategic Reserves cap and the units they let the player pick as the battle begins. Only one VS Data
  // holds facts for every rule of (`vsRules`) knows them all. An Enhancement's reads its own description either way.
  const detachmentRuleReads = detachmentSpecials.map((special) => {
    const named = loaded.vsRoster?.facts ? vsDetachmentRules(loaded, data.catalogueId, special.option.id) : null
    return {
      ...special,
      named: named ?? [],
      // A `reserves` block VS Data leaves unresolved may exempt any unit, which no fact stands for, even where VS Data
      // holds no facts for another of its rules.
      reserveUnread: named?.some(({ facts }) => facts?.reserveUnread) ?? false,
      vsRules: named?.every(({ facts }) => facts) ? named : null,
    }
  })
  // What an Enhancement or Upgrade does outside a fight, whether it frees its bearer's unit from the Strategic Reserves cap
  // and the units it lets the player pick as the battle begins, is its VS Data record's alone, never its words'. One VS
  // Data has not read, or whose reserves it leaves unresolved, may exempt its bearer, so the cap goes unchecked.
  const specialFacts = (vsDataId: string) => vsRecordFactsOf(loaded, `ability:${vsDataId}`)
  const reserveRead = (vsDataId: string) => {
    const facts = specialFacts(vsDataId)
    return Boolean(facts) && !facts?.reserveUnread
  }
  const ruleAndSpecialFactsComplete =
    Boolean(rules) &&
    detachmentRuleReads.every(({ option, vsRules, reserveUnread }) => {
      if (reserveUnread || !vsRules) return false
      // Every Enhancement and Upgrade the Detachment's record lists, as any of them may be taken.
      const record = vsDetachmentRecord(loaded, null, option.id)
      return Boolean(record) && (record?.enhancements ?? []).every(({ id }) => reserveRead(id))
    })
  const reserveExemptionSelectors = detachmentRuleReads.flatMap(({ named }) => named.flatMap(({ facts }) => facts?.reserveSelectors ?? []))
  const enhancementDescriptions = new Map(detachmentSpecials.flatMap(({ described }) => [...described]))
  // Whose an enhancement or upgrade is, so its summary reads as that detachment's: the one chosen detachment whose card
  // prints its name, else the list's only one.
  const enhancementDetachment = (name: string) => {
    const printing = detachmentSpecials.filter(({ detail }) =>
      [...(detail?.enhancements ?? []), ...(detail?.upgrades ?? [])].some((enhancement) => cardName(enhancement.name) === cardName(name)),
    )
    const candidates = printing.length ? printing : detachmentSpecials
    return candidates.length === 1 ? candidates[0]!.option.id : undefined
  }
  // The one chosen detachment the frozen maps file an enhancement or upgrade option under, and its VS Data record there.
  const vsDataEnhancement = (optionId: string) => {
    const filed = chosen.flatMap((option) => {
      const vsDataId = loaded.vsPoints?.detachments[option.id]?.enhancementIds?.[optionId]
      return vsDataId ? [{ detachment: option.id, vsDataId }] : []
    })
    return filed.length === 1 ? filed[0] : undefined
  }
  // The option IDs an alert saved before VS Data keys it by, so the option's bell finds that alert (`subjectReminder`).
  const savedIds = (enhancement: string) => {
    const mergedIds = savedEnhancementIds(loaded, enhancement)
    return mergedIds.length ? { mergedIds } : {}
  }
  // The Enhancements a chosen Detachment gives a VS pick on its own (`holdsAutomatically`), as Pantheon of Woe gives each
  // C'tan Shard of the Deceiver its Singularity Matrix, with the Detachment that gives each.
  const automaticEnhancements = (vs: NonNullable<BuiltUnit['vs']>) => {
    const definitions = vsDefinitionsIn(loaded, vs)
    if (!definitions) return []
    return chosen.flatMap((option) => {
      const vsDataId = loaded.vsRoster?.detachments[option.id]
      const detachment = vsDataId ? definitions.get('detachment', vsDataId) : undefined
      if (!detachment) return []
      return (detachment.data.enhancements ?? []).flatMap((id) => {
        const enhancement = definitions.get('enhancement', id)
        if (!enhancement || !holdsAutomatically(definitions, enhancement, vs.unit.unit)) return []
        const ref = { kind: 'enhancement' as const, faction: detachment.data.faction, detachment: detachment.id, enhancement: id }
        const price = pointsAt(definitions.points, ref)
        return [{ enhancement, detachment: option.id, points: price.ok ? price.points : 0 }]
      })
    })
  }
  const battleSizes = battleSizesOf(loaded)
  const budget = detachmentPointBudget(data.limit, battleSizes)
  const spent = purchased.reduce((total, option) => total + (option.points ?? 0), 0)
  const upgradeNames = new Set([
    ...detachmentSpecials.flatMap(({ detail }) => detail?.upgrades.map((upgrade) => cardName(upgrade.name)) ?? []),
    ...mfmDetachments.flatMap(
      (detachment) => detachment.enhancements?.filter((entry) => isUpgrade(entry.name)).map((entry) => cardName(entry.name)) ?? [],
    ),
  ])
  // A VS pick's options are VS Data's own records, which the frozen maps file nothing by, so an upgrade is read by name.
  const upgradeOption = (option: SpecialOption) => upgradeNames.has(cardName(option.name))
  // The Detachments, borrowed or held, a Titan army holds but doesn't buy.
  const titanHeld =
    data.detachmentIds.length - costs.detachmentIds.length + (data.borrowedDetachmentId && !costs.borrowedDetachmentId ? 1 : 0)
  const detachmentError = !loaded.factions.some((faction) => faction.id === data.catalogueId)
    ? 'This roster uses a replaced faction catalogue. Choose a current faction and detachment.'
    : withoutDetachments && titanHeld
      ? // A Titan army takes none, so there is no current one to choose; the setup dialog says it in these words, where
        // VS Data's checker, which reads the list as stored, doesn't already say it takes no Detachment.
        vsDataPlaces(loaded.vsRoster, data)
        ? null
        : `This roster has ${titanHeld === 1 ? 'a detachment' : 'detachments'}, which this army cannot take.`
      : chosen.length !== data.detachmentIds.length
        ? 'This roster has a detachment that is no longer available. Choose a current detachment.'
        : detachmentPointsError(purchased, budget, data.waivedRules)

  const { picked, roster, vsPrices } = rosterForces(loaded, data, detachmentSelection, unitCache ?? sharedBuiltUnitsFor(loaded))
  // Each pick stands in the list's selections after its Detachments, by its own ID (`rosterSelectionOf`), which its
  // abilities, grants and battle-setup picks read at, as its sheet reads them.
  const selections = [...roster, ...picked.map((unit) => rosterSelectionOf(unit.entryId))]
  const pickAt = new Map(picked.map((unit, at) => [unit, roster.length + at] as const))
  // The fielded reads a list's attachments ask about, which its check outside pricing shares (`rosterAttachmentErrors`).
  const reads = fieldedReadsOf(loaded, data, picked)
  const { vsKeywordsAt, ownSelectionsOf, fieldedNamesOf } = reads
  const unitKeywordsOf = reads.keywordsOf
  const grantKeywordsOf = reads.grantKeywordsOf
  const catalogueOfUnit = (unit: (typeof picked)[number]) => unitCatalogueId(data, unit)
  const placeOf = (unit: (typeof picked)[number]) => pickAt.get(unit)!
  const { points: unitPoints, printed: printedPoints, adjustment, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices)
  // A pick kept as last built counts at its frozen points; any other saved pick nothing builds, at VS Data's price,
  // while the list reports it unavailable.
  const frozen = frozenPicksOf(data, picked)
  const points = adjustment + frozenPointsOf(frozen) + unbuiltPointsOf(loaded, costs, picked, frozen)
  // VS Data's ally points limits count what each unit costs the list.
  // A pick read in its saved rules version is checked there on its own, and by its datasheet in the list's.
  const checkedUnits = picked.map((unit) => ({
    ...unit,
    vs: unit.vs.rulesVersion ? undefined : unit.vs.unit,
    points: unitPoints.get(unit.key) ?? 0,
  }))
  // Legality reads the list as stored, so a Detachment it holds but doesn't buy, borrowed or not, is refused; only those it
  // buys give its units keywords.
  const vsChecked = vsDataCheck(loaded.vsRoster, withBought(loaded, data), checkedUnits)
  const vsData = vsChecked?.errors ?? null
  // Only King of the Colosseum's construction rules need contextual datasheet stats.
  const vsShelfReadAt = vsPickShelfReadFor(loaded, data, vsUnitsOf(data, picked))
  const constructionUnits = isKotcLimit(data.limit)
    ? picked.map((unit) => {
        // A VS pick's keywords are VS Data's, given by its Detachment as the War Dogs' BATTLELINE in a Houndpack Lance;
        // its Toughness is the datasheet's printed one, read from its VS Data unit's stat lines (`constructionFactsOf`).
        const vsKeywords = vsKeywordsAt(unit.key)
        const sheet = vsKeywords ? constructionFactsOf(loaded, catalogueOfUnit(unit), unit.entryId) : null
        return {
          entryId: unit.entryId,
          name: unit.name,
          // One VS Data places in no list reads none but those the list's Detachments give it.
          keywords: vsKeywords ?? fieldedNamesOf(unit, []),
          toughness: sheet?.toughness ?? null,
          warlord: hasWarlordToggle(unit.toggles),
        }
      })
    : []
  const pickedByKey = new Map(picked.map((unit) => [unit.key, unit]))
  // The one attachment index a list reads, its card and its check alike: the roster's book's (`attachmentIndexFor`).
  const attachmentIndex = attachmentIndexFor(loaded, data.catalogueId)
  const attachedByHost = groupBy(data.units.keys(), (key) => attachmentHost(data.units, key))
  const specialsByKey = new Map(
    picked.map((unit) => [
      unit.key,
      // A pick taking none of its own still names those VS Data's Detachments give it on their own, as Pantheon of Woe's
      // Singularity Matrix on the C'tan Shard of the Deceiver (`automaticEnhancements`).
      vsSpecials(
        loaded,
        unit.vs,
        automaticEnhancements(unit.vs).map(({ enhancement }) => enhancement),
      ),
    ]),
  )
  // The VS Data record of each Enhancement and Upgrade a pick holds, under the name the list holds it by (`specialsByKey`).
  const heldRecordsOf = (unit: (typeof picked)[number]): { name: string; vsDataId: string }[] => {
    const specials = specialsByKey.get(unit.key)!
    const vsDataId = unit.vs.unit.enhancement
    const automatic = automaticEnhancements(unit.vs).map(({ enhancement }) => ({ name: enhancement.name, vsDataId: enhancement.id }))
    // `vsSpecials` names the one it takes first among its kind.
    const upgrade = vsDataId && vsDefinitionsIn(loaded, unit.vs)?.get('enhancement', vsDataId)?.data.type === 'upgrade'
    const own = vsDataId ? [{ name: (upgrade ? specials.upgrades : specials.enhancements)[0] ?? vsDataId, vsDataId }] : []
    return uniqueBy([...own, ...automatic], (record) => record.vsDataId)
  }
  const heldRecordsByKey = new Map(picked.map((unit) => [unit.key, heldRecordsOf(unit)]))
  // Core rules: no unit, attached units included, has more than one enhancement, and an upgrade is one.
  // A pick kept as last built holds the Enhancements and Upgrades its record names, which still count.
  const enhancementsPerUnitErrors = [...attachedByHost].flatMap(([host, keys]) => {
    const held = keys.reduce((total, key) => {
      const specials = specialsByKey.get(key) ?? frozen.get(key)
      return total + (specials ? specials.enhancements.length + specials.upgrades.length : 0)
    }, 0)
    const unit = data.units[host]
    if (held <= 1 || !unit) return []
    const entryName = pickedByKey.get(host)?.name ?? unbuiltNameOf(loaded, data, rules?.importNames?.datasheetNames, unit)
    return [{ entryId: unit.entryId, entryName, message: `has ${held} enhancements, but a unit, attached or not, can have only one` }]
  })

  // King of the Colosseum's own cap counts what VS Data's checker counts at every other size. A pick read in its saved
  // rules version counts the Enhancement it was built with. A list with no count to read is held to no cap.
  const enhancementsHeld =
    vsChecked && isKotcLimit(data.limit)
      ? (countedEnhancements(vsChecked.definitions, { ...vsChecked.roster, units: picked.map((unit) => unit.vs.unit) }) ?? 0)
      : 0
  // VS Data says which Detachments a unit needs wherever it places the list, so the catalogue's locks stand only beside none.
  const detachmentLocks = vsData === null ? detachmentLockErrors(loaded, data, picked) : []
  // A saved choice or datasheet the data no longer offers: the list is priced as it can now be built instead.
  const savedChanges: SavedChange[] = savedSelectionErrors(data, picked, loaded, rules?.importNames?.datasheetNames)
  // The list's attachment check, which the simulator reads too (`attachmentErrorsAt`), each error said once.
  const placedAttachmentErrors = listAttachmentErrorsOf(loaded, data, picked, reads, rules?.importNames?.datasheetNames)
  const attachmentErrorsSaidOnce = uniqueBy(
    placedAttachmentErrors.map(({ position: _position, kind: _kind, ...error }) => error),
    errorKey,
  )
  // A link to itself or to no unit is damage to the saved list, not a rule it breaks.
  const attachmentProblems = placedAttachmentErrors.map(({ position, kind: _kind, ...error }) => {
    const host = data.units[position]?.attachedTo
    return host !== undefined && (host === position || !data.units[host]) ? error : { ...error, waivable: true as const }
  })
  const reported = [
    ...savedChanges,
    ...picked.flatMap((unit) => (unpriced.has(unit.key) ? [{ entryId: unit.entryId, entryName: unit.name, message: UNPRICED_PICK }] : [])),
    ...attachmentProblems,
    // King of the Colosseum's own Detachment count, which the player can waive, stands for VS Data's, and a list waiving
    // its Warlord rule is not asked to name the model that must be its Warlord.
    ...(vsData
      ? [
          ...vsData.filter(
            (error) =>
              !(isKotcLimit(data.limit) && error.message === 'needs one to three Detachments') &&
              !(isUnnamedWarlordError(error) && !enforces(data.waivedRules, isKotcLimit(data.limit) ? 'kotc-warlord' : 'warlord')),
          ),
          ...waivable(vsDataUnofferedAllies(loaded, data.catalogueId, picked)),
        ]
      : waivable(vsDataRefusedUnits(loaded, data, picked))),
    ...(isKotcLimit(data.limit)
      ? kotcViolations(stored.length, constructionUnits, data.limit, data.waivedRules ?? [], enhancementsHeld)
      : []),
    ...(!isKotcLimit(data.limit) && enforces(data.waivedRules, 'warlord') ? armyWarlordErrors(picked) : []),
    ...waivable(detachmentLocks),
    ...(vsData === null ? vsPickErrors(loaded.vsRoster, withBought(loaded, data), checkedUnits) : []),
    ...savedVersionErrors(loaded, data, picked, checkedUnits),
    ...waivable(enhancementsPerUnitErrors),
  ]
  // One fact, said once. A limit on a shared entry is broken by each selection of it,
  // and every one of them reports the same sentence about the same count.
  const errors = uniqueBy(reported, errorKey)
  const army = armyIds(
    picked.map((unit) => unit.entryId),
    data.detachmentIds,
  )

  if (mode === 'assessment')
    return {
      kind: 'assessment' as const,
      points,
      detachments: purchased,
      detachmentError,
      errors,
      units: picked.map((unit) => {
        const { enhancements, upgrades } = specialsByKey.get(unit.key)!
        return { key: unit.key, size: { models: unit.size.models }, enhancements, upgrades, wargear: unit.vs.wargear }
      }),
    }

  // The units a rule lets the player pick as the battle begins for its deployment ability, which battle setup offers: a
  // chosen detachment's rule, or one of a unit's own abilities, wargear or Enhancements.
  const offeredPicks = uniqueBy(
    [
      // A pick is saved under its rule's name, which is VS Data's.
      ...detachmentRuleReads.flatMap(({ named }) =>
        named.flatMap(({ name, facts }) => (facts?.pickedGrants ?? []).map((grant) => ({ rule: name, grant }))),
      ),
      ...picked.flatMap((unit) => [
        ...offeredPicksIn(loaded, catalogueOfUnit(unit), unit.entryId, {
          selections,
          unitSelectionIndex: placeOf(unit),
          // A pick in a unit every pick of which is built offers what the abilities it holds offer (`vsOnlyAt`).
          ...((attachedByHost.get(attachmentHost(data.units, unit.key)) ?? []).every((key) => pickedByKey.has(key))
            ? { vsAtSelection: { [placeOf(unit)]: unit.vs.unit } }
            : {}),
        }),
        ...(heldRecordsByKey.get(unit.key) ?? []).flatMap(({ name, vsDataId }) =>
          (specialFacts(vsDataId)?.pickedGrants ?? []).map((grant) => ({ rule: name, grant })),
        ),
      ]),
    ],
    (offered) => JSON.stringify(offered),
  )
  // One pick a rule for each unit, as a pick names its rule alone.
  const grantPicksFor = (keywords: readonly string[]): GrantPick[] =>
    uniqueBy(
      offeredPicks.flatMap(({ rule, grant }) => {
        const [ability] = grantedDeployment({ name: grant.ability, ...(grant.core ? { core: grant.core } : {}) })
        if (!ability || (grant.recipients.length && !grant.recipients.some((selector) => matchesKeywordSelector(selector, keywords))))
          return []
        return [{ rule, ability, ...pickBounds(grant) }]
      }),
      (pick) => pick.rule,
    )
  return {
    kind: 'full' as const,
    unitLimits: data.includeUnitLimits
      ? // Every way of adding a unit asks these, so a datasheet lists may not take has none; a held copy is still counted.
        unitIdsIn(loaded, data.catalogueId, { battleSize: data.limit, waivedRules: data.waivedRules, nonMatchedPlay: true })
          .filter((id) => isOfferedToLists(loaded, data.catalogueId, id))
          .map((id) => ({
            id,
            ...contextualUnitLimit(loaded, data.catalogueId, id, data.limit, data.waivedRules ?? [], vsChecked),
            vs: vsFirstPickOf(loaded, data, id),
            // Copies of one unit count together, whichever of its entry IDs each is held by.
            listedAs: listedAsIn(loaded, data.catalogueId).get(id),
          }))
      : undefined,
    revision: loaded.revision,
    edition: loaded.edition ? { id: loaded.edition.id, name: loaded.edition.name, status: loaded.edition.status } : undefined,
    // Folded here rather than in the browser so a battle snapshot, a library row and
    // the field's own placeholder all read the one answer.
    label: rosterLabel({
      factionName,
      detachmentNames: chosen.map((option) => option.name),
      limit: data.limit,
      units: labelUnitsOf(picked, unitPoints),
    }),
    detachment: chosen[0]?.name ?? null,
    detachments: purchased,
    detachmentPointBudget: budget,
    detachmentPointsSpent: spent,
    detachmentPointsOver: Boolean(detachmentError),
    detachmentError,
    disposition,
    dispositions: [...allowedDispositions, ...borrowedDispositions],
    borrowedDetachment: borrowedDetachment?.name ?? null,
    borrowedError,
    /** Whether every unit was built as saved, rather than with something the data no longer offers set aside. */
    builtAsSaved: !savedChanges.length,
    /** The list's attachment errors alone, as its check reads them, which the simulator reads too. */
    attachmentErrors: attachmentErrorsSaidOnce,
    strategicReserveFactsComplete:
      ruleAndSpecialFactsComplete && [...heldRecordsByKey.values()].every((held) => held.every(({ vsDataId }) => reserveRead(vsDataId))),
    points,
    errors,
    unhandled: savedVersionNotes(loaded, picked),
    selections,
    units: picked.map((unit) => {
      const catalogueId = catalogueOfUnit(unit)
      const unitSelectionIndex = placeOf(unit)
      const unitKeywords = unitKeywordsOf(unit)
      const host = attachmentHost(data.units, unit.key)
      const companions = (attachedByHost.get(host) ?? []).flatMap((key) => {
        const companion = pickedByKey.get(key)
        return companion && companion !== unit ? [placeOf(companion)] : []
      })
      // The card reads the party the list's check does: the roster's book's index (`attachmentIndex`), its own selections.
      const built = remember(
        remember(builtAttachments, attachmentIndex, () => new WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>()),
        unit.source,
        () => attachmentPartyOf(unit.entryId, attachmentIndex, ownSelectionsOf(unit)),
      )
      // Each copy with the wargear it carries, which a host its own wargear gives or takes away asks about.
      const carried = carriedNamesOf(ownSelectionsOf(unit))
      const vsUnit = loaded.vs?.saved.unit(data.catalogueId, unit.entryId)
      const attachment = { ...built, attachment: inArmy(built.attachment, army, unitKeywords, carried), ...(vsUnit ? { vsUnit } : {}) }
      const hostPick = pickedByKey.get(host)
      // The place it takes in the unit it joins, which its card, its frozen row and its abilities all read (`roleOn`): the
      // unit it is attached to, named and keyworded as the list's check reads it, not the bodyguard at the end of a chain.
      const joined = data.units[unit.key]?.attachedTo
      const joinedPick = joined === undefined || joined === unit.key ? undefined : pickedByKey.get(joined)
      const joinRole =
        joinedPick && attachment.attachment
          ? roleOn(attachment.attachment, {
              name: joinedPick.name,
              keywords: unitKeywordsOf(joinedPick),
              vsUnit: loaded.vs?.saved.unit(data.catalogueId, joinedPick.entryId),
            })
          : undefined
      const others = (attachedByHost.get(host) ?? []).filter((key) => key !== unit.key)
      const abilityContext = {
        selections,
        unitSelectionIndex,
        companions,
        // The unit's VS picks, so one only VS picks make holds and is granted what VS Data's records say (`vsOnlyAt`).
        vsAtSelection: Object.fromEntries(
          (attachedByHost.get(host) ?? []).flatMap((key) => {
            const pick = pickedByKey.get(key)
            return pick ? [[placeOf(pick), pick.vs.unit] as const] : []
          }),
        ),
        ...(hostPick ? { host: placeOf(hostPick) } : {}),
        // It leads by the role the list's check gives it in this army, as the card shows it.
        leads: () => joinRole === 'leader',
        // The units it stands with as the list reads them, a unit with no catalogue tree among them.
        ...(others.length
          ? {
              attachedUnits: () =>
                others.flatMap((key) => {
                  const other = pickedByKey.get(key)
                  return other ? [{ keywords: grantKeywordsOf(other), names: [other.name], host: key === host }] : []
                }),
            }
          : {}),
        // A VS pick fields VS Data's models, which a grant to some of them is checked against.
        vsUnit: unit.vs.unit,
        // Read in the release that built it, as its grant keywords are (`grantKeywordsOf`).
        vsDefinitions: vsDefinitionsIn(loaded, unit.vs) ?? undefined,
        // Each pick holds its Detachment's grants by these.
        unitKeywords: grantKeywordsOf(unit),
        // The list buys its Detachments, whose rules' grants reach an allied pick too, from its own book.
        listCatalogueId: data.catalogueId,
      }
      const own = vsCoreAbilitiesOf(loaded, catalogueId, unit.entryId)
      const deployment = deploymentRules(
        contextualAbilityNamesIn(loaded, catalogueId, unit.entryId, abilityContext),
        own && {
          // A core ability its player took away deploys nothing; one another unit or a rule gives it still does.
          own: own.filter(({ ability }) => !unit.vs.unit.without?.includes(`core-ability:${ability}`)),
          granted: [
            ...contextualAbilitiesIn(loaded, catalogueId, unit.entryId, abilityContext, { ownRules: false }),
            ...vsEnhancementGrantsOf(loaded, unit.vs.unit),
            ...vsWargearGrantsOf(loaded, unit.vs.unit),
          ],
          removed: removedAbilitiesIn(loaded, abilityContext),
        },
      )
      // A unit already holding the ability has nothing to gain from the pick.
      const grantPicks = grantPicksFor(unitKeywords).filter(
        (pick) =>
          !(deployment.formationOptions as readonly string[]).includes(pick.ability) &&
          !(deployment.prebattleRules as readonly string[]).includes(pick.ability),
      )
      const { enhancements: selectedEnhancements, upgrades } = specialsByKey.get(unit.key)!
      const vsDefinitions = vsDefinitionsIn(loaded, unit.vs)
      // An Enhancement VS Data's checker would refuse the unit is not offered, though one already taken stays to be undone.
      const refused =
        vsData === null
          ? new Set<string>()
          : vsDataEnhancementsRefused(loaded.vsRoster, data, { ...unit, vs: unit.vs.rulesVersion ? undefined : unit.vs.unit })
      const describedChoices: ((typeof unit.choices)[number] & { kind?: 'enhancement' | 'upgrade' })[] = unit.choices.map((choice) => {
        // A pick's options are VS Data's, priced by it, a bundle naming what it holds. Every built pick was built from its
        // release's definitions (`buildPick`), so each reads them.
        const choiceOptions = choiceOptionsForPricing(choice).map((option) => {
          const inside = Object.entries(vsDefinitions?.get('wargear', option.id)?.data.includes ?? {})
          const pieceCounts = inside.map(([id, n]) => ({ name: vsDefinitions?.get('wargear', id)?.name ?? id, count: n * option.count }))
          return pieceCounts.length ? { ...option, pieces: pieceCounts.map((piece) => piece.name), pieceCounts } : option
        })
        const kind = specialKind(choice, upgradeOption)
        if (!kind) return { ...choice, options: choiceOptions }
        return {
          ...choice,
          kind,
          options: choiceOptions
            .filter((option) => option.count > 0 || !refused.has(option.id))
            .map((option) => {
              const description = findEnhancementDescription(enhancementDescriptions, chosen, option.name)
              const enhancement = vsDefinitions?.get('enhancement', option.id)
              const filed = enhancement
                ? {
                    detachment: chosen.find((detachment) => loaded.vsRoster?.detachments[detachment.id] === enhancement.data.detachment)
                      ?.id,
                    vsDataId: enhancement.id,
                  }
                : vsDataEnhancement(option.id)
              const detachment = filed?.detachment ?? enhancementDetachment(option.name)
              // An option known by its VS Data record reads its combat through that record, never another its words join; one
              // without words, as any whose words only a card printed, reads its combat and reminder from its record alone.
              const facts = filed && description === null ? vsRecordFactsOf(loaded, `ability:${filed.vsDataId}`) : undefined
              const combat =
                description === null ? facts?.combat : vsRuleCombatOf(loaded, filed ? `ability:${filed.vsDataId}` : undefined, description)
              // Words hold no recorded facts, so only a record's suggest a reminder.
              const reminder = description === null ? facts?.reminder : undefined
              return {
                ...option,
                description,
                keywordRules: rulesReferencedIn(
                  loaded,
                  [description],
                  [description ? undefined : filed && vsRecordFactsOf(loaded, `ability:${filed.vsDataId}`)],
                ),
                ...(detachment ? { detachment } : {}),
                ...(filed ? { vsDataId: filed.vsDataId, ...savedIds(filed.vsDataId) } : {}),
                // A device that holds no words judges the option in combat and suggests its reminder from these.
                ...(combat === undefined ? {} : { combat }),
                ...(reminder ? { reminder } : {}),
              }
            }),
        }
      })
      // An Enhancement a pick holds but takes no choice of is no choice to offer: one VS Data's Detachment gives it on its
      // own, as each C'tan's Singularity Matrix in Pantheon of Woe (`automaticEnhancements`), shows at VS Data's price.
      const offered = new Set(
        describedChoices.flatMap((choice) =>
          choice.kind === 'enhancement' ? choice.options.filter((option) => option.count > 0).map((option) => cardName(option.name)) : [],
        ),
      )
      const unforced = selectedEnhancements.filter((name) => !offered.has(cardName(name)))
      const automatic = unforced.length ? automaticEnhancements(unit.vs) : []
      const fixedEnhancements = unforced.flatMap((name) => {
        const given = automatic.find(({ enhancement }) => cardName(enhancement.name) === cardName(name))
        if (!given) return []
        const description = findEnhancementDescription(enhancementDescriptions, chosen, name)
        const { enhancement, detachment, points: price } = given
        return [
          {
            id: enhancement.id,
            name,
            // Shown at VS Data's price, never added to the unit's.
            points: price,
            description,
            keywordRules: rulesReferencedIn(
              loaded,
              [description],
              [description ? undefined : vsRecordFactsOf(loaded, `ability:${enhancement.id}`)],
            ),
            detachment,
            vsDataId: enhancement.id,
            ...savedIds(enhancement.id),
          },
        ]
      })
      const models = unit.vs.models
      const choices = describedChoices
      const strategicReserveExempt =
        reserveExemptionSelectors.some((selector) => matchesKeywordSelector(selector, unitKeywords)) ||
        (heldRecordsByKey.get(unit.key) ?? []).some(({ vsDataId }) => Boolean(specialFacts(vsDataId)?.reserveExemption))
      // A VS pick's allegiance is no wargear, but the roster names it beside its wargear as it names a catalogue mark.
      const allegiance = unit.vs.unit.allegiance && vsDefinitions?.get('allegiance', unit.vs.unit.allegiance)?.name
      const wargear = unit.vs.wargear
      const held = allegiance ? [...wargear, { name: allegiance, count: 1 }] : wargear
      const carriers = unit.vs.carriers
      // A VS pick reads no facts recorded for the words its card prints (`vsPickFacts`): no record says a unit rather than a
      // model holds a piece of wargear, so its tokenized options name none.
      const unitFacts = vsPickFacts(loaded, unit.entryId)
      const { modelLines, wounds } = remember(builtModelLines, unit.source, () => {
        const definitions = vsDefinitionsOf(loaded)
        const sized = definitions ? transportSizedModels(definitions) : undefined
        const linesOn = (sheet: Datasheet | null, fielded: readonly CombatCarrier[] = carriers, named = false) =>
          modelLinesOf(fielded, held, unit.size.models, sheet, unitFacts, named, sized)
        // A VS pick's models stand on VS Data's own lines, as the simulator defends them (`onVsLines`), on the sheet VS
        // Data's records make (`vsOnlySheet`).
        // A custom unit's stand on its changed stats (`withCustomLines`). It is a built unit of its own: the built unit
        // each pick shares is found by the whole pick, its customisation too (`rosterForces`).
        const { custom } = data.units[unit.key] ?? {}
        const printed = vsOnlySheet(loaded, catalogueId, unit.entryId, unit.vs.unit, custom)
        const onVs =
          printed &&
          onVsLines(
            withCustomLines(loaded.vsProfiles, custom),
            catalogueId,
            unit.entryId,
            { sheet: printed, carriers: [...carriers] },
            vsCharacteristicGrants(loaded),
          )
        if (onVs?.sheet.defence) {
          const defending = defendingSheet(onVs.sheet)
          const onLines = onVs.carriers.map(defendingCarrier)
          // Lines the catalogue's own lines name the wounds of stay named, though VS Data's agree.
          const lines = linesOn(defending, onLines, woundsOf(onVs.sheet.profiles) === null)
          // What the unit holds rather than a model stands on no line, as the defender leaves it off its target.
          const fielded = fieldedWoundsOf(
            onLines.filter((carrier) => !carrier.unitWide),
            defending,
          )
          // Wounds that differ between its models are a battle's to track only where every line names its own.
          if (fielded !== null || lines?.every((line) => line.wounds !== undefined)) return { modelLines: lines, wounds: fielded }
        }
        // A battle otherwise freezes the Wounds its datasheet prints (`unitBattleDetailsIn`), which a custom unit's changed.
        const customLines = isCustomPick({ custom }) ? vsOnlyLines(loaded, catalogueId, unit.entryId, unit.vs.unit.unit, custom) : undefined
        return { modelLines: linesOn(null), ...(customLines?.length ? { wounds: vsLinesWounds(customLines) } : {}) }
      })
      // Read without the VS pick's allegiance, which the list writes on its own.
      const kindLines = mode === 'export' ? modelKindLinesOf(carriers, wargear, unit.size.models, null, unitFacts) : undefined
      return {
        key: unit.key,
        entryId: unit.entryId,
        name: unit.name,
        ...(unit.unnamed ? { unnamed: true as const } : {}),
        // A Legends or Crucible copy, record first, so a list sealed or fielded from this price keeps what the picker
        // offered it as; a matched-play unit carries none.
        ...nonMatchedPlayOf(nonMatchedPlayKindIn(loaded, data.catalogueId, unit.entryId)),
        points: unitPoints.get(unit.key) ?? 0,
        ...(printedPoints.has(unit.key) ? { printedPoints: printedPoints.get(unit.key)! } : {}),
        size: {
          min: unit.size.min,
          max: unit.size.max,
          models: unit.size.models,
          options: unit.size.options,
          resizable: unit.size.max > unit.size.min,
        },
        ...deployment,
        ...(grantPicks.length ? { grantPicks } : {}),
        ...(strategicReserveExempt ? { strategicReserveExempt: true } : {}),
        ...(unitKeywords.some((keyword) => keyword.toLowerCase() === 'transport') ? { transport: true } : {}),
        // Wargear above reads the printed names; the list says what an upgrade is under its own heading.
        choices: choices.map((choice) =>
          choice.kind === 'upgrade'
            ? { ...choice, options: choice.options.map((option) => ({ ...option, name: withoutUpgrade(option.name) })) }
            : choice,
        ),
        models,
        ...(modelLines ? { modelLines } : {}),
        ...(kindLines ? { kindLines } : {}),
        ...(wounds === undefined ? {} : { wounds }),
        toggles: unit.toggles,
        // A VS pick's own records, which the builder edits it against on the device.
        ...(vsDefinitions ? { vs: vsUnitRecords(vsDefinitions, unit.vs.unit.unit, vsArmyOf(loaded, data.catalogueId)) ?? undefined } : {}),
        enhancements: selectedEnhancements,
        ...(fixedEnhancements.length ? { fixedEnhancements } : {}),
        upgrades,
        wargear: held,
        // Shelved as the picker shelves it (`vsShelfOf`), read in the release that built it.
        group: vsShelfGroup(vsShelfReadAt(unit.key), unitKeywords),
        ...attachment,
        ...(joinRole ? { joinRole } : {}),
        keywords: unitKeywords,
      }
    }),
  }
}

type CalculatedRoster = ReturnType<typeof calculatePointsRoster>

/**
 * A Combat Patrol is taken whole, so it costs nothing, breaks no building rule, and is legal while its book offers it. Its
 * units are no priced picks: whoever shows or fields them reads the patrol (`listPatrol`).
 */
function patrolPrice(data: PriceInput, loaded: LoadedCatalogue, mode: 'full' | 'assessment' | 'export'): CalculatedRoster {
  const patrol = listPatrol(loaded, data)
  const detachments = patrol ? [{ id: patrol.id, name: patrol.name, points: null }] : []
  const errors = patrol
    ? []
    : [
        {
          entryId: data.units[0]?.entryId ?? '',
          entryName: COMBAT_PATROL,
          message: 'this Combat Patrol is no longer available; choose another in the roster setup',
        },
      ]
  if (mode === 'assessment') return { kind: 'assessment', points: 0, detachments, detachmentError: null, errors, units: [] }
  return {
    kind: 'full',
    unitLimits: undefined,
    revision: loaded.revision,
    edition: loaded.edition ? { id: loaded.edition.id, name: loaded.edition.name, status: loaded.edition.status } : undefined,
    label: patrol?.name ?? COMBAT_PATROL,
    detachment: patrol?.name ?? null,
    detachments,
    detachmentPointBudget: null,
    detachmentPointsSpent: 0,
    detachmentPointsOver: false,
    detachmentError: null,
    disposition: null,
    dispositions: [],
    borrowedDetachment: null,
    borrowedError: null,
    builtAsSaved: true,
    attachmentErrors: [],
    strategicReserveFactsComplete: false,
    points: 0,
    errors,
    unhandled: [],
    selections: [],
    units: [],
  }
}

function calculateRoster(...[data, loaded, rules, mode, unitCache]: Parameters<typeof calculatePointsRoster>): CalculatedRoster {
  return loaded && isPatrolList(data) ? patrolPrice(data, loaded, mode) : calculatePointsRoster(data, loaded, rules, mode, unitCache)
}

type PricedPick = ReturnType<typeof rosterForces>['picked'][number]

/**
 * What a list's attachments read of each pick, which pricing and the simulator's check share: its VS Data keyword names in
 * the list, and what it holds of its own, from VS Data. Each is read when first asked, so a check reads only what it needs.
 */
function fieldedReadsOf(loaded: LoadedCatalogue, data: PriceInput, picked: readonly PricedPick[]) {
  let vsKeywords: ReturnType<typeof vsPickKeywordsFor> | undefined
  const vsKeywordsAt = (key: number) => (vsKeywords ??= vsPickKeywordsFor(loaded, data, vsUnitsOf(data, picked)))(key)
  // Each pick as the conditions on its keywords read it, at its place in the list.
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const fielded = data.units.map((_, key) => {
    const unit = byKey.get(key)
    return unit && { entryId: unit.entryId, catalogueId: unitCatalogueId(data, unit), vs: unit.vs, warlord: hasWarlordToggle(unit.toggles) }
  })
  const unmetIn = conditionalKeywordsUnmetIn(loaded, data, fielded)
  const unmetOf = (unit: PricedPick) => unmetIn({ entryId: unit.entryId, catalogueId: unitCatalogueId(data, unit) })
  const givenIn = detachmentKeywordsIn(loaded, data)
  // Keyword names as the list fields them: without those held only under conditions the list doesn't meet, and with those
  // the list's Detachments give by their rules' VS Data records.
  const fieldedNamesOf = (unit: PricedPick, names: string[]) => givenIn(withoutUnmet(names, unmetOf(unit)))
  // A pick VS Data places in no list reads no keywords of its own.
  const keywordsOf = (unit: PricedPick) => vsKeywordsAt(unit.key) ?? []
  // What a Detachment's grants read: a pick's VS Data keywords as fielded in the release that built it, a saved version's
  // included, else as `keywordsOf` reads them.
  let vsFielded: ReturnType<typeof vsPickFieldedKeywordsFor> | undefined
  const vsFieldedAt = (key: number) => (vsFielded ??= vsPickFieldedKeywordsFor(loaded, data, vsUnitsOf(data, picked)))(key)
  const grantKeywordsOf = (unit: PricedPick) => vsFieldedAt(unit.key) ?? keywordsOf(unit)
  const ownSelectionsOf = (unit: PricedPick) => vsOwnSelections(loaded, unit.entryId, unit.vs)
  return { vsKeywordsAt, keywordsOf, grantKeywordsOf, ownSelectionsOf, fieldedNamesOf }
}

/**
 * A list's attachment errors, each at the position of the unit it is about, with its kind (`listAttachmentErrors`): each
 * attachment checked against the VS Data record the roster's book names (`attachmentIndexFor`), with each unit's name,
 * VS Data unit, own selections and fielded keywords in this list.
 */
function listAttachmentErrorsOf<Unit extends Pick<PricedPick, 'key' | 'name'>>(
  loaded: LoadedCatalogue,
  data: Pick<PriceInput, 'catalogueId' | 'detachmentIds' | 'units'>,
  picked: readonly Unit[],
  reads: { keywordsOf: (unit: Unit) => string[]; ownSelectionsOf: (unit: Unit) => OwnSelections | undefined },
  names?: ImportNames['datasheetNames'],
) {
  const pickedByKey = new Map(picked.map((unit) => [unit.key, unit]))
  const readOf = <T>(read: (unit: Unit) => T) =>
    data.units.map((_, key) => {
      const unit = pickedByKey.get(key)
      return unit && read(unit)
    })
  return listAttachmentErrors(
    data.units,
    attachmentIndexFor(loaded, data.catalogueId),
    readOf(reads.ownSelectionsOf),
    readOf(reads.keywordsOf),
    data.detachmentIds,
    // A pick nothing builds is named as its saved change names it, so no error about it reads as its ID.
    data.units.map((saved, key) => pickedByKey.get(key)?.name ?? unbuiltNameOf(loaded, data, names, saved)),
    data.units.map((unit) => loaded.vs?.saved.unit(data.catalogueId, unit.entryId)),
  )
}

/**
 * The attachment errors pricing reports for a list (`calculateRosterPrice`'s `attachmentErrors`), before they are said once:
 * each at its unit's position, with its kind. It reads only what the check reads, each pick built as pricing builds it,
 * from the same shared builds, and its fielded reads (`fieldedReadsOf`).
 */
export function rosterAttachmentErrors(data: PriceInput, loaded: LoadedCatalogue) {
  const { selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const { picked } = rosterForces(loaded, data, detachmentSelection, sharedBuiltUnitsFor(loaded))
  return listAttachmentErrorsOf(loaded, data, picked, fieldedReadsOf(loaded, data, picked))
}

/**
 * `rosterAttachmentErrors` at `positions`, the units standing together in one attached unit, for a list already built:
 * `vsUnits` are its picks as VS Data fields them and `keywordsAt` their keywords in it. An attachment is judged by those
 * units and which others the list holds, so no other unit is read. The simulator asks this for every loadout it tries.
 */
export function attachmentErrorsAt(
  loaded: LoadedCatalogue,
  data: Pick<PriceInput, 'catalogueId' | 'detachmentIds' | 'units'>,
  vsUnits: Readonly<Record<number, BuiltUnit['vs']>>,
  keywordsAt: (position: number) => string[] | null,
  positions: readonly number[],
) {
  const picked = positions.flatMap((key) => {
    const vs = vsUnits[key]
    const { entryId } = data.units[key]!
    return vs ? [{ key, entryId, name: builtNameOf(loaded, vs) ?? entryId, vs }] : []
  })
  const reads = {
    keywordsOf: (unit: (typeof picked)[number]) => keywordsAt(unit.key) ?? [],
    ownSelectionsOf: (unit: (typeof picked)[number]) => vsOwnSelections(loaded, unit.entryId, unit.vs),
  }
  return listAttachmentErrorsOf(loaded, data, picked, reads).filter((error) => positions.includes(error.position))
}

export function calculateRosterPrice(data: PriceInput, loaded: LoadedCatalogue | null, loadedRules: LoadedRules | null) {
  const result = calculateRoster(data, loaded, loadedRules, 'full')
  if (!result || result.kind !== 'full') return null
  const { kind: _, ...price } = result
  return price
}

/** A list's full price with each unit's models by kind, as its readable export writes them. */
export function calculateRosterExportPrice(data: PriceInput, loaded: LoadedCatalogue | null, loadedRules: LoadedRules | null) {
  const result = calculateRoster(data, loaded, loadedRules, 'export')
  if (!result || result.kind !== 'full') return null
  const { kind: _, ...price } = result
  return price
}

export function calculateRosterAssessment(
  data: PriceInput,
  loaded: LoadedCatalogue | null,
  loadedRules: LoadedRules | null,
  unitCache?: Map<string, BuiltUnit | null>,
) {
  const result = calculateRoster(data, loaded, loadedRules, 'assessment', unitCache)
  if (!result || result.kind !== 'assessment') return null
  const { kind: _, ...assessment } = result
  return assessment
}

export const uniqueNames = (names: readonly string[]): string[] => uniqueBy(names, routeSlug)

export const findEnhancementDescription = (
  descriptions: ReadonlyMap<string, string>,
  detachments: readonly { name: string }[],
  enhancement: string,
) => detachments.map((detachment) => descriptions.get(descriptionKey(detachment.name, enhancement))).find(Boolean) ?? null

/**
 * The Force Disposition a list names, if any. A list only offers cards: a player picks one at each battle's Mission step,
 * or when sealing it for an event, so naming none of several is a list's normal state, not a problem.
 */
export function resolveDisposition(allowed: readonly string[], selected: string | null) {
  return allowed.includes(selected ?? '') ? selected : allowed.length === 1 ? allowed[0]! : null
}

/** How many units a pick takes, how close to its bearer, and whether its text limits them further. */
const pickBounds = ({ count, withinInches, limited }: PickedGrant) => ({
  ...(count ? { count } : {}),
  ...(withinInches ? { withinInches } : {}),
  ...(limited ? { limited } : {}),
})

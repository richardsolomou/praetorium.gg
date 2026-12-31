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
  type HeldWargear,
  isKotcLimit,
  type ModelLine,
} from '../core/battle'
import { type LabelUnit, rosterLabel } from '../core/rosterLabel'
import { type BuiltUnit, type Selection } from '../core/roster'
import { ARRIVAL_ROUNDS } from '../core/battleUnits'
import type { TextFacts } from '../core/textFacts'
import { countedEnhancements, holdsAutomatically, leadsByOwnRule, vsActingAbilities, vsHeldAbilities } from '../core/vsDataRoster'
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
import { deploymentRules, type Embarking, ownUnitEmbarking } from './rosterDeployment'
import { grantedDeployment } from '../core/deploymentAbility'
import {
  type CheckedUnit,
  vsDataCheck,
  isUnnamedWarlordError,
  vsDataPlaces,
  vsDataWithoutDetachments,
  SAVED_CHOICE_UNAVAILABLE,
  vsPickErrors,
  vsRecordFactsOf,
} from './vsDataLegality'
import { vsCoreAbilitiesOf } from './vsDataCoreAbilities'
import { vsOnlyCarriers, vsOnlyLines, vsOnlySheet } from './vsOnlySheet'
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
import type { DetachmentReference, DetachmentRulesDetail } from '../contracts/factions'
import type { PriceInput } from '../contracts/schemas'
import { COMBAT_PATROL, isPatrolList } from '../core/combatPatrol'
import { listPatrol } from './combatPatrols'
import { type FrozenPick, servedFrozenPick } from '../core/frozenPicks'

const nonMatchedPlayOf = (kind: NonMatchedPlayKind | null) => (kind ? { nonMatchedPlay: kind } : {})

/**
 * A built unit depends only on its pick, the battle size and the detachments, so every price on one
 * catalogue shares it.
 */
const sharedBuiltUnits = new WeakMap<LoadedCatalogue, Map<string, BuiltUnit | null>>()
const sharedBuiltUnitsFor = (loaded: LoadedCatalogue) =>
  remember(sharedBuiltUnits, loaded, () => new RecentlyUsed<string, BuiltUnit | null>(2_000))

// By attachment index, as one built unit can stand in lists of different books.
const builtAttachments = new WeakMap<AttachmentIndex, WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>>()
const builtModelLines = new WeakMap<BuiltUnit, { modelLines: ModelLine[] | undefined; wounds?: number | null }>()

/** Named in the release that built it. */
const builtNameOf = (loaded: LoadedCatalogue, vs: BuiltUnit['vs']) => {
  const unit = vsDefinitionsIn(loaded, vs)?.get('unit', vs.unit.unit)
  return unit && vsUnitName(unit)
}

/**
 * The whole price and the points alone both start here, so a library row and the editor cannot
 * disagree on a total.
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
    // A unit with no name of its own is flagged, so nothing stores or shows its entry ID as a name.
    return [{ key, entryId: wanted.entryId, name: named ?? wanted.entryId, ...(named ? {} : { unnamed: true as const }), source, ...built }]
  })
  // Each pick is built alone, so one that must be Warlord only while no other of its kind is, as a
  // SUPREME COMMANDER, has to be asked again beside the Warlord.
  const warlords = picked.filter((unit) => hasWarlordToggle(unit.toggles))
  for (const unit of picked) {
    if (!unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required && !toggle.selected)) continue
    // Only a Warlord who must hold it by its own rule frees this one, as one of two SUPREME
    // COMMANDERs, not one a Detachment requires.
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
  // A pick VS Data leaves unpriced has none.
  return { picked, roster, vsPrices: vsPickPrices(loaded, data, vsUnitsOf(data, picked)) }
}

type PricedPick = ReturnType<typeof rosterForces>['picked'][number]

const vsShelfGroup = (read: { definitions: VsDataDefinitions; unit: string; keywords: string[] } | null, keywords: readonly string[]) =>
  read ? vsShelfOf(read.definitions, read.unit, read.keywords) : shelfOfNames(keywords)

/**
 * A list of squads alone, or an empty one kept to track a game, has nothing a Warlord choice could
 * fix.
 */
function armyWarlordErrors(picked: readonly { toggles: BuiltUnit['toggles'] }[]) {
  if (!picked.some((unit) => unit.toggles.some((toggle) => toggle.name === 'Warlord'))) return []
  const problem = warlordCountProblem(picked.filter((unit) => hasWarlordToggle(unit.toggles)).length)
  return problem ? [{ entryId: 'warlord', entryName: 'Army', message: problem }] : []
}

/** As Deathwatch in a chapter army without Deathwatch Support. */
function detachmentLockErrors(loaded: LoadedCatalogue, data: PriceInput, picked: PricedPick[]) {
  return picked.flatMap((unit) => {
    if (data.units[unit.key]?.catalogueId) return []
    const offeredBy = detachmentsUnlocking(loaded, data.catalogueId, unit.entryId, data.detachmentIds)
    if (!offeredBy) return []
    const message = offeredBy.length ? `needs the ${offeredBy.join(' or ')} detachment` : 'is not available with the chosen detachments'
    return [{ entryId: unit.entryId, entryName: unit.name, message }]
  })
}

/**
 * Shared by the library's total and the builder's price so both suggest one name (`rosterLabel`).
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

// A pick naming no book belongs to the army, since the book defining the entry is often one the
// army imports, as a chapter's Space Marines.
const unitCatalogueId = (data: PriceInput, unit: PickedUnit) => data.units[unit.key]?.catalogueId ?? data.catalogueId

/**
 * Errors that say the list breaks a rule rather than that it can't be read, so a roster may waive
 * them (`list-rules`).
 */
const waivable = <E extends object>(errors: readonly E[]) => errors.map((error) => ({ ...error, waivable: true as const }))

const errorKey = (error: { entryId: string; entryName: string; message: string }) =>
  JSON.stringify([error.entryId, error.entryName, error.message])

const pricedDetachments = (loaded: LoadedCatalogue, data: PriceInput) =>
  rosterDetachments(loaded, data.catalogueId, data.detachmentIds).chosen.flatMap(
    (option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [],
  )

/**
 * VS Data's price of the list for a pick it prices there, else of its datasheet as the copy of it
 * the pick is.
 */
function unitPointsOf(loaded: LoadedCatalogue, data: PriceInput, picked: PricedPick[], vsPrices: ReadonlyMap<number, number>) {
  const points = new Map<number, number>()
  // Without its customisation's points, for the points stepper; a pick nothing prices has none.
  const printed = new Map<number, number>()
  let adjustment = 0
  const unpriced = new Set<number>()
  const copies = new Map<string, number>()
  // A price its Detachment leaves out keeps the catalogue's.
  const detachments = pricedDetachments(loaded, data)
  for (const unit of picked) {
    const copy = (copies.get(unit.entryId) ?? 0) + 1
    copies.set(unit.entryId, copy)
    const priced =
      vsPrices.get(unit.key) ?? vsDataUnitPoints(loaded, data.catalogueId, unit.entryId, data.detachmentIds, detachments, unit, copy)
    // A pick with no price counts at nothing and is reported (`UNPRICED_PICK`) so it never stands
    // free in a legal list, except where the catalogue holds no VS Data points at all, as an older
    // offline copy.
    if (priced === null && loaded.vsPoints) unpriced.add(unit.key)
    // A custom unit's points change applies here alone, so its list total, label and ally limits
    // all count it, and never below nothing.
    const custom = customPointsOf(data.units[unit.key])
    const cost = priced === null ? 0 : Math.max(0, priced + custom)
    points.set(unit.key, cost)
    if (priced !== null) printed.set(unit.key, priced)
    adjustment += cost
  }
  return { points, printed, adjustment, unpriced }
}

/**
 * A saved pick nothing builds counts at its saved or nearest priced size so it is never free while
 * reported unavailable, or at its frozen points where kept as last built (`frozenPicksOf`).
 */
function unbuiltPointsOf(loaded: LoadedCatalogue, data: PriceInput, picked: PricedPick[], frozen: ReadonlyMap<number, FrozenPick>) {
  const built = new Set(picked.map((unit) => unit.key))
  if (data.units.every((_, key) => built.has(key) || frozen.has(key))) return 0
  const detachments = pricedDetachments(loaded, data)
  const bookOf = (saved: PriceInput['units'][number]) => pickBookOf(data.catalogueId, saved.catalogueId)
  // VS Data numbers copies by unit (`priceVsRoster`), so two saved IDs of one unit count as copies
  // of it.
  const sheetOf = (saved: PriceInput['units'][number]) => {
    const vsUnit = inBook(loaded.vsRoster?.units, bookOf(saved), saved.entryId)
    return vsUnit ? `vs:${vsUnit}` : saved.entryId
  }
  // Counted across every saved pick, built or not, so an unbuilt pick and a built one are never
  // charged as the same copy.
  const copies = new Map<string, number>()
  let total = 0
  data.units.forEach((saved, key) => {
    const sheetId = sheetOf(saved)
    const copy = (copies.get(sheetId) ?? 0) + 1
    copies.set(sheetId, copy)
    if (built.has(key) || frozen.has(key)) return
    const priceAt = (models: number) =>
      vsDataUnitPoints(loaded, data.catalogueId, saved.entryId, data.detachmentIds, detachments, { choices: [], size: { models } }, copy)
    // Uncached: a saved entry ID is the caller's, and `mfmUnitFor` would keep every unknown one
    // with the catalogue.
    const table = vsMfmUnit(loaded.vsPoints, bookOf(saved), saved.entryId, data.detachmentIds)
    const sizes = [...new Set(table?.pricing.flatMap((tier) => tier.costs.flatMap((cost) => (cost.addon ? [] : [cost.models]))))].toSorted(
      (left, right) => left - right,
    )
    // A pick with both a VS size and a count kept its count from before VS Data, so its models are
    // read.
    const vsModels = saved.vs && Object.values(saved.vs.models).reduce((sum, count) => sum + count, 0)
    const wanted = (vsModels || undefined) ?? saved.models ?? sizes[0]
    if (wanted === undefined) return
    const nearest = sizes.length ? sizes.reduce((best, size) => (Math.abs(size - wanted) < Math.abs(best - wanted) ? size : best)) : wanted
    total += priceAt(wanted) ?? (nearest === wanted ? null : priceAt(nearest)) ?? 0
  })
  return total
}

/** The list's own checks read such a pick by its datasheet alone. */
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

/** The list beside the Detachments it buys, which alone give its units keywords (`vsDataCheck`). */
const withBought = (loaded: LoadedCatalogue, data: PriceInput) => ({
  ...data,
  boughtDetachmentIds: boughtDetachmentIds(loaded, data.catalogueId, data.detachmentIds),
})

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

const vsUnitsOf = (data: PriceInput, picked: readonly { key: number; vs?: BuiltUnit['vs'] }[]) => {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  return data.units.map((pick, key) => ({ entryId: pick.entryId, vs: byKey.get(key)?.vs }))
}

/** Its saved rules version's where it is read there, else the list's. */
const vsDefinitionsIn = (loaded: LoadedCatalogue, vs: NonNullable<BuiltUnit['vs']>) =>
  vsDefinitionsOf((vs.rulesVersion && savedVersionOf(loaded, vs.rulesVersion)) || loaded)

/**
 * One of a Detachment the list does not take still costs its points, so it is named, and VS Data's
 * checker refuses it.
 */
function vsSpecials(
  loaded: LoadedCatalogue,
  vs: NonNullable<BuiltUnit['vs']>,
  automatic: readonly Definition<'enhancement'>[] = [],
): { enhancements: string[]; upgrades: string[] } {
  const enhancement = vs.unit.enhancement ? vsDefinitionsIn(loaded, vs)?.get('enhancement', vs.unit.enhancement) : undefined
  // One its Detachment gives it on its own is named too, but is no choice the list prices.
  const held = uniqueBy([...(enhancement ? [enhancement] : []), ...automatic], (candidate) => candidate.id)
  const named = (upgrade: boolean) => held.filter((candidate) => (candidate.data.type === 'upgrade') === upgrade).map(({ name }) => name)
  return {
    enhancements: named(false),
    upgrades: named(true).map(withoutUpgrade),
  }
}

export const RETIRED_DATASHEET_NAME = 'A retired unit'

/** Keeps a list holding a pick VS Data builds but never prices from being legal. */
export const UNPRICED_PICK = 'has no points cost in this rules version; choose a current unit or size'

/** Its error is matched by entry ID, never by name. */
export const SAVED_DATASHEET_UNAVAILABLE = 'this saved datasheet is no longer available; choose a current unit'

/**
 * The same ID can be named differently in each rules version, so the pick's own version names it
 * first, then the loaded one, the base, and earlier versions only where they all agree.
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
  // Named as VS Data names its unit rather than as retired, in the pick's saved rules version where
  // the host holds it.
  const release = (rulesVersion && savedVersionOf(loaded, rulesVersion)) || loaded
  const unit = vsUnitIdOf(release, catalogueId, entryId)
  const defined = unit && vsDefinitionsOf(release)?.get('unit', unit)
  return defined ? vsUnitName(defined) : RETIRED_DATASHEET_NAME
}

/** Its kept record's name, else its saved datasheet's, never its ID. */
const unbuiltNameOf = (
  loaded: LoadedCatalogue,
  data: Pick<PriceInput, 'catalogueId'>,
  names: ImportNames['datasheetNames'] | undefined,
  saved: PriceInput['units'][number],
) => servedFrozenPick(saved)?.name ?? savedDatasheetName(loaded, names, data.catalogueId, saved.entryId, saved.rulesVersion)

type SavedChange = {
  entryId: string
  entryName: string
  message: string
  unavailable?: UnavailableSelection[]
  /** Positions rather than one name, as copies can carry different names. */
  picks?: number[]
}

function savedSelectionErrors(
  data: PriceInput,
  picked: PricedPick[],
  loaded: LoadedCatalogue,
  names?: ImportNames['datasheetNames'],
): SavedChange[] {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const problems = selectionProblems(data, picked, loaded)
  // A choice dropped because the list doesn't buy its Detachment says which Detachment it needs,
  // not to reselect it.
  const needsByProblem = new Map(unboughtSelections(loaded, data, picked).map(({ problem, needs }) => [problemKey(problem), needs]))
  const needsOf = (problem: (typeof problems)[number]) => needsByProblem.get(problemKey(problem)) ?? null
  const unavailable = new Set(problems.flatMap((problem) => (needsOf(problem) ? [] : [problem.pickIndex])))
  // Copies of one datasheet may each be named by the rules version they were saved in, so each name
  // is said once with the picks it stands for.
  const missing = new Map<string, SavedChange & { picks: number[] }>()
  return data.units.flatMap((saved, key): SavedChange[] => {
    const unit = byKey.get(key)
    // An unoffered datasheet is still built, so it counts towards the list's points and caps until
    // it is replaced.
    if (!unit || !isOfferedToLists(loaded, pickBookOf(data.catalogueId, saved.catalogueId), saved.entryId)) {
      // Kept copies of one name join one error, so every copy's card still reads from its own pick.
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
 * They count at their frozen points and read as units to reselect, but stand in no force or check,
 * having no build to read.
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

function selectionProblems(data: PriceInput, picked: PricedPick[], loaded: LoadedCatalogue) {
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const saved = data.units.map((pick, key) => (byKey.get(key)?.vs ? { entryId: pick.entryId } : pick))
  // A pick VS Data defines but built without its loadout falls back to choices it wasn't saved
  // with, so it is reported (#2657); one saved in another rules version is left to that release,
  // which a device's main thread cannot read.
  const lost = data.units.flatMap((pick, pickIndex) => {
    const unit = byKey.get(pickIndex)
    if (!pick.vs || !unit || pick.rulesVersion) return []
    const definitions = vsDefinitionsOf(loaded)
    const book = { catalogueId: pickBookOf(data.catalogueId, pick.catalogueId), detachmentIds: data.detachmentIds }
    const vsUnit = definitions && vsUnitIdOf(loaded, book.catalogueId, pick.entryId)
    if (!definitions || !vsUnit) return []
    // Where its loadout no longer reads, it stands as its first VS pick instead (`buildPick`).
    if (vsPickReadIn(definitions, vsUnit, pick.vs)) return []
    const vs = vsFirstPickOf(loaded, book, pick.entryId) ?? vsFirstPickOf(loaded, data, pick.entryId)
    return [{ pickIndex, entryId: pick.entryId, kind: 'vs' as const, ...(vs ? { vs } : {}) }]
  })
  const found = [...unavailableRosterSelections(saved, picked), ...lost]
  const said = new Set(found.map(problemKey))
  return [...found, ...unboughtSelections(loaded, data, picked).flatMap(({ problem }) => (said.has(problemKey(problem)) ? [] : [problem]))]
}

/** By pick and by group and option, so no two problems collide. */
const problemKey = (problem: { pickIndex: number; kind: string; key?: string; optionId?: string }) =>
  JSON.stringify([problem.pickIndex, problem.kind, problem.key ?? null, problem.optionId ?? null])

/**
 * A catalogue choice or spread drops the option, and a VS Data pick, read in the release that built
 * it, resets to the pick without it.
 */
function unboughtSelections(loaded: LoadedCatalogue, data: PriceInput, picked: PricedPick[]) {
  const bought = boughtEnhancements(loaded, data)
  const current = loaded.vsRoster
  if (!bought || !current) return []
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  return data.units.flatMap((pick, pickIndex) => {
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
 * Only costs read this; VS Data's placement and checks read the list as stored, and its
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

// The served books leave out a book with no datasheets, whose Detachments' card dispositions are
// found by its frozen name.
const bookNameOf = (loaded: LoadedCatalogue, catalogueId: string) => bookNameIn(loaded, catalogueId) ?? frozenBookName(catalogueId) ?? ''

const factionNameOf = (loaded: LoadedCatalogue, catalogueId: string, rules: Pick<LoadedRules, 'factionNames'> | null | undefined) =>
  factionDisplayName(bookNameOf(loaded, catalogueId), rules?.factionNames)

/**
 * Saved names need no new label; legacy unnamed rows get one from the units that total their
 * points.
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
  const frozen = frozenPicksOf(data, picked)
  if (savedSelectionErrors(data, picked, loaded).some((change) => !change.picks?.every((key) => frozen.has(key)))) return null
  const { points: unitPoints, adjustment, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices)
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
 * Callers pass the saved list rather than their own literal, which can silently drop a field: a
 * missing borrow makes `resolveDisposition` drop the borrowed card without reporting anything.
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

type ChosenDetachment = ReturnType<typeof rosterDetachments>['chosen'][number]

/**
 * A King of the Colosseum borrow sells only its Force Disposition for unspent detachment points,
 * and an unaffordable or unpriced one grants nothing, so an illegal list cannot play a matchup it
 * did not pay for.
 */
function borrowedDispositionOf(
  loaded: LoadedCatalogue,
  data: PriceInput,
  costs: PriceInput,
  purchased: readonly { points: number | null }[],
  takesNone: boolean,
  referenceFor: (option: ChosenDetachment) => DetachmentReference | undefined,
) {
  const borrowedDetachment =
    costs.borrowedDetachmentId && !takesNone
      ? (rosterDetachments(loaded, data.catalogueId, [costs.borrowedDetachmentId]).chosen[0] ?? null)
      : null
  const borrowedPoints = borrowedDetachment ? (vsMfmDetachment(loaded.vsPoints, borrowedDetachment.id)?.dp ?? null) : null
  const ownPoints = purchased.some((option) => option.points === null)
    ? null
    : purchased.reduce((total, option) => total + (option.points ?? 0), 0)
  // VS Data's check already says a faction that takes no Detachment borrows none.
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
  return { borrowedDetachment, borrowedError, borrowedDispositions }
}

function detachmentSpecialsOf(
  loaded: LoadedCatalogue,
  chosen: readonly ChosenDetachment[],
  details: ReadonlyMap<string, DetachmentRulesDetail> | undefined,
) {
  const detachmentSpecials = chosen.map((option) => {
    const detail = detachmentNamed(details, option.name)
    return { option, detail, described: describedEnhancements(option, detail) }
  })
  const mfmDetachments = chosen.flatMap((option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [])
  const enhancementDescriptions = new Map(detachmentSpecials.flatMap(({ described }) => [...described]))
  const describe = (name: string) => findEnhancementDescription(enhancementDescriptions, chosen, name)
  // The one chosen detachment whose card prints its name, else the list's only one, so its summary
  // reads as that detachment's.
  const printedBy = (name: string) => {
    const printing = detachmentSpecials.filter(({ detail }) =>
      [...(detail?.enhancements ?? []), ...(detail?.upgrades ?? [])].some((enhancement) => cardName(enhancement.name) === cardName(name)),
    )
    const candidates = printing.length ? printing : detachmentSpecials
    return candidates.length === 1 ? candidates[0]!.option.id : undefined
  }
  const filedAs = (optionId: string, enhancement: Definition<'enhancement'> | undefined) => {
    if (enhancement) {
      const { detachment } = enhancement.data
      return { detachment: chosen.find((option) => loaded.vsRoster?.detachments[option.id] === detachment)?.id, vsDataId: enhancement.id }
    }
    const filed = chosen.flatMap((option) => {
      const vsDataId = loaded.vsPoints?.detachments[option.id]?.enhancementIds?.[optionId]
      return vsDataId ? [{ detachment: option.id, vsDataId }] : []
    })
    return filed.length === 1 ? filed[0] : undefined
  }
  // An alert saved before VS Data is keyed by these option IDs, so the option's bell still finds it
  // (`subjectReminder`).
  const savedIds = (enhancement: string) => {
    const mergedIds = savedEnhancementIds(loaded, enhancement)
    return mergedIds.length ? { mergedIds } : {}
  }
  // As Pantheon of Woe gives each C'tan Shard of the Deceiver its Singularity Matrix.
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
  const upgradeNames = new Set([
    ...detachmentSpecials.flatMap(({ detail }) => detail?.upgrades.map((upgrade) => cardName(upgrade.name)) ?? []),
    ...mfmDetachments.flatMap(
      (detachment) => detachment.enhancements?.filter((entry) => isUpgrade(entry.name)).map((entry) => cardName(entry.name)) ?? [],
    ),
  ])
  // The frozen maps file nothing by VS Data's own records, so an upgrade is read by name.
  const upgradeOption = (option: SpecialOption) => upgradeNames.has(cardName(option.name))
  return { describe, printedBy, filedAs, savedIds, automaticEnhancements, upgradeOption }
}
type DetachmentSpecials = ReturnType<typeof detachmentSpecialsOf>

const specialFactsOf = (loaded: LoadedCatalogue, vsDataId: string) => vsRecordFactsOf(loaded, `ability:${vsDataId}`)

const typedEmbarking = new WeakMap<object, boolean>()
/**
 * What its abilities type, a removed one among them as a transport carries as printed; null for a
 * release from before VS Data typed `embarking`, which `deploymentRules` reads by name.
 */
function embarkingOf(loaded: LoadedCatalogue, unit: PricedPick): Embarking[] | null {
  const facts = loaded.vsRoster?.facts
  if (!facts || !remember(typedEmbarking, facts, () => Object.values(facts).some((held) => held.embarking))) return null
  const definitions = vsDefinitionsIn(loaded, unit.vs)
  return [...(definitions ? vsHeldAbilities(definitions, unit.vs.unit) : [])].flatMap((id) => specialFactsOf(loaded, id)?.embarking ?? [])
}

const earlyArrivalOf = (facts: Pick<TextFacts, 'arrival'> | undefined) =>
  facts?.arrival?.fromRound && facts.arrival.fromRound < ARRIVAL_ROUNDS.first && !facts.arrival.timings ? [facts.arrival] : []

type DescribedChoice = PricedPick['choices'][number] & { kind?: 'enhancement' | 'upgrade' }

function describedChoicesOf(
  loaded: LoadedCatalogue,
  unit: PricedPick,
  vsDefinitions: VsDataDefinitions | null | undefined,
  specials: DetachmentSpecials,
): DescribedChoice[] {
  return unit.choices.map((choice) => {
    // A VS bundle's option names what it holds, read from the release that built the pick
    // (`buildPick`).
    const choiceOptions = choiceOptionsForPricing(choice).map((option) => {
      const wargear = vsDefinitions?.get('wargear', option.id)
      if (!wargear) return option
      const inside = Object.entries(wargear.data.includes ?? {})
      const pieceCounts = inside.map(([id, n]) => ({ name: vsDefinitions?.get('wargear', id)?.name ?? id, count: n * option.count }))
      return pieceCounts.length
        ? { ...option, pieces: pieceCounts.map((piece) => piece.name), pieceCounts, wargearIds: inside.map(([id]) => id) }
        : { ...option, wargearIds: [option.id] }
    })
    const kind = specialKind(choice, specials.upgradeOption)
    if (!kind) return { ...choice, options: choiceOptions }
    return {
      ...choice,
      kind,
      options: choiceOptions.map((option) => {
        const description = specials.describe(option.name)
        const filed = specials.filedAs(option.id, vsDefinitions?.get('enhancement', option.id))
        const detachment = filed?.detachment ?? specials.printedBy(option.name)
        const facts = filed && specialFactsOf(loaded, filed.vsDataId)
        // An option with words leaves out its record's null combat block, and suggests no
        // reminder.
        const combat = description === null ? facts?.combat : (facts?.combat ?? undefined)
        const reminder = description === null ? facts?.reminder : undefined
        return {
          ...option,
          description,
          keywordRules: rulesReferencedIn(loaded, [description], [description ? undefined : facts]),
          ...(detachment ? { detachment } : {}),
          ...(filed ? { vsDataId: filed.vsDataId, ...specials.savedIds(filed.vsDataId) } : {}),
          // A device holds no words, so it judges the option in combat and suggests its
          // reminder from these.
          ...(combat === undefined ? {} : { combat }),
          ...(reminder ? { reminder } : {}),
        }
      }),
    }
  })
}

/**
 * One VS Data's Detachment gives a pick on its own is no choice to offer (`automaticEnhancements`),
 * but still shows.
 */
function fixedEnhancementsOf(
  loaded: LoadedCatalogue,
  unit: PricedPick,
  enhancements: readonly string[],
  choices: readonly DescribedChoice[],
  specials: DetachmentSpecials,
) {
  const offered = new Set(
    choices.flatMap((choice) =>
      choice.kind === 'enhancement' ? choice.options.filter((option) => option.count > 0).map((option) => cardName(option.name)) : [],
    ),
  )
  const unforced = enhancements.filter((name) => !offered.has(cardName(name)))
  const automatic = unforced.length ? specials.automaticEnhancements(unit.vs) : []
  return unforced.flatMap((name) => {
    const given = automatic.find(({ enhancement }) => cardName(enhancement.name) === cardName(name))
    if (!given) return []
    const description = specials.describe(name)
    const { enhancement, detachment, points: price } = given
    return [
      {
        id: enhancement.id,
        name,
        // Shown at VS Data's price, never added to the unit's.
        points: price,
        description,
        keywordRules: rulesReferencedIn(loaded, [description], [description ? undefined : specialFactsOf(loaded, enhancement.id)]),
        detachment,
        vsDataId: enhancement.id,
        ...specials.savedIds(enhancement.id),
      },
    ]
  })
}

/**
 * Every model of the unit, so its lines keep their IDs, where one of its abilities lets some of them
 * embark with the rest (`ownUnitEmbarking`).
 */
function ownRidersOf(loaded: LoadedCatalogue, definitions: NonNullable<ReturnType<typeof vsDefinitionsOf>>, unit: PricedPick) {
  if (!embarkingOf(loaded, unit)?.some((entry) => 'with' in entry && entry.with === 'own-unit')) return undefined
  return new Set(definitions.modelsOf(unit.vs.unit.unit).map((model) => model.id))
}

function builtLinesOf(
  loaded: LoadedCatalogue,
  unit: PricedPick,
  catalogueId: string,
  custom: PriceInput['units'][number]['custom'],
  held: readonly { name: string; count: number }[],
) {
  return remember(builtModelLines, unit.source, () => {
    const { carriers } = unit.vs
    const definitions = vsDefinitionsIn(loaded, unit.vs)
    // A unit's models that ride with the rest of it are counted only on lines that keep their ID.
    const riding = definitions && ownRidersOf(loaded, definitions, unit)
    const sized = definitions
      ? riding?.size
        ? new Set([...transportSizedModels(definitions), ...riding])
        : transportSizedModels(definitions)
      : undefined
    const linesOn = (sheet: Datasheet | null, fielded: readonly CombatCarrier[] = carriers, named = false) =>
      modelLinesOf(fielded, held, unit.size.models, sheet, named, sized)
    // Models stand on VS Data's own lines, as the simulator defends them (`onVsLines`), or on a
    // custom unit's changed ones (`withCustomLines`).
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
      // Lines the catalogue names the wounds of stay named, though VS Data's agree.
      const lines = linesOn(defending, onLines, woundsOf(onVs.sheet.profiles) === null)
      // The defender leaves what the unit holds rather than a model off its target.
      const fielded = fieldedWoundsOf(
        onLines.filter((carrier) => !carrier.unitWide),
        defending,
      )
      // A battle can track differing wounds only where every line names its own.
      if (fielded !== null || lines?.every((line) => line.wounds !== undefined)) return { modelLines: lines, wounds: fielded }
    }
    // A limited save can prevent a separate defensive projection. Wounds still come from the
    // printed unit profiles its carriers stand on.
    const printedLines = printed && vsOnlyLines(loaded, catalogueId, unit.entryId, unit.vs.unit.unit, custom)
    if (printed && printedLines?.length) {
      const onLines = vsOnlyCarriers(printedLines, carriers, printed.profiles)
      const fielded = fieldedWoundsOf(
        onLines.filter((carrier) => !carrier.unitWide),
        printed,
      )
      const lines = linesOn(printed, onLines)
      if (fielded !== null || lines?.every((line) => line.wounds !== undefined)) {
        const printedWounds = vsLinesWounds(printedLines)
        const wounds = isCustomPick({ custom }) || fielded !== printedWounds ? fielded : undefined
        return { modelLines: lines, ...(wounds === undefined ? {} : { wounds }) }
      }
    }
    return {
      modelLines: linesOn(null),
      ...(isCustomPick({ custom }) && printedLines?.length ? { wounds: vsLinesWounds(printedLines) } : {}),
    }
  })
}

function deploymentOf(
  loaded: LoadedCatalogue,
  unit: PricedPick,
  catalogueId: string,
  abilityContext: Parameters<typeof contextualAbilityNamesIn>[3] & Parameters<typeof removedAbilitiesIn>[1],
) {
  const own = vsCoreAbilitiesOf(loaded, catalogueId, unit.entryId) ?? []
  return deploymentRules(
    contextualAbilityNamesIn(loaded, catalogueId, unit.entryId, abilityContext),
    {
      // A core ability its player took away deploys nothing; one another unit or a rule gives
      // it still does.
      own: own.filter(({ ability }) => !unit.vs.unit.without?.includes(`core-ability:${ability}`)),
      granted: [
        ...contextualAbilitiesIn(loaded, catalogueId, unit.entryId, abilityContext, { ownRules: false }),
        ...vsEnhancementGrantsOf(loaded, unit.vs.unit),
        ...vsWargearGrantsOf(loaded, unit.vs.unit),
      ],
      removed: removedAbilitiesIn(loaded, abilityContext),
    },
    embarkingOf(loaded, unit),
  )
}

function calculatePointsRoster(
  data: PriceInput,
  loaded: LoadedCatalogue | null,
  rules: LoadedRules | null,
  /** `export` is `full` with each unit's models by kind (`modelKindLinesOf`). */
  mode: 'full' | 'assessment' | 'export',
  unitCache?: Map<string, BuiltUnit | null>,
) {
  if (!loaded) return null
  // VS Data places and checks every stored Detachment, but the list pays for and takes the rules of
  // only those its book offers (`costsOf`).
  const costs = costsOf(loaded, data)

  // Enhancements and unit limits can depend on the detachment already being in the roster when
  // units are expanded.
  const { chosen: stored, selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const chosen = stored.filter((option) => costs.detachmentIds.includes(option.id))
  const factionSlug = routeSlug(bookNameOf(loaded, data.catalogueId))
  const factionName = factionNameOf(loaded, data.catalogueId, rules)
  const rulesId = rulesFaction(rules, factionSlug)
  const references = rules?.detachmentReferences.get(rulesId)
  const referenceFor = (option: ChosenDetachment) => detachmentNamed(references, option.name)
  // A faction that takes no Detachment, as a Titan army, plays its own dispositions whatever its
  // list holds.
  const withoutDetachments = vsDataWithoutDetachments(loaded.vsRoster, data.catalogueId)
  const allowedDispositions = withoutDetachments ?? [
    ...new Set(chosen.flatMap((option) => detachmentDispositions(loaded, referenceFor(option), option))),
  ]
  const purchased = chosen.map((option) => ({
    id: option.id,
    name: option.name,
    points: vsMfmDetachment(loaded.vsPoints, option.id)?.dp ?? null,
  }))
  const { borrowedDetachment, borrowedError, borrowedDispositions } = borrowedDispositionOf(
    loaded,
    data,
    costs,
    purchased,
    withoutDetachments !== null,
    referenceFor,
  )
  const disposition = resolveDisposition([...allowedDispositions, ...borrowedDispositions], data.disposition)
  // Only a Detachment VS Data holds facts for every rule of (`vsRules`) knows every reserve and
  // picked-unit rule.
  const detachmentRuleReads = chosen.map((option) => {
    const named = loaded.vsRoster?.facts ? vsDetachmentRules(loaded, data.catalogueId, option.id) : null
    return {
      option,
      named: named ?? [],
      // An unresolved `reserves` block may exempt any unit, which no fact stands for.
      reserveUnread: named?.some(({ facts }) => facts?.reserveUnread) ?? false,
      vsRules: named?.every(({ facts }) => facts) ? named : null,
    }
  })
  // An Enhancement VS Data has not read, or whose reserves it leaves unresolved, may exempt its
  // bearer, so the cap goes unchecked.
  const reserveRead = (vsDataId: string) => {
    const facts = specialFactsOf(loaded, vsDataId)
    return Boolean(facts) && !facts?.reserveUnread
  }
  const ruleAndSpecialFactsComplete =
    Boolean(rules) &&
    detachmentRuleReads.every(({ option, vsRules, reserveUnread }) => {
      if (reserveUnread || !vsRules) return false
      // Any of them may be taken.
      const record = vsDetachmentRecord(loaded, null, option.id)
      return Boolean(record) && (record?.enhancements ?? []).every(({ id }) => reserveRead(id))
    })
  const reserveExemptionSelectors = detachmentRuleReads.flatMap(({ named }) => named.flatMap(({ facts }) => facts?.reserveSelectors ?? []))
  const specials = detachmentSpecialsOf(loaded, chosen, rules?.detachmentDetails.get(rulesId))
  const battleSizes = battleSizesOf(loaded)
  const budget = detachmentPointBudget(data.limit, battleSizes)
  const spent = purchased.reduce((total, option) => total + (option.points ?? 0), 0)
  const titanHeld =
    data.detachmentIds.length - costs.detachmentIds.length + (data.borrowedDetachmentId && !costs.borrowedDetachmentId ? 1 : 0)
  const detachmentError = !loaded.factions.some((faction) => faction.id === data.catalogueId)
    ? 'This roster uses a replaced faction catalogue. Choose a current faction and detachment.'
    : withoutDetachments && titanHeld
      ? // Null where VS Data's checker already says the army takes no Detachment.
        vsDataPlaces(loaded.vsRoster, data)
        ? null
        : `This roster has ${titanHeld === 1 ? 'a detachment' : 'detachments'}, which this army cannot take.`
      : chosen.length !== data.detachmentIds.length
        ? 'This roster has a detachment that is no longer available. Choose a current detachment.'
        : detachmentPointsError(purchased, budget, data.waivedRules)

  const { picked, roster, vsPrices } = rosterForces(loaded, data, detachmentSelection, unitCache ?? sharedBuiltUnitsFor(loaded))
  // Abilities, grants and battle-setup picks read each pick at its place here, after the
  // Detachments.
  const selections = [...roster, ...picked.map((unit) => rosterSelectionOf(unit.entryId))]
  const pickAt = new Map(picked.map((unit, at) => [unit, roster.length + at] as const))
  const reads = fieldedReadsOf(loaded, data, picked)
  const { vsKeywordsAt, ownSelectionsOf, fieldedNamesOf } = reads
  const unitKeywordsOf = reads.keywordsOf
  const grantKeywordsOf = reads.grantKeywordsOf
  const catalogueOfUnit = (unit: (typeof picked)[number]) => unitCatalogueId(data, unit)
  const placeOf = (unit: (typeof picked)[number]) => pickAt.get(unit)!
  const { points: unitPoints, printed: printedPoints, adjustment, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices)
  const frozen = frozenPicksOf(data, picked)
  const points = adjustment + frozenPointsOf(frozen) + unbuiltPointsOf(loaded, costs, picked, frozen)
  // VS Data's ally points limits count what each unit costs the list, and a pick read in its saved
  // rules version by its datasheet.
  const checkedUnits = picked.map((unit) => ({
    ...unit,
    vs: unit.vs.rulesVersion ? undefined : unit.vs.unit,
    points: unitPoints.get(unit.key) ?? 0,
  }))
  // Legality reads the list as stored, so a Detachment it holds but doesn't buy is refused; only
  // those it buys give keywords.
  const vsChecked = vsDataCheck(loaded.vsRoster, withBought(loaded, data), checkedUnits)
  const vsData = vsChecked?.errors ?? null
  // Only King of the Colosseum's construction rules need contextual datasheet stats.
  const vsShelfReadAt = vsPickShelfReadFor(loaded, data, vsUnitsOf(data, picked))
  const constructionUnits = isKotcLimit(data.limit)
    ? picked.map((unit) => {
        // Keywords include its Detachment's, as the War Dogs' BATTLELINE in a Houndpack Lance,
        // while Toughness is the printed one (`constructionFactsOf`).
        const vsKeywords = vsKeywordsAt(unit.key)
        const sheet = vsKeywords ? constructionFactsOf(loaded, catalogueOfUnit(unit), unit.entryId) : null
        return {
          entryId: unit.entryId,
          name: unit.name,
          // One VS Data places in no list reads only the keywords the list's Detachments give it.
          keywords: vsKeywords ?? fieldedNamesOf(unit, []),
          toughness: sheet?.toughness ?? null,
          warlord: hasWarlordToggle(unit.toggles),
        }
      })
    : []
  const pickedByKey = new Map(picked.map((unit) => [unit.key, unit]))
  // The roster's book's index, which its card and its check both read (`attachmentIndexFor`).
  const attachmentIndex = attachmentIndexFor(loaded, data.catalogueId)
  const attachedByHost = groupBy(data.units.keys(), (key) => attachmentHost(data.units, key))
  const specialsByKey = new Map(
    picked.map((unit) => [
      unit.key,
      // A pick taking none still names those its Detachment gives it on its own
      // (`automaticEnhancements`).
      vsSpecials(
        loaded,
        unit.vs,
        specials.automaticEnhancements(unit.vs).map(({ enhancement }) => enhancement),
      ),
    ]),
  )
  // Under the name the list holds each by (`specialsByKey`).
  const heldRecordsOf = (unit: (typeof picked)[number]): { name: string; vsDataId: string }[] => {
    const names = specialsByKey.get(unit.key)!
    const vsDataId = unit.vs.unit.enhancement
    const automatic = specials
      .automaticEnhancements(unit.vs)
      .map(({ enhancement }) => ({ name: enhancement.name, vsDataId: enhancement.id }))
    // `vsSpecials` names the one it takes first among its kind.
    const upgrade = vsDataId && vsDefinitionsIn(loaded, unit.vs)?.get('enhancement', vsDataId)?.data.type === 'upgrade'
    const own = vsDataId ? [{ name: (upgrade ? names.upgrades : names.enhancements)[0] ?? vsDataId, vsDataId }] : []
    return uniqueBy([...own, ...automatic], (record) => record.vsDataId)
  }
  const heldRecordsByKey = new Map(picked.map((unit) => [unit.key, heldRecordsOf(unit)]))
  const earlyArrivalsByKey = new Map(
    picked.map((unit) => {
      const definitions = vsDefinitionsIn(loaded, unit.vs)
      const heldRules = [
        ...heldRecordsByKey.get(unit.key)!.map(({ vsDataId }) => vsDataId),
        ...(definitions ? vsActingAbilities(definitions, unit.vs.unit) : []),
      ]
      return [unit.key, heldRules.flatMap((rule) => earlyArrivalOf(specialFactsOf(loaded, rule)))] as const
    }),
  )
  const armyEarlyArrivals = [
    ...detachmentRuleReads.flatMap(({ named }) => named.flatMap(({ facts }) => earlyArrivalOf(facts))),
    ...[...earlyArrivalsByKey.values()].flat(),
  ].filter(({ to }) => to === 'friendly')
  // Core rules: no unit, attached units included, has more than one enhancement, and an upgrade is
  // one, as are those a pick kept as last built names.
  const enhancementsPerUnitErrors = [...attachedByHost].flatMap(([host, keys]) => {
    const held = keys.reduce((total, key) => {
      const names = specialsByKey.get(key) ?? frozen.get(key)
      return total + (names ? names.enhancements.length + names.upgrades.length : 0)
    }, 0)
    const unit = data.units[host]
    if (held <= 1 || !unit) return []
    const entryName = pickedByKey.get(host)?.name ?? unbuiltNameOf(loaded, data, rules?.importNames?.datasheetNames, unit)
    return [{ entryId: unit.entryId, entryName, message: `has ${held} enhancements, but a unit, attached or not, can have only one` }]
  })

  // VS Data's checker counts these at every other size; a list with no count to read is held to no
  // cap.
  const enhancementsHeld =
    vsChecked && isKotcLimit(data.limit)
      ? (countedEnhancements(vsChecked.definitions, { ...vsChecked.roster, units: picked.map((unit) => unit.vs.unit) }) ?? 0)
      : 0
  // VS Data says which Detachments a unit needs wherever it places the list.
  const detachmentLocks = vsData === null ? detachmentLockErrors(loaded, data, picked) : []
  // The list is priced as it can now be built instead.
  const savedChanges: SavedChange[] = savedSelectionErrors(data, picked, loaded, rules?.importNames?.datasheetNames)
  // The simulator reads the same check (`attachmentErrorsAt`).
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
    // King of the Colosseum's own Detachment count, which the player can waive, stands for VS
    // Data's, and a list waiving its Warlord rule is not asked to name the model that must be its
    // Warlord.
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
  // Each selection of a shared entry reports the same broken limit.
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
        return {
          key: unit.key,
          size: { models: unit.size.models },
          enhancements,
          upgrades,
          wargear: unit.vs.wargear.map(({ name, count }) => ({ name, count })),
        }
      }),
    }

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
          ...((attachedByHost.get(attachmentHost(data.units, unit.key)) ?? []).every((key) => pickedByKey.has(key))
            ? { vsAtSelection: { [placeOf(unit)]: unit.vs.unit } }
            : {}),
        }),
        ...(heldRecordsByKey.get(unit.key) ?? []).flatMap(({ name, vsDataId }) =>
          (specialFactsOf(loaded, vsDataId)?.pickedGrants ?? []).map((grant) => ({ rule: name, grant })),
        ),
      ]),
    ],
    (offered) => JSON.stringify(offered),
  )
  const grantPicksFor = (keywords: readonly string[]): GrantPick[] =>
    uniqueBy(
      offeredPicks.flatMap(({ rule, grant }) => {
        const ability = grantedDeployment(grant)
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
    // Folded here so a battle snapshot, a library row and the field's placeholder all read one
    // answer.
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
    /** False where something the data no longer offers was set aside. */
    builtAsSaved: !savedChanges.length,
    /** The simulator reads these alone. */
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
      // The card reads the same attachment index the list's check does, by its own selections.
      const built = remember(
        remember(builtAttachments, attachmentIndex, () => new WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>()),
        unit.source,
        () => attachmentPartyOf(unit.entryId, attachmentIndex, ownSelectionsOf(unit)),
      )
      // A host its own wargear gives or takes away asks what each copy carries.
      const carried = carriedNamesOf(ownSelectionsOf(unit))
      const vsUnit = loaded.vs?.saved.unit(data.catalogueId, unit.entryId)
      const attachment = { ...built, attachment: inArmy(built.attachment, army, unitKeywords, carried), ...(vsUnit ? { vsUnit } : {}) }
      const hostPick = pickedByKey.get(host)
      // The unit it is attached to, as the list's check reads it, not the bodyguard at the end of a
      // chain.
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
        vsAtSelection: Object.fromEntries(
          (attachedByHost.get(host) ?? []).flatMap((key) => {
            const pick = pickedByKey.get(key)
            return pick ? [[placeOf(pick), pick.vs.unit] as const] : []
          }),
        ),
        ...(hostPick ? { host: placeOf(hostPick) } : {}),
        leads: () => joinRole === 'leader',
        // A unit with no catalogue tree is among them.
        ...(others.length
          ? {
              attachedUnits: () =>
                others.flatMap((key) => {
                  const other = pickedByKey.get(key)
                  return other ? [{ keywords: grantKeywordsOf(other), names: [other.name], host: key === host }] : []
                }),
            }
          : {}),
        // A grant to some of its models is checked against these.
        vsUnit: unit.vs.unit,
        // Read in the release that built it, as its grant keywords are (`grantKeywordsOf`).
        vsDefinitions: vsDefinitionsIn(loaded, unit.vs) ?? undefined,
        unitKeywords: grantKeywordsOf(unit),
        // The list's Detachment rules reach an allied pick too, from the list's own book.
        listCatalogueId: data.catalogueId,
      }
      const deployment = deploymentOf(loaded, unit, catalogueId, abilityContext)
      const grantPicks = grantPicksFor(unitKeywords).filter(
        (pick) =>
          !(deployment.formationOptions as readonly string[]).includes(pick.ability) &&
          !(deployment.prebattleRules as readonly string[]).includes(pick.ability),
      )
      const { enhancements: selectedEnhancements, upgrades } = specialsByKey.get(unit.key)!
      const vsDefinitions = vsDefinitionsIn(loaded, unit.vs)
      const choices = describedChoicesOf(loaded, unit, vsDefinitions, specials)
      const fixedEnhancements = fixedEnhancementsOf(loaded, unit, selectedEnhancements, choices, specials)
      const strategicReserveExempt =
        reserveExemptionSelectors.some((selector) => matchesKeywordSelector(selector, unitKeywords)) ||
        (heldRecordsByKey.get(unit.key) ?? []).some(({ vsDataId }) => Boolean(specialFactsOf(loaded, vsDataId)?.reserveExemption))
      const arrivesEarly =
        earlyArrivalsByKey.get(unit.key)!.some(({ to }) => to === 'unit') ||
        armyEarlyArrivals.some(({ keywords }) => !keywords || keywords.some((selector) => matchesKeywordSelector(selector, unitKeywords)))
      // A VS pick's allegiance is no wargear, but the roster names it beside its wargear as it
      // names a catalogue mark.
      const allegiance = unit.vs.unit.allegiance && vsDefinitions?.get('allegiance', unit.vs.unit.allegiance)?.name
      const wargear = unit.vs.wargear
      const held: HeldWargear[] = allegiance ? [...wargear, { name: allegiance, count: 1 }] : wargear
      const wargearRecords = held.map((piece) => piece.records ?? null)
      const { modelLines, wounds } = builtLinesOf(loaded, unit, catalogueId, data.units[unit.key]?.custom, held)
      const unitEmbarking = vsDefinitions && embarkingOf(loaded, unit)
      const embarksWithOwnUnit = unitEmbarking
        ? ownUnitEmbarking(vsDefinitions, unit.vs.unit, unitKeywords, modelLines, unitEmbarking)
        : undefined
      // Without the VS pick's allegiance, which the list writes on its own.
      const kindLines = mode === 'export' ? modelKindLinesOf(unit.vs.carriers, wargear, unit.size.models) : undefined
      return {
        key: unit.key,
        entryId: unit.entryId,
        name: unit.name,
        ...(unit.unnamed ? { unnamed: true as const } : {}),
        // Keeps what the picker offered a Legends or Crucible unit as in a list sealed or fielded
        // from this price.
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
        ...(embarksWithOwnUnit ? { embarksWithOwnUnit } : {}),
        ...(grantPicks.length ? { grantPicks } : {}),
        ...(strategicReserveExempt ? { strategicReserveExempt: true } : {}),
        ...(arrivesEarly ? { arrivesEarly: true } : {}),
        ...(unitKeywords.some((keyword) => keyword.toLowerCase() === 'transport') ? { transport: true } : {}),
        // Wargear above reads the printed names; the list says what an upgrade is under its own
        // heading.
        choices: choices.map((choice) =>
          choice.kind === 'upgrade'
            ? { ...choice, options: choice.options.map((option) => ({ ...option, name: withoutUpgrade(option.name) })) }
            : choice,
        ),
        models: unit.vs.models,
        ...(modelLines ? { modelLines } : {}),
        ...(kindLines ? { kindLines } : {}),
        ...(wounds === undefined ? {} : { wounds }),
        toggles: unit.toggles,
        // The builder edits the pick against these on the device.
        ...(vsDefinitions ? { vs: vsUnitRecords(vsDefinitions, unit.vs.unit.unit, vsArmyOf(loaded, data.catalogueId)) ?? undefined } : {}),
        enhancements: selectedEnhancements,
        ...(fixedEnhancements.length ? { fixedEnhancements } : {}),
        upgrades,
        wargear: held.map(({ name, count }) => ({ name, count })),
        ...(wargearRecords.some(Boolean) ? { wargearRecords } : {}),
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
 * A Combat Patrol is taken whole, so it costs nothing and breaks no building rule, and whoever
 * shows or fields its units reads the patrol (`listPatrol`).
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

/** Each is read when first asked, so a check reads only what it needs. */
function fieldedReadsOf(loaded: LoadedCatalogue, data: PriceInput, picked: readonly PricedPick[]) {
  let vsKeywords: ReturnType<typeof vsPickKeywordsFor> | undefined
  const vsKeywordsAt = (key: number) => (vsKeywords ??= vsPickKeywordsFor(loaded, data, vsUnitsOf(data, picked)))(key)
  const byKey = new Map(picked.map((unit) => [unit.key, unit]))
  const fielded = data.units.map((_, key) => {
    const unit = byKey.get(key)
    return unit && { entryId: unit.entryId, catalogueId: unitCatalogueId(data, unit), vs: unit.vs, warlord: hasWarlordToggle(unit.toggles) }
  })
  const unmetIn = conditionalKeywordsUnmetIn(loaded, data, fielded)
  const unmetOf = (unit: PricedPick) => unmetIn({ entryId: unit.entryId, catalogueId: unitCatalogueId(data, unit) })
  const givenIn = detachmentKeywordsIn(loaded, data)
  // Without those held only under conditions the list doesn't meet, and with those the list's
  // Detachments give.
  const fieldedNamesOf = (unit: PricedPick, names: string[]) => givenIn(withoutUnmet(names, unmetOf(unit)))
  // A pick VS Data places in no list reads no keywords of its own.
  const keywordsOf = (unit: PricedPick) => vsKeywordsAt(unit.key) ?? []
  // Read in the release that built the pick, a saved version's included, else as `keywordsOf` reads
  // them.
  let vsFielded: ReturnType<typeof vsPickFieldedKeywordsFor> | undefined
  const vsFieldedAt = (key: number) => (vsFielded ??= vsPickFieldedKeywordsFor(loaded, data, vsUnitsOf(data, picked)))(key)
  const grantKeywordsOf = (unit: PricedPick) => vsFieldedAt(unit.key) ?? keywordsOf(unit)
  const ownSelectionsOf = (unit: PricedPick) => vsOwnSelections(loaded, unit.entryId, unit.vs)
  return { vsKeywordsAt, keywordsOf, grantKeywordsOf, ownSelectionsOf, fieldedNamesOf }
}

/**
 * Each at the position of the unit it is about, checked against the roster's book's record
 * (`attachmentIndexFor`).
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
    // A pick nothing builds is named as its saved change names it, so no error about it reads as
    // its ID.
    data.units.map((saved, key) => pickedByKey.get(key)?.name ?? unbuiltNameOf(loaded, data, names, saved)),
    data.units.map((unit) => loaded.vs?.saved.unit(data.catalogueId, unit.entryId)),
  )
}

/**
 * The errors pricing reports (`attachmentErrors`) before they are said once, from the same shared
 * builds.
 */
export function rosterAttachmentErrors(data: PriceInput, loaded: LoadedCatalogue) {
  const { selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const { picked } = rosterForces(loaded, data, detachmentSelection, sharedBuiltUnitsFor(loaded))
  return listAttachmentErrorsOf(loaded, data, picked, fieldedReadsOf(loaded, data, picked))
}

/**
 * An attachment is judged only by the units at `positions`, one attached unit, and by which others
 * the list holds, since the simulator asks this for every loadout it tries.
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

const priceIn = (mode: 'full' | 'export') => (data: PriceInput, loaded: LoadedCatalogue | null, loadedRules: LoadedRules | null) => {
  const result = calculateRoster(data, loaded, loadedRules, mode)
  if (!result || result.kind !== 'full') return null
  const { kind: _, ...price } = result
  return price
}
export const calculateRosterPrice = priceIn('full')
export const calculateRosterExportPrice = priceIn('export')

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
 * A player picks one card at each battle's Mission step or when sealing, so naming none of several
 * is a list's normal state, not a problem.
 */
export function resolveDisposition(allowed: readonly string[], selected: string | null) {
  return allowed.includes(selected ?? '') ? selected : allowed.length === 1 ? allowed[0]! : null
}

const pickBounds = ({ count, withinInches, limited }: PickedGrant) => ({
  ...(count ? { count } : {}),
  ...(withinInches ? { withinInches } : {}),
  ...(limited ? { limited } : {}),
})

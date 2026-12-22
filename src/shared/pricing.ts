import { groupBy, RecentlyUsed, uniqueBy, remember } from '../core/collections'
import { armyIds, attachmentPartyOf, carriedNamesOf, inArmy, listAttachmentErrors, roleOn } from '../core/attach'
import { attachmentHost } from '../core/attachedUnits'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import { vsPickIn } from '../core/vsPickUpgrade'
import { canonicalDetachmentName } from '../core/detachmentName'
import {
  borrowedDispositionError,
  battleSizeOf,
  detachmentPointBudget,
  detachmentPointsError,
  enforces,
  isKotcLimit,
  type ModelLine,
} from '../core/battle'
import { type CatalogueIndex, targetOf } from '../core/catalogue'
import {
  battleSizeSelection,
  ENHANCEMENT_COST,
  enhancementLimit,
  evaluate,
  evaluateForces,
  keywordNames,
  keywordsBySelection,
  pointCapErrors,
  type Selection,
  unknownSelectionNote,
} from '../core/evaluate'
import { type ModelKind, modelKindsOf, modelRowSources, choiceOptionWargear, ownChoiceOptionWargear } from '../core/modelKinds'
import { type LabelUnit, rosterLabel } from '../core/rosterLabel'
import { buildUnit, type BuiltUnit, fieldsSavedChoice, resolveUnitChoice } from '../core/roster'
import { countedEnhancements, holdsAutomatically, leadsByOwnRule } from '../core/vsDataRoster'
import { pointsAt } from '../core/vsDataPoints'
import { type UnavailableSelection, unavailableRosterSelections } from '../core/rosterSelections'
import { isRosterToggle } from '../core/definitions'
import { type ChoiceOptions, hasWarlordToggle, isUnitCompositionChoice, type UnitChoice, unitChoices } from '../core/unitChoices'
import { withUnitSpread } from '../core/unitSpread'
import { wargearOf } from '../core/wargear'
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
  datasheetConstructionFactsIn,
  datasheetIn,
  keywordsIn,
  modelKindLinesOf,
  modelLinesOf,
  offeredPicksIn,
  removedAbilitiesIn,
  vsCarriesCharacteristicChanges,
  vsEnhancementGrantsOf,
  vsWargearGrantsOf,
  vsPrintedBearerLines,
  vsDetachmentRules,
  fieldedWoundsOf,
  woundsOf,
} from './catalogue'
import { type CombatCarrier, combatCarriers, defendingCarrier } from '../core/combatLoadout'
import { onVsLines, vsCarriersOnBearerLines, vsCharacteristicGrants } from './vsCarrierProfiles'
import { defendingSheet } from '../core/datasheetStructure'
import { matchesKeywordSelector } from '../core/keywords'
import type { GrantPick } from '../core/battle'
import type { PickedGrant } from '../core/textFacts'
import { describedEnhancements } from './catalogueDescriptions'
import { cardName } from './cardName'
import { descriptionKey } from './datacards'
import { bookNameIn, factionDisplayName } from './factionNames'
import { detachmentDispositions, detachmentNamed } from './factionReferences'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import {
  constructionFactsOf,
  contextualUnitLimit,
  detachmentsUnlocking,
  shelfIn,
  shelfOfNames,
  unitIdsIn,
  vsShelfOf,
} from './cataloguePicker'
import { conditionalKeywordsUnmetIn, detachmentKeywordsIn, vsKeywordsWithName, withoutUnmet } from './fieldedKeywords'
import { boughtDetachmentIds, isDetachmentWrapperLimit, rosterDetachments } from './rosterDetachments'
import { boughtEnhancements, unboughtEnhancementNeeds, withBoughtChoices } from './boughtEnhancements'
import {
  choiceOptionsForPricing,
  mfmOptionAdjustment,
  optionPoints,
  mfmUnitFor,
  unitPointAdjustment,
  vsDataUnitPrice,
  type VsChargedPick,
} from './unitPoints'
import { isUpgrade, withoutUpgrade } from './mfm'
import { deploymentRules, grantedDeployment } from './rosterDeployment'
import {
  type CheckedUnit,
  vsDataChecks,
  vsDataEnhancementOptions,
  vsDataEnhancementsRefused,
  vsDataCheck,
  vsDataAllyLimited,
  vsDataUnheld,
  vsDataPlaces,
  vsDataWithoutDetachments,
  SAVED_CHOICE_UNAVAILABLE,
  vsPickErrors,
  vsPickFacts,
  vsRecordFactsOf,
  vsRuleCombatOf,
} from './vsDataLegality'
import { vsCoreAbilitiesOf } from './vsDataCoreAbilities'
import { vsOnlySheet } from './vsOnlySheet'
import { vsDetachmentRecord } from './detachmentRecords'
import { reminderIn } from './textFacts'
import { heldWargear, replacementKey, type ReplacementSource } from './heldWargear'
import { isCatalogueSelfContradiction, kotcViolations, warlordCountProblem } from './formatRestrictions'
import { vsDataRefusedUnits, vsDataUnofferedAllies, vsUnitName } from './vsDataOffers'
import { inBook, isVsOnlyEntry, pickBookOf, vsMfmDetachment, vsMfmUnit } from './vsDataPoints'
import { attachmentIndexFor } from './vsBookAttachments'
import { datasheetsOf, type LoadedCatalogue } from './catalogueIndex'
import { type LoadedRules, rulesFaction } from './rules'
import { type ImportNames, storedNames } from './importNames'
import { nonMatchedPlayKindIn } from './catalogueUnit'
import type { NonMatchedPlayKind } from '../core/name'
import type { PriceInput } from '../contracts/schemas'
import { type FrozenPick, servedFrozenPick } from '../core/frozenPicks'

/** A priced unit's Legends or Crucible mark; a matched-play one carries none. */
const nonMatchedPlayOf = (kind: NonMatchedPlayKind | null) => (kind ? { nonMatchedPlay: kind } : {})

/** A built unit depends only on its pick, the battle size and the detachments, so every price on one catalogue shares it. */
const sharedBuiltUnits = new WeakMap<LoadedCatalogue, Map<string, BuiltUnit | null>>()
const sharedBuiltUnitsFor = (loaded: LoadedCatalogue) =>
  remember(sharedBuiltUnits, loaded, () => new RecentlyUsed<string, BuiltUnit | null>(2_000))

/** Projections of one built unit, kept for as long as the unit itself is. */
const builtModelKinds = new WeakMap<BuiltUnit, ModelKind[]>()
// By the attachment index it was read against, as one built unit can stand in lists of different books.
const builtAttachments = new WeakMap<CatalogueIndex, WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>>()
const builtModelLines = new WeakMap<BuiltUnit, { modelLines: ModelLine[] | undefined; wounds?: number | null }>()

/**
 * A list as the catalogue reads it: every pick expanded, grouped by the book it
 * came from. The whole price and the points alone both start here, so a library row
 * and the editor cannot disagree on a total.
 */
function rosterForces(
  loaded: LoadedCatalogue,
  data: PriceInput,
  detachmentSelection: readonly Selection[],
  unitCache?: Map<string, BuiltUnit | null>,
) {
  // Every force says which battle size it is, because the caps conditioned on it are
  // written for the largest game and lowered from there. An ally sits in a force of
  // its own and asks the same question, and the answer has to be in there with it —
  // but only once per force, because the roster may hold one battle size in all.
  const battleSize = battleSizeSelection(loaded.index, data.limit)
  const configuration = battleSize ? [battleSize] : []
  const roster = [...configuration, ...detachmentSelection]
  const rosterKey = unitCache && JSON.stringify([loaded.index.revision, data.catalogueId, roster])
  const picked = data.units.flatMap((wanted, key) => {
    const cacheKey = rosterKey && `${rosterKey}${JSON.stringify(wanted)}`
    let built = cacheKey ? unitCache?.get(cacheKey) : undefined
    if (built === undefined) {
      built = buildPick(loaded, wanted, data, { primaryCatalogueId: data.catalogueId, mustering: true, roster })
      if (cacheKey) unitCache?.set(cacheKey, built)
    }
    if (!built) return []
    const source = built
    // Repeated picks need distinct top-level identities for contextual evaluation.
    if (unitCache && built.selection) built = { ...built, selection: { ...built.selection } }
    const entry = loaded.index.definitions.get(wanted.entryId)
    const vsUnit = built.vs && vsDefinitionsIn(loaded, built.vs)?.get('unit', built.vs.unit.unit)
    const vsName = vsUnit && vsUnitName(vsUnit)
    const named = entry?.name ?? vsName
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
      const definitions = other.vs && vsDefinitionsIn(loaded, other.vs)
      return other.toggles.some(
        (toggle) => toggle.name === 'Warlord' && toggle.required && (!definitions || leadsByOwnRule(definitions, toggle.key)),
      )
    }
    const others = warlords.filter((other) => other !== unit && frees(other))
    if (!others.length) continue
    // A Warlord with no catalogue tree, as a unit only VS Data defines, reaches a VS pick's toggle but not the tree's roster.
    const context = {
      primaryCatalogueId: data.catalogueId,
      mustering: true,
      roster: [...roster, ...others.flatMap((other) => (other.selection ? [other.selection] : []))],
      warlordElsewhere: true as const,
    }
    const beside = buildPick(loaded, data.units[unit.key]!, data, context)?.toggles
    unit.toggles = unit.toggles.map((toggle) => {
      if (toggle.name !== 'Warlord' || beside?.some((other) => other.key === toggle.key && other.required)) return toggle
      const { required: _met, ...free } = toggle
      return free
    })
  }
  const forceSelections = new Map<string, Selection[]>([[data.catalogueId, [...roster]]])
  // A pick with no catalogue tree, as a unit only VS Data defines, stands in no force: VS Data alone prices and checks it.
  for (const unit of picked) {
    if (!unit.selection) continue
    const owner = unitCatalogueId(data, unit)
    const force = forceSelections.get(owner) ?? [...configuration]
    force.push(unit.selection)
    forceSelections.set(owner, force)
  }
  // A VS pick's price is VS Data's for the whole list, copies counted across it; one VS Data leaves unpriced has none.
  return { picked, forceSelections, roster, vsPrices: vsPickPrices(loaded, data, vsUnitsOf(data, picked)) }
}

type ReplacementChoice = {
  key: string
  options: readonly { id: string; count: number; max: number }[]
}

function legalReplacementPairs(
  entryId: string,
  selection: Selection,
  choices: readonly ReplacementChoice[],
  models: readonly ModelKind[],
  index: CatalogueIndex,
  options: ChoiceOptions,
): ReadonlyMap<string, ReplacementSource[]> {
  type Found = { choice: ReplacementChoice; option: ReplacementChoice['options'][number] }
  const find = ({ choiceKey, optionId }: ReplacementSource): Found | null => {
    const choice = choices.find((candidate) => candidate.key === choiceKey)
    const option = choice?.options.find((candidate) => candidate.id === optionId)
    return choice && option ? { choice, option } : null
  }
  const evaluated = (candidate: Selection) =>
    evaluate([...(options.roster ?? []), candidate], index, { primaryCatalogueId: options.primaryCatalogueId })
  let baseline: Set<string> | null = null
  const legal = (taker: Found, donor: Found) => {
    const wanted = new Map<string, Record<string, number>>()
    for (const [found, delta] of [
      [donor, -1],
      [taker, 1],
    ] as const) {
      const counts = wanted.get(found.choice.key) ?? {}
      counts[found.option.id] = found.option.count + delta
      wanted.set(found.choice.key, counts)
    }
    let candidate = selection
    for (const [key, counts] of wanted) candidate = withUnitSpread(candidate, key, counts, index, options)
    const rebuilt = unitChoices(entryId, candidate, index, options)
    const rebuiltCount = (found: Found) =>
      rebuilt.find((choice) => choice.key === found.choice.key)?.options.find((option) => option.id === found.option.id)?.count ?? 0
    if (rebuiltCount(taker) !== taker.option.count + 1 || rebuiltCount(donor) !== donor.option.count - 1) return false
    baseline ??= new Set(evaluated(selection).errors.map((error) => `${error.entryId}\0${error.message}`))
    return evaluated(candidate).errors.every((error) => baseline?.has(`${error.entryId}\0${error.message}`))
  }

  const found = new Map<string, ReplacementSource[]>()
  for (const model of models) {
    for (const takerRow of model.rows.filter((row) => row.pieces?.length)) {
      const donors = model.rows.filter(
        (row) => row !== takerRow && takerRow.pieces?.some((piece) => routeSlug(piece) === routeSlug(row.name)),
      )
      for (const takerSource of modelRowSources(takerRow)) {
        const taker = find(takerSource)
        if (!taker || taker.option.count < taker.option.max) continue
        for (const donorRow of donors) {
          for (const donorSource of modelRowSources(donorRow)) {
            const donor = find(donorSource)
            if (!donor || donor.option.count <= 0 || !legal(taker, donor)) continue
            const key = replacementKey(takerSource)
            const replacements = found.get(key) ?? []
            if (!replacements.some((source) => replacementKey(source) === replacementKey(donorSource))) {
              replacements.push(donorSource)
              found.set(key, replacements)
            }
          }
        }
      }
    }
  }
  return found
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
function detachmentLockErrors(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  roster: readonly Selection[],
) {
  return picked.flatMap((unit) => {
    if (data.units[unit.key]?.catalogueId) return []
    const offeredBy = detachmentsUnlocking(loaded, data.catalogueId, unit.entryId, { ids: data.detachmentIds, selections: roster })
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

const pickedMfmUnit = (loaded: LoadedCatalogue, data: PriceInput, unit: PickedUnit) =>
  mfmUnitFor(loaded, unitCatalogueId(data, unit), unit.entryId, data.detachmentIds)

/** One error's identity, so a sentence about the same entry is said once. */
const errorKey = (error: { entryId: string; entryName: string; message: string }) =>
  JSON.stringify([error.entryId, error.entryName, error.message])

/**
 * The picks VS Data checks, fielded by their VS Data IDs, and those of them it prices: their catalogue builds stay in the
 * tree only for the other picks' conditions. In a list VS Data cannot place, their own roster limits stay the catalogue's.
 */
function vsPicksOf(
  picked: readonly { key: number; selection?: Selection; vs?: unknown }[],
  vsPrices: ReadonlyMap<number, number>,
  ownLimits: (unit: { key: number }) => boolean,
) {
  const vs = picked.flatMap((unit) => (unit.vs && unit.selection ? [{ ...unit, selection: unit.selection }] : []))
  return {
    checked: new Set(vs.map((unit) => unit.selection)),
    priced: new Set(vs.flatMap((unit) => (vsPrices.has(unit.key) ? [unit.selection] : []))),
    ownLimits: new Set(vs.flatMap((unit) => (ownLimits(unit) ? [unit.selection] : []))),
  }
}

function selectionPointsOf(forces: readonly (readonly Selection[])[], evaluated: { selectionPoints: readonly (readonly number[])[] }) {
  const points = new Map<Selection, number>()
  forces.forEach((force, forceAt) => force.forEach((selection, at) => points.set(selection, evaluated.selectionPoints[forceAt]?.[at] ?? 0)))
  return points
}

/**
 * What each pick costs, by its place in the list, and what that adds to the catalogue's total: VS Data's price for a pick
 * VS Data prices, which the catalogue's evaluation leaves at nothing; for any other pick, the catalogue's points moved to
 * VS Data's price of its datasheet, read from its catalogue tree.
 */
function unitPointsOf(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  vsPrices: ReadonlyMap<number, number>,
  catalogued: ReadonlyMap<Selection, number>,
) {
  const points = new Map<number, number>()
  // The VS Data unit each pick VS Data's calculation charged, as which copy and at what price, which its options then show.
  const charged = new Map<number, { pick: VsChargedPick; copy: number; points: number }>()
  let adjustment = 0
  // Each pick nothing prices, by position.
  const unpriced = new Set<number>()
  const copies = new Map<string, number>()
  // Enhancement prices are VS Data's alone: one its Detachment leaves out keeps the catalogue's price.
  const detachments = rosterDetachments(loaded, data.catalogueId, data.detachmentIds).chosen.flatMap(
    (option) => vsMfmDetachment(loaded.vsPoints, option.id) ?? [],
  )
  for (const unit of picked) {
    const catalogueId = unitCatalogueId(data, unit)
    const definition = loaded.index.definitions.get(unit.entryId)
    const sheetId = definition ? targetOf(definition, loaded.index.definitions).id : unit.entryId
    const copy = (copies.get(sheetId) ?? 0) + 1
    copies.set(sheetId, copy)
    const priced = vsPrices.get(unit.key)
    if (priced !== undefined) {
      points.set(unit.key, priced)
      adjustment += priced
      continue
    }
    const own = (unit.selection && catalogued.get(unit.selection)) ?? 0
    const vsData = vsDataUnitPrice(loaded, data.catalogueId, unit.entryId, data.detachmentIds, detachments, unit, copy)
    if (vsData?.charged) charged.set(unit.key, { pick: vsData.charged, copy, points: vsData.points })
    // A pick built with no catalogue tree, which VS Data prices at none of its sizes, has no price to read: it counts at
    // nothing and the list reports it (`UNPRICED_PICK`), so it never stands as free in a legal list. Only a VS pick
    // builds without the tree, and a VS pick takes no kept record (`servedFrozenPick`), whose key never says its VS size.
    // A catalogue with no VS Data points at all, as a device's offline copy saved without them (`constructionSource`),
    // prices no such pick, so it reports none.
    if (vsData === null && !unit.selection) {
      if (loaded.vsPoints) unpriced.add(unit.key)
      points.set(unit.key, 0)
      continue
    }
    const difference =
      vsData !== null
        ? vsData.points - own
        : unitPointAdjustment(loaded, data.catalogueId, catalogueId, unit.entryId, unit.size.models, copy, data.detachmentIds) +
          mfmOptionAdjustment(loaded.index, unit, pickedMfmUnit(loaded, data, unit), detachments, {
            primaryCatalogueId: data.catalogueId,
            mustering: true,
          })
    points.set(unit.key, own + difference)
    adjustment += difference
  }
  return { points, adjustment, charged, unpriced }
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
  // A datasheet is the VS Data unit its saved ID stands for, as VS Data numbers copies by unit (`priceVsRoster`), so two
  // saved IDs of one unit, as an older catalogue file and a newer one name it, count as copies of it; else the
  // catalogue's datasheet the entry links to, else the ID itself.
  const sheetOf = (saved: PriceInput['units'][number]) => {
    const vsUnit = inBook(loaded.vsRoster?.units, saved.catalogueId ?? data.catalogueId, saved.entryId)
    if (vsUnit) return `vs:${vsUnit}`
    const definition = loaded.index.definitions.get(saved.entryId)
    return definition ? targetOf(definition, loaded.index.definitions).id : saved.entryId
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
      vsDataUnitPrice(loaded, data.catalogueId, saved.entryId, data.detachmentIds, detachments, { choices: [], size: { models } }, copy)
        ?.points ?? null
    // Uncached: a saved entry ID is the caller's, and `mfmUnitFor` would keep every unknown one with the catalogue.
    const table = vsMfmUnit(loaded.vsPoints, saved.catalogueId ?? data.catalogueId, saved.entryId, data.detachmentIds)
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
): ReturnType<typeof selectedSpecials> {
  const enhancement = vs.unit.enhancement ? vsDefinitionsIn(loaded, vs)?.get('enhancement', vs.unit.enhancement) : undefined
  // One its Detachment gives it on its own is named beside the one it takes, but is no choice the list prices.
  const held = uniqueBy([...(enhancement ? [enhancement] : []), ...automatic], (candidate) => candidate.id)
  const named = (upgrade: boolean) => held.filter((candidate) => (candidate.data.type === 'upgrade') === upgrade).map(({ name }) => name)
  return {
    enhancements: named(false),
    upgrades: named(true).map(withoutUpgrade),
    specialSelections: new Set(held.map(({ name }) => routeSlug(name))),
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
  const current = loaded.index.definitions.get(entryId)?.name
  if (current) return current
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
  data: PriceInput,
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

/**
 * Saved counts the built unit holds fewer of: a unit size it can no longer field, or models and wargear beyond what it
 * can hold even at its largest size on their own, so counts the builder remembers from a larger squad, or from models
 * other choices now take the places of, stay quiet.
 */
function changedCountErrors(
  data: PriceInput,
  picked: ReturnType<typeof rosterForces>['picked'],
  loaded: LoadedCatalogue,
  roster: readonly Selection[],
  unitCache: Map<string, BuiltUnit | null>,
) {
  const rosterKey = JSON.stringify([loaded.index.revision, data.catalogueId, roster])
  return picked.flatMap((unit) => {
    // A VS pick's own selections are checked by VS Data; the catalogue's choices it keeps are not what it fields.
    if (unit.vs) return []
    const saved = data.units[unit.key]!
    // One lists may not take is to be replaced whole (`savedSelectionErrors`), so its size and counts go unsaid.
    if (!isOfferedToLists(loaded, data.catalogueId, saved.entryId)) return []
    const short = (built: BuiltUnit) =>
      Object.entries(saved.spreads ?? {}).flatMap(([key, counts]) =>
        Object.entries(counts).flatMap(([id, count]) => {
          const option = built.choices.find((choice) => choice.key === key)?.options.find((candidate) => candidate.id === id)
          return option && option.count < count ? [{ key, id, count, name: option.name, held: option.count }] : []
        }),
      )
    const largest = unit.size.options?.at(-1) ?? unit.size.max
    const holdsAlone = (count: ReturnType<typeof short>[number]) => {
      const wanted = { ...saved, models: largest, spreads: { [count.key]: { [count.id]: count.count } } }
      const cacheKey = `${rosterKey}${JSON.stringify(wanted)}`
      let alone = unitCache.get(cacheKey)
      if (alone === undefined) {
        alone = buildUnit(saved.entryId, loaded.index, largest, saved.choices, {
          primaryCatalogueId: data.catalogueId,
          mustering: true,
          roster,
          spreads: wanted.spreads,
          toggles: saved.toggles,
          floor: saved.floor,
        })
        unitCache.set(cacheKey, alone)
      }
      return !alone || !short(alone).some((other) => other.key === count.key && other.id === count.id)
    }
    return [
      ...(saved.models !== undefined && saved.models !== unit.size.models
        ? [
            {
              entryId: saved.entryId,
              entryName: unit.name,
              message: `the saved unit size of ${saved.models} models is no longer available; it now has ${unit.size.models}`,
            },
          ]
        : []),
      ...short(unit)
        .filter((count) => !holdsAlone(count))
        .map((count) => ({
          entryId: saved.entryId,
          entryName: unit.name,
          message: `the saved ${count.count}× ${count.name} is no longer available; it now has ${count.held}`,
        })),
    ]
  })
}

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
    // Where no catalogue tree builds its datasheet, it stands as its first VS pick instead (`buildPick`).
    if (unit.vs && vsPickIn(definitions, vsUnit, pick.vs)) return []
    const vs = vsFirstPickOf(loaded, book, pick.entryId) ?? vsFirstPickOf(loaded, data, pick.entryId)
    return [{ pickIndex, entryId: pick.entryId, kind: 'vs' as const, ...(vs ? { vs } : {}) }]
  })
  const found = [
    ...unavailableRosterSelections(
      saved,
      picked,
      (key, choiceKey, optionId) => {
        const unit = byKey.get(key)
        return unit?.selection && unit.size.options?.length ? resolveUnitChoice(unit.selection, choiceKey, optionId, loaded.index) : null
      },
      (key, choiceKey, optionId) => {
        const selection = byKey.get(key)?.selection
        return Boolean(selection && fieldsSavedChoice(selection, choiceKey, optionId, loaded.index))
      },
    ),
    ...lost,
  ]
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
  if (!loaded) return unavailableRosterSelections(data.units, [])
  const { selections } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  return selectionProblems(data, rosterForces(loaded, data, selections).picked, loaded)
}

// A book's name as the catalogue's tree indexes it, which names a book with no datasheets too, else as its rules version
// serves it, since a catalogue with no tree indexes no book.
const bookNameOf = (loaded: LoadedCatalogue, catalogueId: string) =>
  loaded.index.catalogues.get(catalogueId)?.name ?? bookNameIn(loaded, catalogueId) ?? ''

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
  const costs = costsOf(loaded, data)
  const { chosen: stored, selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const chosen = stored.filter((option) => costs.detachmentIds.includes(option.id))
  const { picked, forceSelections, vsPrices } = rosterForces(loaded, data, detachmentSelection, sharedBuiltUnitsFor(loaded))
  // A pick kept as last built counts at its frozen points; any other saved change leaves the list without a total.
  const frozen = frozenPicksOf(data, picked)
  if (savedSelectionErrors(data, picked, loaded).some((change) => !change.picks?.every((key) => frozen.has(key)))) return null
  const forces = [...forceSelections.values()]
  const evaluated = evaluateForces(
    forces,
    loaded.index,
    { primaryCatalogueId: data.catalogueId },
    vsPicksOf(picked, vsPrices, () => false),
  )
  const { points: unitPoints, adjustment, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices, selectionPointsOf(forces, evaluated))
  // A pick nothing prices leaves the list without a total.
  if (unpriced.size) return null
  return {
    points: evaluated.points + adjustment + frozenPointsOf(frozen),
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

/** A catalogue pick's Enhancements and upgrades: those its choices take, and `automatic`, those its tree holds besides. */
function selectedSpecials(choices: readonly UnitChoice[], automatic: readonly string[], upgradeOption: (option: SpecialOption) => boolean) {
  const selected = choices.flatMap((choice) =>
    choiceOptionsForPricing(choice)
      .filter((option) => option.count > 0)
      .map((option) => ({ name: option.name, kind: specialKind(choice, upgradeOption) })),
  )
  return {
    enhancements: uniqueNames([...selected.filter((option) => option.kind === 'enhancement').map((option) => option.name), ...automatic]),
    upgrades: selected.filter((option) => option.kind === 'upgrade').map((option) => withoutUpgrade(option.name)),
    specialSelections: new Set([
      ...selected.filter((option) => option.kind).map((option) => routeSlug(option.name)),
      ...automatic.map(routeSlug),
    ]),
  }
}

function calculateRoster(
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
    return { option, detail, ...describedEnhancements(loaded, data.catalogueId, option, detail) }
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
  // On the current rules version, whether a catalogue option is an Enhancement or an upgrade, and whose it is, are VS
  // Data's: the record the frozen maps file it under in a chosen Detachment. An earlier rules version, and a download saved
  // before the maps, read the cards' and the field manual's names instead.
  const currentDefinitions = !loaded.edition || loaded.edition.default ? vsDefinitionsOf(loaded) : null
  const filings = chosen.map((option) => loaded.vsPoints?.detachments[option.id]?.enhancementIds)
  const byVsDataId = Boolean(currentDefinitions) && filings.every(Boolean)
  const vsDataTypes = (optionId: string) =>
    filings.flatMap((filed) => {
      const id = filed?.[optionId]
      const type = id && currentDefinitions?.get('enhancement', id)?.data.type
      return type ? [type] : []
    })
  // A VS pick's options are VS Data's own records, which the frozen maps file nothing by, so it keeps the names.
  const byVsDataIdFor = (unit: { vs?: unknown }) => byVsDataId && !unit.vs
  // Whose an enhancement or upgrade is, so its summary reads as that detachment's: the one chosen detachment whose card
  // prints its name; else the one BSData files its entry under, by name in the entry's comment; else the list's only one.
  // `byId`, on the current rules version, the frozen maps stand for the cards and a list's only detachment: one they file
  // under none is no one's, and one they file under several is the one of those its entry's comment names.
  const enhancementDetachment = (optionId: string, name: string, byId: boolean) => {
    const printing = byId
      ? detachmentSpecials.filter(({ option }) => loaded.vsPoints?.detachments[option.id]?.enhancementIds?.[optionId])
      : detachmentSpecials.filter(({ detail, catalogue }) =>
          [...(detail?.enhancements ?? []), ...(detail?.upgrades ?? []), ...(catalogue?.forcedEnhancements ?? [])].some(
            (enhancement) => cardName(enhancement.name) === cardName(name),
          ),
        )
    if (printing.length === 1) return printing[0]!.option.id
    if (byId && !printing.length) return undefined
    const candidates = printing.length ? printing : detachmentSpecials
    const definition = loaded.index.definitions.get(optionId)
    const comment = definition && targetOf(definition, loaded.index.definitions).comment
    const filed = comment
      ? candidates.filter(({ option }) => joinKey(canonicalDetachmentName(option.name)) === joinKey(canonicalDetachmentName(comment)))
      : candidates
    return filed.length === 1 ? filed[0]!.option.id : undefined
  }
  // The one chosen detachment the frozen maps file an enhancement or upgrade option under, and its VS Data record there.
  const vsDataEnhancement = (optionId: string) => {
    const filed = chosen.flatMap((option) => {
      const vsDataId = loaded.vsPoints?.detachments[option.id]?.enhancementIds?.[optionId]
      return vsDataId ? [{ detachment: option.id, vsDataId }] : []
    })
    return filed.length === 1 ? filed[0] : undefined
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
  const enhancementNames = new Set(
    detachmentSpecials.flatMap(({ detail, catalogue }) => [
      ...(detail?.enhancements.map((enhancement) => routeSlug(enhancement.name)) ?? []),
      ...(catalogue?.forcedEnhancements.map((enhancement) => routeSlug(enhancement.name)) ?? []),
      ...mfmDetachments.flatMap(
        (detachment) => detachment.enhancements?.filter((entry) => !isUpgrade(entry.name)).map((entry) => routeSlug(entry.name)) ?? [],
      ),
    ]),
  )
  const upgradeOptionOf = (unit: { vs?: unknown }) =>
    byVsDataIdFor(unit)
      ? (option: SpecialOption) => vsDataTypes(option.id).includes('upgrade')
      : (option: SpecialOption) => upgradeNames.has(cardName(option.name))
  const anyFiled = filings.some((filed) => filed && Object.keys(filed).length)
  // The Enhancements a catalogue pick's tree holds, as one a Detachment forces on it: on the current rules version each
  // entry the frozen maps file under an Enhancement record, else each piece the cards or the field manual name as one.
  const heldEnhancements = ({ selection, vs }: { selection?: Selection; vs?: unknown }) => {
    if (!selection) return []
    if (!byVsDataIdFor({ vs })) {
      return enhancementNames.size
        ? wargearOf(selection, loaded.index)
            .filter((piece) => enhancementNames.has(routeSlug(piece.name)))
            .map((piece) => piece.name)
        : []
    }
    if (!anyFiled) return []
    const held: string[] = []
    const walk = (node: Selection) => {
      const definition = loaded.index.definitions.get(node.id)
      const name = definition && (targetOf(definition, loaded.index.definitions).name ?? definition.name)
      if (name && vsDataTypes(node.id).some((type) => type !== 'upgrade')) held.push(name)
      node.selections?.forEach(walk)
    }
    selection.selections?.forEach(walk)
    return held
  }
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

  const { picked, forceSelections, roster, vsPrices } = rosterForces(
    loaded,
    data,
    detachmentSelection,
    unitCache ?? sharedBuiltUnitsFor(loaded),
  )
  // Pricing is a roster being mustered, which is what a datasheet's force-scoped rules ask about.
  const options = { primaryCatalogueId: data.catalogueId, mustering: true }
  const forces = [...forceSelections.values()]
  // A pick with no catalogue tree stands in no force, but its readers place it where its sheet does (`rosterSelectionOf`),
  // so its abilities, grants and battle-setup picks read at that place, as the sheet reads them.
  const standIns = new Map(
    picked.flatMap((unit) => {
      const standIn = unit.selection ? undefined : rosterSelectionOf(loaded, unit.entryId, unit)
      return standIn ? [[unit, standIn] as const] : []
    }),
  )
  const selections = [...forces.flat(), ...standIns.values()]
  // The fielded reads a list's attachments ask about, which the simulator's check shares (`rosterAttachmentErrors`).
  const reads = fieldedReadsOf(loaded, data, picked, selections)
  const { selectionIndex, rosterKeywordsFor, vsKeywordsAt, ownSelectionsOf, fieldedNamesOf } = reads
  const unitKeywordsOf = reads.keywordsOf
  const grantKeywordsOf = reads.grantKeywordsOf
  const keywordMatrixFor = (catalogueId: string) => rosterKeywordsFor(catalogueId).map(({ keywords }) => keywords)
  const keywordsFor = (catalogueId: string, at: number) => rosterKeywordsFor(catalogueId)[at]?.keywords ?? []
  const catalogueOfUnit = (unit: (typeof picked)[number]) => unitCatalogueId(data, unit)
  // Where a pick stands in the roster's selections: its catalogue tree, or a tree-less VS pick's stand-in.
  const placeOf = (unit: (typeof picked)[number]) => {
    const selection = unit.selection ?? standIns.get(unit)
    return selection ? selectionIndex.get(selection) : undefined
  }
  // Model kinds are the dear part of a unit's projection, and the price reads them
  // twice: once to find units the catalogue composes itself, and once to draw each
  // unit's card. Project each built unit once and keep the result with it.
  // A pick is built from VS Data or from a catalogue tree, so one with neither holds no models to read.
  const modelKindsFor = (unit: (typeof picked)[number]) => {
    const { vs, selection } = unit
    if (vs) return vs.models
    return selection ? remember(builtModelKinds, unit.source, () => modelKindsOf(unit.entryId, selection, loaded.index, options)) : []
  }
  // VS Data checks the army as a whole where it records the list's book and Detachments; the catalogue's own roster
  // limits then stand only for the datasheets VS Data leaves to it.
  const placed = vsDataPlaces(loaded.vsRoster, data)
  // A unit VS Data's own limits cannot hold keeps the catalogue's, as two Emperor's Champions.
  const unheld = vsDataUnheld(
    loaded.vsRoster,
    data,
    picked.map((unit) => ({ ...unit, vs: unit.vs && !unit.vs.rulesVersion ? unit.vs.unit : undefined })),
  )
  // A VS pick leaves the catalogue's evaluation wherever VS Data places the list, prices the pick and holds it by its own
  // limits, a catalogue pick beside it or not: a unit only VS Data defines has no tree to enter it with, and VS Data's
  // checks stand for any catalogue cap or count that would have counted the others. Its tree stays in `selections`, which
  // unit cards and abilities still read.
  const left = new Set(placed ? picked.filter((unit) => vsPrices.has(unit.key) && !unheld.has(unit.key)) : [])
  const leftTrees = new Set([...left].flatMap((unit) => unit.selection ?? []))
  const evaluated = forces.map((force) => force.filter((selection) => !leftTrees.has(selection)))
  const vsPicks = vsPicksOf(picked, vsPrices, (unit) => !placed || unheld.has(unit.key))
  const whole = evaluateForces(evaluated, loaded.index, options, vsPicks)
  const selectionPoints = selectionPointsOf(evaluated, whole)
  const { points: unitPoints, adjustment, charged, unpriced } = unitPointsOf(loaded, costs, picked, vsPrices, selectionPoints)
  // What choosing a size moves a VS-charged pick's charge by, for an option no priced item resolves (`optionPoints`): a
  // choice the builder sizes the unit by (a unit composition, or options that bundle their models) shows the pick's
  // charge with the option chosen, as the builder chooses it, less its charge now. The chosen option states the unit's
  // size, so the count saved beside it and the choice's own spread go. Any other such option, as a model of a squad VS
  // Data prices by its size or an item it doesn't price, adds nothing; so does a size VS Data can't price, and one that
  // lowers the charge, the builder showing no negative price.
  const marginalCharge = (unit: { key: number; size: { options?: readonly number[] } }, choice: UnitChoice, optionId: string) => () => {
    const was = charged.get(unit.key)
    const saved = data.units[unit.key]
    const sizing =
      unit.size.options?.length &&
      (choice.bundlesModels || isUnitCompositionChoice({ name: choice.name, options: choiceOptionsForPricing(choice) }))
    if (!was || !saved || !sizing) return 0
    const { models: _saved, ...rest } = saved
    const { [choice.key]: _spread, ...spreads } = saved.spreads ?? {}
    const sized = { ...rest, choices: { ...saved.choices, [choice.key]: optionId }, spreads }
    const built = buildPick(loaded, sized, data, { primaryCatalogueId: data.catalogueId, mustering: true, roster })
    if (!built || built.vs) return 0
    const taken = vsDataUnitPrice(loaded, data.catalogueId, saved.entryId, costs.detachmentIds, mfmDetachments, built, was.copy)
    return taken ? Math.max(0, taken.points - was.points) : 0
  }
  // A pick kept as last built counts at its frozen points; any other saved pick nothing builds, at VS Data's price,
  // while the list reports it unavailable.
  const frozen = frozenPicksOf(data, picked)
  const points = whole.points + adjustment + frozenPointsOf(frozen) + unbuiltPointsOf(loaded, costs, picked, frozen)
  // VS Data's ally points limits count what each unit costs the list.
  // A pick read in its saved rules version is checked there on its own, and by its datasheet in the list's.
  const checkedUnits = picked.map((unit) => ({
    ...unit,
    vs: unit.vs && !unit.vs.rulesVersion ? unit.vs.unit : undefined,
    points: unitPoints.get(unit.key) ?? 0,
  }))
  // Legality reads the list as stored, so a Detachment it holds but doesn't buy, borrowed or not, is refused; only those it
  // buys give its units keywords.
  const vsChecked = vsDataCheck(loaded.vsRoster, withBought(loaded, data), checkedUnits)
  const vsData = vsChecked?.errors ?? null
  // A keyword's points cap is VS Data's to say wherever VS Data limits every ally it counts, as Deathwatch's 500 in a
  // chapter or the Unaligned Forces fortifications. Where it also counts a datasheet VS Data's limit doesn't list, both
  // messages show, and only the catalogue's total counts every unit.
  const keyOf = new Map(picked.flatMap((unit) => (unit.selection ? [[unit.selection, unit.key] as const] : [])))
  // A pick costs what the list pays for it; anything else in a force, what the catalogue charges.
  const pointsOf = (selection: Selection) => {
    const key = keyOf.get(selection)
    return key === undefined ? (selectionPoints.get(selection) ?? 0) : (unitPoints.get(key) ?? 0)
  }
  const pointCapResult = pointCapErrors(evaluated, loaded.index, options, pointsOf)
  const allyLimited = vsData === null ? new Set<number>() : vsDataAllyLimited(loaded.vsRoster, data, checkedUnits)
  const pointCaps = pointCapResult.errors.filter(
    (error) => !(pointCapResult.counted.get(error) ?? []).every((selection) => allyLimited.has(keyOf.get(selection) ?? -1)),
  )
  // Only King of the Colosseum's construction rules need contextual datasheet stats.
  const vsShelfReadAt = vsPickShelfReadFor(loaded, data, vsUnitsOf(data, picked))
  const constructionUnits = isKotcLimit(data.limit)
    ? picked.map((unit) => {
        const catalogueId = catalogueOfUnit(unit)
        // A VS pick's keywords are VS Data's, given by its Detachment as the War Dogs' BATTLELINE in a Houndpack Lance;
        // its Toughness is the datasheet's printed one either way, read from its VS Data unit's stat lines where no
        // catalogue tree prints the datasheet (`constructionFactsOf`).
        const vsKeywords = vsKeywordsAt(unit.key)
        const sheet = vsKeywords
          ? constructionFactsOf(loaded, catalogueId, unit.entryId)
          : datasheetConstructionFactsIn(loaded, catalogueId, unit.entryId, {
              selections,
              unitSelectionIndex: placeOf(unit),
              keywordIds: keywordsFor(catalogueId, placeOf(unit) ?? -1),
            })
        return {
          entryId: unit.entryId,
          name: unit.name,
          // A catalogue pick without the keywords its VS Data unit grants only under a condition the list doesn't meet, and
          // with those the list's Detachments give it.
          keywords: vsKeywords ?? fieldedNamesOf(unit, sheet?.keywords ?? []),
          toughness: sheet?.toughness ?? null,
          warlord: hasWarlordToggle(unit.toggles),
        }
      })
    : []
  /** Ignore limits broken inside a unit with no player choices; never suppress a limit on the unit itself or on a player-selected upgrade. */
  const composedByCatalogue = new Map<string, string>()
  if (whole.errors.some((error) => error.limit)) {
    for (const unit of picked) {
      if (modelKindsFor(unit).length) continue
      const composed = buildUnit(unit.entryId, loaded.index, unit.size.models, undefined, {
        primaryCatalogueId: data.catalogueId,
        mustering: true,
        roster,
        floor: data.units[unit.key]?.floor,
      })
      if (!composed) continue
      const walk = (node: Selection) => {
        composedByCatalogue.set(node.id, unit.name)
        const definition = loaded.index.definitions.get(node.id)
        if (definition) composedByCatalogue.set(targetOf(definition, loaded.index.definitions).id, unit.name)
        node.selections?.forEach(walk)
      }
      composed.selection.selections?.forEach(walk)
    }
  }
  const selfContradictory = new Set(whole.errors.filter((error) => isCatalogueSelfContradiction(error, composedByCatalogue)))
  const pickedByKey = new Map(picked.map((unit) => [unit.key, unit]))
  // The one attachment index a list reads, its card and its check alike: the roster's book's (`attachmentIndexFor`).
  const attachmentIndex = attachmentIndexFor(loaded, data.catalogueId)
  const attachedByHost = groupBy(data.units.keys(), (key) => attachmentHost(data.units, key))
  const specialsByKey = new Map(
    picked.map((unit) => [
      unit.key,
      // A VS pick taking none of its own still shows the one its catalogue tree is forced to take, as Pantheon of Woe's
      // Singularity Matrix on the C'tan Shard of the Deceiver; one with no tree names those VS Data's Detachments give it
      // on their own (`automaticEnhancements`).
      unit.vs && (unit.vs.unit.enhancement || !unit.selection)
        ? vsSpecials(
            loaded,
            unit.vs,
            automaticEnhancements(unit.vs).map(({ enhancement }) => enhancement),
          )
        : selectedSpecials(unit.choices, heldEnhancements(unit), upgradeOptionOf(unit)),
    ]),
  )
  // The VS Data record of each Enhancement and Upgrade a pick holds, under the name the list holds it by (`specialsByKey`):
  // a VS pick's own, and each a catalogue pick takes or its tree holds that the frozen maps file under a chosen Detachment.
  // Null where one it takes is filed under none, as on a download saved before the maps, so its facts are unknown.
  const filedRecords = (entryId: string) => [...new Set(filings.flatMap((filed) => filed?.[entryId] ?? []))]
  const heldRecordsOf = (unit: (typeof picked)[number]): { name: string; vsDataId: string }[] | null => {
    const specials = specialsByKey.get(unit.key)!
    if (unit.vs && (unit.vs.unit.enhancement || !unit.selection)) {
      const vsDataId = unit.vs.unit.enhancement
      const automatic = automaticEnhancements(unit.vs).map(({ enhancement }) => ({ name: enhancement.name, vsDataId: enhancement.id }))
      // `vsSpecials` names the one it takes first among its kind.
      const upgrade = vsDataId && vsDefinitionsIn(loaded, unit.vs)?.get('enhancement', vsDataId)?.data.type === 'upgrade'
      const own = vsDataId ? [{ name: (upgrade ? specials.upgrades : specials.enhancements)[0] ?? vsDataId, vsDataId }] : []
      return uniqueBy([...own, ...automatic], (record) => record.vsDataId)
    }
    if (!byVsDataId || !anyFiled) return specials.specialSelections.size ? null : []
    const upgradeOption = upgradeOptionOf(unit)
    // A VS pick's choices are VS Data's own records, which the frozen maps file nothing by; only its catalogue tree's
    // forced Enhancement, as an Assassin's in Veiled Blade Elimination Force, is a BSData entry they file.
    const taken = (unit.vs ? [] : unit.choices).flatMap((choice) => {
      const kind = specialKind(choice, upgradeOption)
      return kind
        ? choiceOptionsForPricing(choice)
            .filter((option) => option.count > 0)
            .map((option) => ({ id: option.id, name: kind === 'upgrade' ? withoutUpgrade(option.name) : option.name }))
        : []
    })
    if (taken.some((option) => !filedRecords(option.id).length)) return null
    const held = [...taken]
    const walk = (node: Selection) => {
      const definition = loaded.index.definitions.get(node.id)
      const name = definition && (targetOf(definition, loaded.index.definitions).name ?? definition.name)
      if (name) held.push({ id: node.id, name })
      node.selections?.forEach(walk)
    }
    unit.selection?.selections?.forEach(walk)
    const records = uniqueBy(
      held.flatMap(({ id, name }) => filedRecords(id).map((vsDataId) => ({ name, vsDataId }))),
      (record) => record.vsDataId,
    )
    // A VS pick's tree Enhancements are found by name (`heldEnhancements`), so each must also be one the maps file.
    const filedNames = new Set(records.map(({ name }) => routeSlug(name)))
    return unit.vs && specials.enhancements.some((name) => !filedNames.has(routeSlug(name))) ? null : records
  }
  const heldRecordsByKey = new Map(picked.map((unit) => [unit.key, heldRecordsOf(unit)]))
  // The wargear a unit carries as its card lists it; a catalogue pick's Enhancements and upgrades are listed under their own headings.
  const carriedWargear = (unit: (typeof picked)[number]) => {
    if (unit.vs) return unit.vs.wargear
    const tree = unit.selection
    if (!tree) return []
    // Only a taken option's pieces are read, and an option naming none is its own piece.
    const choices = unit.choices.map((choice) => ({
      ...choice,
      options: choiceOptionsForPricing(choice).map((option) => {
        const pieceCounts = option.count > 0 ? choiceOptionWargear(choice.key, option.id, tree, loaded.index, options) : []
        return pieceCounts.length ? { ...option, pieceCounts } : option
      }),
    }))
    const { specialSelections } = specialsByKey.get(unit.key)!
    const specialWargear = new Set(
      choices.flatMap((choice) =>
        specialKind(choice, upgradeOptionOf(unit))
          ? choice.options.flatMap((option) => ('pieceCounts' in option ? option.pieceCounts.map((piece) => routeSlug(piece.name)) : []))
          : [],
      ),
    )
    return heldWargear(modelKindsFor(unit), choices, wargearOf(tree, loaded.index)).filter(
      (piece) => !specialSelections.has(routeSlug(piece.name)) || specialWargear.has(routeSlug(piece.name)),
    )
  }
  // Core rules: no unit, attached units included, has more than one enhancement, and an upgrade is one.
  // A pick kept as last built holds the Enhancements and Upgrades its record names, which still count.
  const enhancementsPerUnitErrors = [...attachedByHost].flatMap(([host, keys]) => {
    const held = keys.reduce((total, key) => {
      const specials = specialsByKey.get(key) ?? frozen.get(key)
      return total + (specials ? specials.enhancements.length + specials.upgrades.length : 0)
    }, 0)
    const unit = data.units[host]
    if (held <= 1 || !unit) return []
    const entryName =
      loaded.index.definitions.get(unit.entryId)?.name ??
      pickedByKey.get(host)?.name ??
      unbuiltNameOf(loaded, data, rules?.importNames?.datasheetNames, unit)
    return [{ entryId: unit.entryId, entryName, message: `has ${held} enhancements, but a unit, attached or not, can have only one` }]
  })

  /*
   * The enhancements an army may hold, which its battle size sets for the whole army
   * rather than for anything in it. The count is the data's own: a second copy of an
   * upgrade costs no enhancement, so the army's total already excludes it.
   */
  const enhancementsAllowed = battleSizeOf(data.limit, battleSizes)?.enhancements ?? enhancementLimit(loaded.index, evaluated, options)
  // The catalogue counts the Enhancements of the picks it still evaluates, and VS Data those of the picks that left it.
  const leftDefinitions = left.size ? vsDefinitionsOf(loaded) : null
  const enhancementsHeld =
    (whole.costs[ENHANCEMENT_COST] ?? 0) +
    (leftDefinitions
      ? countedEnhancements(
          leftDefinitions,
          [...left].flatMap((unit) => (unit.vs ? [unit.vs.unit] : [])),
        )
      : 0)
  const leftToCatalogue = new Set(
    picked.filter((unit) => unheld.has(unit.key) || !vsDataChecks(loaded.vsRoster, data.catalogueId, unit)).map((unit) => unit.name),
  )
  const enhancementOptions = vsData ? vsDataEnhancementOptions(loaded.vsRoster, data.detachmentIds) : new Set<string>()
  // What VS Data's checker says instead: a datasheet's own copy limit, a keyword's roster limit (a limit on the category
  // itself, not one a unit puts on its models through it) other than one only datasheets left to the catalogue meet, and
  // an Enhancement's limits.
  // VS Data's copy limit replaces the catalogue's where VS Data also finds one broken, so a disagreement stays visible.
  const vsCopyLimits = new Set(vsData?.filter((error) => error.message.startsWith('is limited to')).map((error) => error.entryId))
  const copyLimited = new Set(
    picked.flatMap((unit) => {
      if (!vsCopyLimits.has(unit.entryId) || unheld.has(unit.key)) return []
      const definition = loaded.index.definitions.get(unit.entryId)
      return [unit.entryId, ...(definition ? [targetOf(definition, loaded.index.definitions).id] : [])]
    }),
  )
  const rosterScoped = (id: string) =>
    Boolean(
      loaded.index.categories
        .get(id)
        ?.constraints?.some((constraint) => constraint.type === 'max' && ['roster', 'force'].includes(constraint.scope)),
    )
  const rosterLimitReplaced = (error: { entryId: string; entryName: string; limit?: unknown }) =>
    vsData !== null &&
    ((error.limit !== undefined && copyLimited.has(error.entryId)) ||
      (rosterScoped(error.entryId) && !leftToCatalogue.has(error.entryName)) ||
      enhancementOptions.has(error.entryId))
  // The catalogue's tree leaves out the VS picks VS Data places, so a Warlord it requires stands only while a unit's own
  // toggle, read beside the list's Warlord, still requires it.
  const warlordUnmet = picked.some((unit) =>
    unit.toggles.some((toggle) => toggle.name === 'Warlord' && toggle.required && !toggle.selected),
  )
  const warlordMet = (error: { entryName: string; limit?: unknown }) =>
    !warlordUnmet && error.limit === undefined && isRosterToggle(error.entryName)
  // A catalogue rule elsewhere in the list can count what a left pick holds, as Devoted of Ynnead's error until Yvraine or
  // the Yncarne holds the Warlord, or an error a catalogue pick raises once she does. Such an error, or an unmet minimum,
  // is the list's as read with its left picks counted but unchecked, so none is about a left pick itself; caps stay the
  // read without them, since VS Data's checks stand for any cap that would count them.
  const catalogueErrors =
    leftTrees.size === 0
      ? whole.errors
      : [
          ...whole.errors.filter((error) => error.limit !== undefined),
          ...evaluateForces(forces, loaded.index, options, vsPicks).errors.filter((error) => error.limit === undefined),
        ]
  // VS Data says which Detachments a unit needs wherever it places the list, so the catalogue's locks stand only beside none.
  const detachmentLocks = vsData === null ? detachmentLockErrors(loaded, data, picked, roster) : []
  // A saved choice, datasheet, size or count the data no longer offers: the list is priced as it can now be built instead.
  const savedChanges: SavedChange[] = [
    ...savedSelectionErrors(data, picked, loaded, rules?.importNames?.datasheetNames),
    ...changedCountErrors(data, picked, loaded, roster, unitCache ?? sharedBuiltUnitsFor(loaded)),
  ]
  // The list's attachment check, which the simulator reads too (`rosterAttachmentErrors`), each error said once.
  const attachmentErrorsSaidOnce = uniqueBy(
    listAttachmentErrorsOf(loaded, data, picked, reads, rules?.importNames?.datasheetNames).map(
      ({ position: _position, kind: _kind, ...error }) => error,
    ),
    errorKey,
  )
  const reported = [
    ...savedChanges,
    ...picked.flatMap((unit) => (unpriced.has(unit.key) ? [{ entryId: unit.entryId, entryName: unit.name, message: UNPRICED_PICK }] : [])),
    ...catalogueErrors.filter(
      (error) =>
        !isDetachmentWrapperLimit(error, stored.length) &&
        !selfContradictory.has(error) &&
        !rosterLimitReplaced(error) &&
        !warlordMet(error),
    ),
    ...attachmentErrorsSaidOnce,
    // King of the Colosseum's own Detachment count, which the player can waive, stands for VS Data's.
    ...(vsData
      ? [
          ...vsData.filter((error) => !(isKotcLimit(data.limit) && error.message === 'needs one to three Detachments')),
          ...vsDataUnofferedAllies(loaded, data.catalogueId, picked),
        ]
      : vsDataRefusedUnits(loaded, data, picked)),
    ...(isKotcLimit(data.limit)
      ? kotcViolations(stored.length, constructionUnits, data.limit, data.waivedRules ?? [], enhancementsHeld)
      : []),
    ...(!isKotcLimit(data.limit) && enforces(data.waivedRules, 'warlord') ? armyWarlordErrors(picked) : []),
    ...detachmentLocks,
    ...(vsData === null ? vsPickErrors(loaded.vsRoster, withBought(loaded, data), checkedUnits) : []),
    ...savedVersionErrors(loaded, data, picked, checkedUnits),
    ...pointCaps,
    ...enhancementsPerUnitErrors,
    // King of the Colosseum's own Enhancement count stands for this one.
    ...(vsData === null && !isKotcLimit(data.limit) && enhancementsAllowed !== null && enhancementsHeld > enhancementsAllowed
      ? [
          {
            entryId: 'enhancements',
            entryName: 'Enhancements',
            message: `allow at most ${enhancementsAllowed} in an army, has ${enhancementsHeld}`,
          },
        ]
      : []),
  ]
  // One fact, said once. A limit on a shared entry is broken by each selection of it,
  // and every one of them reports the same sentence about the same count.
  const errors = uniqueBy(reported, errorKey)
  const army = armyIds(
    picked.map((unit) => unit.entryId),
    loaded.index,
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
        return { key: unit.key, size: { models: unit.size.models }, enhancements, upgrades, wargear: carriedWargear(unit) }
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
          // A VS pick in a unit only VS picks make offers what the abilities it holds offer; one in a unit the catalogue
          // builds in part reads as the catalogue does (`vsOnlyAt`).
          ...(unit.vs &&
          placeOf(unit) !== undefined &&
          (attachedByHost.get(attachmentHost(data.units, unit.key)) ?? []).every((key) => pickedByKey.get(key)?.vs)
            ? { vsAtSelection: { [placeOf(unit)!]: unit.vs.unit } }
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
  // A saved selection the data no longer defines is reported once, with its reset, rather than again as a rule not checked.
  const resetNotes = new Set(
    savedChanges.flatMap((change) =>
      (change.unavailable ?? []).flatMap((problem) =>
        [problem.optionId, problem.key?.split('/').at(-1)].flatMap((id) => (id ? [unknownSelectionNote(id)] : [])),
      ),
    ),
  )
  // A book read from VS Data alone holds its Detachments in the tree under no wrapper and by their saved IDs, which no
  // catalogue entry defines (`vsOnlyBooks`); VS Data's checker reads them, so the tree's unknown-selection notes for
  // them say nothing.
  const treeless = loaded.detachments.get(data.catalogueId)?.wrapperId === ''
  const treelessNotes = new Set(treeless ? ['', ...stored.map((option) => option.id)].map(unknownSelectionNote) : [])
  const unreset = (note: string) => !resetNotes.has(note) && !treelessNotes.has(note)
  return {
    kind: 'full' as const,
    unitLimits: data.includeUnitLimits
      ? // Every way of adding a unit asks these, so a datasheet lists may not take has none; a held copy is still counted.
        unitIdsIn(loaded, data.catalogueId, { battleSize: data.limit, waivedRules: data.waivedRules, nonMatchedPlay: true })
          .filter((id) => isOfferedToLists(loaded, data.catalogueId, id))
          .map((id) => ({
            id,
            ...contextualUnitLimit(loaded, data.catalogueId, id, data.limit, data.waivedRules ?? [], selections, vsChecked),
            vs: vsFirstPickOf(loaded, data, id),
          }))
      : undefined,
    revision: loaded.index.revision,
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
      ruleAndSpecialFactsComplete &&
      [...heldRecordsByKey.values()].every((held) => held?.every(({ vsDataId }) => reserveRead(vsDataId)) ?? false),
    points,
    errors,
    unhandled: [
      ...whole.unhandled.filter(unreset),
      ...pointCapResult.unhandled.filter((note) => unreset(note) && !whole.unhandled.includes(note)),
      ...savedVersionNotes(loaded, picked),
      ...(forceSelections.size > 1 ? ['allied-force eligibility is not present in the synced catalogue data'] : []),
    ],
    selections,
    units: picked.map((unit) => {
      const catalogueId = catalogueOfUnit(unit)
      const mfmUnit = pickedMfmUnit(loaded, data, unit)
      const definition = loaded.index.definitions.get(unit.entryId) ?? { id: unit.entryId }
      const unitSelectionIndex = placeOf(unit)
      const unitKeywords = unitKeywordsOf(unit)
      const host = attachmentHost(data.units, unit.key)
      const companions = (attachedByHost.get(host) ?? []).flatMap((key) => {
        const companion = pickedByKey.get(key)
        const companionSelectionIndex = companion ? placeOf(companion) : undefined
        return companionSelectionIndex !== undefined && companion !== unit ? [companionSelectionIndex] : []
      })
      // The card reads the party the list's check does: the roster's book's index (`attachmentIndex`), its own selections.
      const built = remember(
        remember(builtAttachments, attachmentIndex, () => new WeakMap<BuiltUnit, ReturnType<typeof attachmentPartyOf>>()),
        unit.source,
        () => attachmentPartyOf(definition, attachmentIndex, ownSelectionsOf(unit)),
      )
      // Each copy with the wargear it carries, which a host its own wargear gives or takes away asks about.
      const carried = carriedNamesOf(ownSelectionsOf(unit), loaded.index)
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
              name: loaded.index.definitions.get(joinedPick.entryId)?.name ?? joinedPick.name,
              keywords: unitKeywordsOf(joinedPick),
              vsUnit: loaded.vs?.saved.unit(data.catalogueId, joinedPick.entryId),
            })
          : undefined
      const hostSelectionIndex = hostPick ? placeOf(hostPick) : undefined
      const others = (attachedByHost.get(host) ?? []).filter((key) => key !== unit.key)
      const abilityContext = {
        selections,
        unitSelectionIndex,
        companions,
        // The unit's VS picks, so one only VS picks make holds and is granted what VS Data's records say (`vsOnlyAt`).
        vsAtSelection: Object.fromEntries(
          (attachedByHost.get(host) ?? []).flatMap((key) => {
            const pick = pickedByKey.get(key)
            const at = pick?.vs ? placeOf(pick) : undefined
            return at === undefined ? [] : [[at, pick!.vs!.unit] as const]
          }),
        ),
        ...(hostSelectionIndex === undefined ? {} : { host: hostSelectionIndex }),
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
        ...(unit.vs ? { vsUnit: unit.vs.unit } : {}),
        // Read in the release that built it, as its grant keywords are (`grantKeywordsOf`).
        ...(unit.vs ? { vsDefinitions: vsDefinitionsIn(loaded, unit.vs) ?? undefined } : {}),
        // Each pick holds its Detachment's grants by these, a VS pick's without the catalogue's datasheet-name keyword.
        unitKeywords: grantKeywordsOf(unit),
        keywordIds: unitSelectionIndex === undefined ? [] : keywordsFor(catalogueId, unitSelectionIndex),
        rosterKeywordIds: keywordMatrixFor(catalogueId),
        // The list buys its Detachments, whose rules' grants reach an allied pick too, from its own book.
        listCatalogueId: data.catalogueId,
      }
      const own = vsCoreAbilitiesOf(loaded, catalogueId, unit.entryId)
      const deployment = deploymentRules(
        contextualAbilityNamesIn(loaded, catalogueId, unit.entryId, abilityContext),
        own && {
          own,
          granted: [
            ...contextualAbilitiesIn(loaded, catalogueId, unit.entryId, abilityContext, { ownRules: false }),
            ...(unit.vs ? vsEnhancementGrantsOf(loaded, unit.vs.unit) : []),
            ...(unit.vs ? vsWargearGrantsOf(loaded, unit.vs.unit) : []),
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
      const vsDefinitions = unit.vs ? vsDefinitionsIn(loaded, unit.vs) : null
      // An Enhancement VS Data's checker would refuse the unit is not offered, though one already taken stays to be undone.
      const refused =
        vsData === null
          ? new Set<string>()
          : vsDataEnhancementsRefused(loaded.vsRoster, data, { ...unit, vs: unit.vs && !unit.vs.rulesVersion ? unit.vs.unit : undefined })
      const describedChoices: ((typeof unit.choices)[number] & { kind?: 'enhancement' | 'upgrade' })[] = unit.choices.map((choice) => {
        const choiceOptions = choiceOptionsForPricing(choice).map((option) => {
          // A VS pick's options are VS Data's, priced by it, a bundle naming what it holds.
          if (vsDefinitions) {
            const inside = Object.entries(vsDefinitions.get('wargear', option.id)?.data.includes ?? {})
            const pieceCounts = inside.map(([id, n]) => ({ name: vsDefinitions.get('wargear', id)?.name ?? id, count: n * option.count }))
            return pieceCounts.length ? { ...option, pieces: pieceCounts.map((piece) => piece.name), pieceCounts } : option
          }
          const tree = unit.selection
          const pieceCounts = tree ? choiceOptionWargear(choice.key, option.id, tree, loaded.index, options) : []
          const ownPieces = tree ? ownChoiceOptionWargear(unit.choices, choice.key, option.id, tree, loaded.index, options) : []
          const shown = optionPoints(
            loaded.index,
            charged.get(unit.key)?.pick,
            data.detachmentIds,
            mfmDetachments,
            mfmUnit,
            choice.name,
            option,
            ownPieces,
            option.count,
            marginalCharge(unit, choice, option.id),
          )
          const priced = shown === null ? option : { ...option, points: shown }
          return pieceCounts.length ? { ...priced, pieces: pieceCounts.map((piece) => piece.name), pieceCounts } : priced
        })
        const kind = specialKind(choice, upgradeOptionOf(unit))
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
              const detachment = filed?.detachment ?? enhancementDetachment(option.id, option.name, byVsDataIdFor(unit))
              // An option known by its VS Data record reads its combat through that record, never another its words join; one
              // without words, as any whose words only a card printed, reads its combat and reminder from its record alone.
              const facts = filed && description === null ? vsRecordFactsOf(loaded, `ability:${filed.vsDataId}`) : undefined
              const combat =
                description === null ? facts?.combat : vsRuleCombatOf(loaded, filed ? `ability:${filed.vsDataId}` : undefined, description)
              const reminder = description === null ? facts?.reminder : reminderIn(description, loaded.index.textFacts)
              return {
                ...option,
                description,
                keywordRules: rulesReferencedIn(
                  loaded,
                  [description],
                  [description ? undefined : filed && vsRecordFactsOf(loaded, `ability:${filed.vsDataId}`)],
                ),
                ...(detachment ? { detachment } : {}),
                ...(filed ? { vsDataId: filed.vsDataId } : {}),
                // A device that holds no words judges the option in combat and suggests its reminder from these.
                ...(combat === undefined ? {} : { combat }),
                ...(reminder ? { reminder } : {}),
              }
            }),
        }
      })
      // An Enhancement the unit's catalogue tree is forced to take, as each C'tan's in Pantheon of Woe, is no choice to offer:
      // its entry in that tree gives its cost, and the frozen maps its VS Data record by that entry's id.
      const offered = new Set(
        describedChoices.flatMap((choice) =>
          choice.kind === 'enhancement' ? choice.options.filter((option) => option.count > 0).map((option) => cardName(option.name)) : [],
        ),
      )
      const unforced = selectedEnhancements.filter((name) => !offered.has(cardName(name)))
      // Pricing runs inside the loadout search and roster comparisons, so only a unit holding one walks its tree.
      const treeEntries = new Map<string, string>()
      const walk = (node: Selection) => {
        const held = loaded.index.definitions.get(node.id)
        const name = held && (targetOf(held, loaded.index.definitions).name ?? held.name)
        if (name) treeEntries.set(cardName(name), node.id)
        node.selections?.forEach(walk)
      }
      if (unforced.length && unit.selection) walk(unit.selection)
      // One the tree holds no entry for, as a VS pick's Enhancement the choices left out, is no Detachment's to give, unless
      // VS Data's Detachment gives it on its own, as a pick with no tree holds Pantheon of Woe's Singularity Matrix.
      const automatic = unforced.length && unit.vs && !unit.selection ? automaticEnhancements(unit.vs) : []
      const fixedEnhancements = unforced.flatMap((name) => {
        const entryId = treeEntries.get(cardName(name))
        const entry = entryId ? loaded.index.definitions.get(entryId) : undefined
        const given = automatic.find(({ enhancement }) => cardName(enhancement.name) === cardName(name))
        if (given) {
          const description = findEnhancementDescription(enhancementDescriptions, chosen, name)
          const { enhancement, detachment, points: price } = given
          return [
            {
              id: enhancement.id,
              name,
              // Shown at VS Data's price, as a tree's forced entry shows its cost, never added to the unit's.
              points: price,
              description,
              keywordRules: rulesReferencedIn(
                loaded,
                [description],
                [description ? undefined : vsRecordFactsOf(loaded, `ability:${enhancement.id}`)],
              ),
              detachment,
              vsDataId: enhancement.id,
            },
          ]
        }
        if (!entryId || !entry) return []
        const cost = targetOf(entry, loaded.index.definitions).costs?.find((value) => value.typeId === loaded.index.pointsTypeId)
        const filed = vsDataEnhancement(entryId)
        const description = findEnhancementDescription(enhancementDescriptions, chosen, name)
        const detachment = filed?.detachment ?? enhancementDetachment(entryId, name, byVsDataIdFor(unit))
        return [
          {
            // Keyed as a chosen one would be, by its VS Data record where it has one, so an alert set on it reaches a battle.
            id: filed?.vsDataId ?? entryId,
            name,
            points: cost?.value ?? 0,
            description,
            keywordRules: rulesReferencedIn(
              loaded,
              [description],
              [description ? undefined : filed && vsRecordFactsOf(loaded, `ability:${filed.vsDataId}`)],
            ),
            ...(detachment ? { detachment } : {}),
            ...(filed ? { vsDataId: filed.vsDataId } : {}),
          },
        ]
      })
      const models = modelKindsFor(unit)
      const replacementPairs =
        unit.vs || !unit.selection
          ? new Map<string, ReplacementSource[]>()
          : legalReplacementPairs(unit.entryId, unit.selection, describedChoices, models, loaded.index, { ...options, roster })
      const choices = describedChoices.map((choice) => ({
        ...choice,
        options: choice.options.map((option) => {
          const replacements = replacementPairs.get(replacementKey({ choiceKey: choice.key, optionId: option.id }))
          return replacements?.length ? { ...option, replacements } : option
        }),
      }))
      const strategicReserveExempt =
        reserveExemptionSelectors.some((selector) => matchesKeywordSelector(selector, unitKeywords)) ||
        (heldRecordsByKey.get(unit.key) ?? []).some(({ vsDataId }) => Boolean(specialFacts(vsDataId)?.reserveExemption))
      // A VS pick's allegiance is no wargear, but the roster names it beside its wargear as it names a catalogue mark.
      const allegiance = unit.vs?.unit.allegiance && vsDefinitions?.get('allegiance', unit.vs.unit.allegiance)?.name
      const wargear = carriedWargear(unit)
      const held = allegiance ? [...wargear, { name: allegiance, count: 1 }] : wargear
      // Read once for this unit, and only where its model lines or its export need it.
      let read: readonly CombatCarrier[] | undefined
      const carriersOf = () => (read ??= unit.vs?.carriers ?? (unit.selection ? combatCarriers(unit.selection, loaded.index, options) : []))
      // A VS pick reads no facts recorded for the words its card prints (`vsPickFacts`): no record says a unit rather than a
      // model holds a piece of wargear, so its tokenized options name none. A catalogue pick still reads them, a temporary
      // path until the stored-pick migration (M3).
      const unitFacts = unit.vs ? vsPickFacts(loaded, unit.entryId) : loaded.index.textFacts
      const { modelLines, wounds } = remember(builtModelLines, unit.source, () => {
        const carriers = carriersOf()
        const linesOn = (sheet: ReturnType<typeof datasheetIn>, fielded = carriers, named = false) =>
          modelLinesOf(fielded, held, unit.size.models, sheet, unitFacts, named)
        // A VS pick whose wargear changes a characteristic reads it off its datasheet holding that wargear, as the roster
        // sheet shows it; nothing else in the roster changes it, so it is kept with the built unit.
        const { vs, selection } = unit
        const sheet =
          vs && selection && vsCarriesCharacteristicChanges(loaded, vs.unit)
            ? datasheetIn(loaded, catalogueId, unit.entryId, {
                selections: [selection],
                unitSelectionIndex: 0,
                vsAtSelection: { 0: vs.unit },
              })
            : null
        // A VS pick's models stand on VS Data's own lines, as the simulator defends them (`onVsLines`).
        // A treeless book prints no datasheet of its own, so its pick reads the sheet VS Data's records make (`vsOnlySheet`).
        const printed = vs
          ? (sheet ?? datasheetIn(loaded, catalogueId, unit.entryId) ?? vsOnlySheet(loaded, catalogueId, unit.entryId, vs.unit))
          : null
        const onVs =
          printed &&
          onVsLines(
            loaded.vsProfiles,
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
        if (vs && sheet) {
          // A bearer of the wargear stands on the line the sheet prints for it, not on its model's own.
          const onLines = vsCarriersOnBearerLines(
            carriers,
            sheet.profiles,
            vsPrintedBearerLines(loaded, catalogueId, unit.entryId, vs.unit),
          )
          const fielded = fieldedWoundsOf(onLines, sheet)
          const lines = linesOn(sheet, onLines)
          // Wounds that differ between its models are a battle's to track only where every line names its own.
          if (fielded !== null || lines?.every((line) => line.wounds !== undefined)) return { modelLines: lines, wounds: fielded }
        }
        return { modelLines: linesOn(datasheetIn(loaded, catalogueId, unit.entryId)) }
      })
      // Read without the VS pick's allegiance, which the list writes on its own.
      const kindLines =
        mode === 'export'
          ? modelKindLinesOf(carriersOf(), wargear, unit.size.models, datasheetIn(loaded, catalogueId, unit.entryId), unitFacts)
          : undefined
      return {
        key: unit.key,
        entryId: unit.entryId,
        name: unit.name,
        ...(unit.unnamed ? { unnamed: true as const } : {}),
        // A Legends or Crucible copy, record first, so a list sealed or fielded from this price keeps what the picker
        // offered it as; a matched-play unit carries none.
        ...nonMatchedPlayOf(nonMatchedPlayKindIn(loaded, data.catalogueId, unit.entryId)),
        points: unitPoints.get(unit.key) ?? 0,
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
        ...(vsDefinitions && unit.vs
          ? { vs: vsUnitRecords(vsDefinitions, unit.vs.unit.unit, vsArmyOf(loaded, data.catalogueId)) ?? undefined }
          : {}),
        enhancements: selectedEnhancements,
        ...(fixedEnhancements.length ? { fixedEnhancements } : {}),
        upgrades,
        wargear: held,
        // A unit with no catalogue entry to shelve it by, as one only VS Data defines or any VS pick once the catalogue is
        // gone, is shelved as the picker shelves it (`vsShelfOf`), read in the release that built it.
        group:
          isVsOnlyEntry(unit.entryId) || (unit.vs && !loaded.index.definitions.has(unit.entryId))
            ? vsShelfGroup(unit.vs ? vsShelfReadAt(unit.key) : null, unitKeywords)
            : shelfIn(
                loaded.index,
                unit.entryId,
                unitSelectionIndex === undefined ? [] : (rosterKeywordsFor(catalogueId)[unitSelectionIndex]?.primaries ?? []),
              ),
        ...attachment,
        ...(joinRole ? { joinRole } : {}),
        keywords: unitKeywords,
      }
    }),
  }
}

type PricedPick = ReturnType<typeof rosterForces>['picked'][number]

/**
 * What a list's attachments read of each pick, which pricing and the simulator's check share: its keyword names in the
 * list as mustered (`selections`), a VS pick's VS Data's with the keyword naming its datasheet from the printed one, and
 * what it holds of its own, a VS pick's from VS Data. Each is read when first asked, so a check reads only what it needs.
 */
function fieldedReadsOf(loaded: LoadedCatalogue, data: PriceInput, picked: readonly PricedPick[], selections: readonly Selection[]) {
  const selectionIndex = new Map(selections.map((selection, at) => [selection, at]))
  const keywordsByCatalogue = new Map<string, ReturnType<typeof keywordsBySelection>>()
  const rosterKeywordsFor = (catalogueId: string) =>
    remember(keywordsByCatalogue, catalogueId, () => keywordsBySelection(selections, loaded.index, { primaryCatalogueId: catalogueId }))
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
  // A catalogue pick's keyword names as its list fields them: without those it holds only under conditions the list
  // doesn't meet, and with those the list's Detachments give it by their rules' VS Data records, as a VS pick's are.
  const fieldedNamesOf = (unit: PricedPick, names: string[]) => givenIn(withoutUnmet(names, unmetOf(unit)))
  const keywordsOf = (unit: PricedPick) => {
    const catalogueId = unitCatalogueId(data, unit)
    if (!unit.vs) {
      const at = unit.selection ? selectionIndex.get(unit.selection) : undefined
      const names = keywordNames(at === undefined ? [] : (rosterKeywordsFor(catalogueId)[at]?.keywords ?? []), loaded.index)
      // A keyword the pick's VS Data unit grants only under a condition this list doesn't meet isn't the pick's here,
      // though the catalogue holds it whatever the list, as Tempestus Scions' BATTLELINE outside Bridgehead Strike.
      return fieldedNamesOf(unit, names)
    }
    const printed = datasheetsOf(loaded.index, catalogueId).has(unit.entryId) ? keywordsIn(loaded, catalogueId, unit.entryId) : []
    return vsKeywordsWithName(unit, vsKeywordsAt(unit.key), printed)
  }
  // What a Detachment's grants read: a VS pick's VS Data keywords alone, as fielded in the release that built it, a saved
  // version's included, since the catalogue keyword naming its datasheet (`vsKeywordsWithName`) is for attachment
  // conditions only; another's as `keywordsOf` reads them.
  let vsFielded: ReturnType<typeof vsPickFieldedKeywordsFor> | undefined
  const vsFieldedAt = (key: number) => (vsFielded ??= vsPickFieldedKeywordsFor(loaded, data, vsUnitsOf(data, picked)))(key)
  const grantKeywordsOf = (unit: PricedPick) => (unit.vs ? (vsFieldedAt(unit.key) ?? keywordsOf(unit)) : keywordsOf(unit))
  const ownSelectionsOf = (unit: PricedPick) => (unit.vs && vsOwnSelections(loaded, unit.entryId, unit.vs)) || unit.selection
  return { selectionIndex, rosterKeywordsFor, vsKeywordsAt, keywordsOf, grantKeywordsOf, ownSelectionsOf, fieldedNamesOf }
}

/**
 * A list's attachment errors, each at the position of the unit it is about, with its kind (`listAttachmentErrors`): each
 * attachment checked against the VS Data record the roster's book names (`attachmentIndexFor`), with each unit's name,
 * VS Data unit, own selections and fielded keywords in this list.
 */
function listAttachmentErrorsOf(
  loaded: LoadedCatalogue,
  data: PriceInput,
  picked: readonly PricedPick[],
  reads: Pick<ReturnType<typeof fieldedReadsOf>, 'keywordsOf' | 'ownSelectionsOf'>,
  names?: ImportNames['datasheetNames'],
) {
  const pickedByKey = new Map(picked.map((unit) => [unit.key, unit]))
  const readOf = <T>(read: (unit: PricedPick) => T) =>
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
 * from the same shared builds, and its fielded reads (`fieldedReadsOf`). The simulator asks this for every loadout it
 * tries, where pricing the whole list each time cost a loadout search a third more.
 */
export function rosterAttachmentErrors(data: PriceInput, loaded: LoadedCatalogue) {
  const { selections: detachmentSelection } = rosterDetachments(loaded, data.catalogueId, data.detachmentIds)
  const { picked, forceSelections } = rosterForces(loaded, data, detachmentSelection, sharedBuiltUnitsFor(loaded))
  return listAttachmentErrorsOf(loaded, data, picked, fieldedReadsOf(loaded, data, picked, [...forceSelections.values()].flat()))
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

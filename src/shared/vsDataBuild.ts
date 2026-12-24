import type { OwnSelections } from '../core/attach'
import type { BattleSize } from '../core/battleFormat'
import { type BuiltUnit, buildVsUnit, type RosterPick, type Selection } from '../core/roster'
import { type ChoiceOptions, type UnitChoice, vsFirstPick, vsUnitChoices, vsUnitToggles } from '../core/unitChoices'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { type VsBuiltUnit } from '../core/vsDataBuild'
import { vsResized } from '../core/vsDataUnit'
import {
  carried,
  countedKeywordsOf,
  keywordsOf,
  priceVsRoster,
  sheetKeywordChangesOf,
  type VsRoster,
  vsHeldAbilities,
  withKeywordChanges,
} from '../core/vsDataRoster'
import { vsPickReadIn } from '../core/vsPickUpgrade'
import type { LoadedCatalogue } from './catalogueIndex'
import type { VsLoaded } from './vsLoaded'
import { type BoughtEnhancements, boughtEnhancements } from './boughtEnhancements'
import { boughtDetachmentIds } from './rosterDetachments'
import { vsRecordFactsOf, vsRosterDefinitions } from './vsDataLegality'
import { vsOptionStatements } from './vsDataOptionLimits'
import { inBook, pickBookOf } from './vsDataPoints'
import { removedAbilityIds } from './removedAbilities'
import { keywordName } from '../core/text'

/** The current rules version's VS Data roster definitions, options and wargear included; null where VS Data checks none. */
export const vsDefinitionsOf = (loaded: VsLoaded): VsDataDefinitions | null =>
  loaded.vsRoster ? vsRosterDefinitions(loaded.vsRoster) : null

/** The battle sizes the loaded rules version records, which a list's format rules read. */
export const battleSizesOf = (loaded: VsLoaded): BattleSize[] =>
  vsDefinitionsOf(loaded)
    ?.all('battle-size')
    .map((size) => size.data) ?? []

/** The VS Data unit a datasheet entry is in a list of `catalogueId`, where VS Data defines it in the current rules version and checks it. */
export function vsUnitIdOf(loaded: VsLoaded, catalogueId: string, entryId: string): string | undefined {
  const id = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  const definitions = vsDefinitionsOf(loaded)
  return id && definitions?.get('unit', id) && !definitions.unavailable.has(id) && definitions.modelsOf(id).length ? id : undefined
}

/**
 * What a VS pick holds of its own, read from VS Data: its size, the attachment claims of the rules it holds
 * (`vsHeldAbilities`), as an upgrade that replaces or limits who it may join, and the wargear it carries. The release
 * that built the pick answers for it.
 */
export function vsOwnSelections(loaded: LoadedCatalogue, entryId: string, vs: VsBuiltUnit): OwnSelections | undefined {
  const version = (vs.rulesVersion && savedVersionOf(loaded, vs.rulesVersion)) || loaded
  const definitions = vsDefinitionsOf(version)
  if (!definitions) return undefined
  const claims = [...vsHeldAbilities(definitions, vs.unit)].flatMap((ability) => {
    const claim = vsRecordFactsOf(version, `ability:${ability}`)?.attachment
    // The selected Enhancement's rule is the one whose added hosts the unit joins (`attachmentOf`).
    return claim
      ? [{ ...(claim.kind ? { kind: claim.kind } : {}), claim, ...(ability === vs.unit.enhancement ? { enhancement: true as const } : {}) }]
      : []
  })
  // The wargear it carries once its options apply, by the names its catalogue selections give it.
  const carrying = [...carried(definitions, vs.unit).entries()].flatMap(([id, count]) =>
    count > 0 ? [definitions.get('wargear', id)?.name ?? id] : [],
  )
  return { models: () => vs.size.models, claims: () => claims, carries: () => carrying }
}

/** The VS Data IDs a list of `catalogueId` with `detachmentIds` reads as, the IDs VS Data does not know left out. */
export function vsListOf(loaded: LoadedCatalogue, catalogueId: string, detachmentIds: readonly string[]) {
  const data = loaded.vsRoster
  const vsIds = (ids: readonly string[]) => ids.flatMap((id) => data?.detachments[id] ?? [])
  // A stale list may store a Detachment its book doesn't offer, which VS Data's checker reports but whose rules give its
  // units no keywords (`grantingDetachments`).
  const bought = boughtDetachmentIds(loaded, catalogueId, detachmentIds)
  return {
    faction: data?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)],
    detachments: vsIds(detachmentIds),
    ...(bought === detachmentIds ? {} : { grantingDetachments: vsIds(bought) }),
  }
}

/**
 * The list a pick is built in: its book and Detachments, which its Army Faction, Enhancements and Warlord are read by,
 * and the book the pick's own entry ID is mapped in (`unitCatalogueId`), an allied pick's own, else the list's.
 */
type PickList = { catalogueId: string; detachmentIds: readonly string[]; unitCatalogueId?: string }

/**
 * Where a built pick stands in its roster's selections: by its own ID, which no catalogue entry answers, so its readers
 * take its VS pick for everything, as the simulator does (`vsOnlySheet`). The sheet (`rosterDatasheetSelections`) and
 * pricing both place a pick by it, so they read its abilities alike.
 */
export const rosterSelectionOf = (entryId: string): Selection => ({ id: entryId })

/**
 * One pick built the way its roster builds it: a VS pick by VS Data's definitions (`buildVsUnit`); none for any other
 * pick, or one VS Data does not define here.
 */
export function buildPick(loaded: LoadedCatalogue, held: RosterPick, list: PickList, context: ChoiceOptions): BuiltUnit | null {
  // Only the Enhancements and Upgrades the list buys are built or offered (`boughtEnhancements`), in the release that
  // builds the pick.
  const bought = boughtEnhancements(loaded, list)
  const own = builtVsPick(loaded, held, list, context, bought)
  if (own !== undefined) return own
  // One this version no longer holds is read in the rules version it was saved in, where that version still holds it.
  const saved = held.vs && held.rulesVersion ? savedVersionOf(loaded, held.rulesVersion) : null
  const kept = saved ? builtVsPick(saved, held, list, context, bought) : undefined
  if (kept) return { ...kept, vs: { ...kept.vs, rulesVersion: held.rulesVersion! } }
  return held.vs && !held.rulesVersion ? firstVsPickBuilt(loaded, held, list, context, bought) : null
}

/**
 * A VS pick this release no longer holds, as one holding retired wargear: built as its datasheet's first VS pick, so it
 * still counts and pricing asks the player to reselect its options (`selectionProblems`). Its Warlord, Enhancement and allegiance stay where this release still holds them.
 */
function firstVsPickBuilt(
  loaded: LoadedCatalogue,
  held: RosterPick,
  list: PickList,
  context: ChoiceOptions,
  bought: BoughtEnhancements | null,
): BuiltUnit | null {
  const unit = vsUnitIdOf(loaded, list.unitCatalogueId ?? pickBookOf(list.catalogueId, held.catalogueId), held.entryId)
  const definitions = unit ? vsDefinitionsOf(loaded) : null
  if (!unit || !definitions) return null
  const { faction, detachments } = vsListOf(loaded, list.catalogueId, list.detachmentIds)
  const pick = held.vs!
  // Its allegiance stands where the unit still offers it, with the wargear that allegiance requires (`vsFirstPick`).
  const first = vsFirstPick(definitions, unit, { roster: { faction: faction ?? '', detachments } }, pick.allegiance)
  // At the size it was saved at, so the list still counts it at its saved points: its models where it holds any, else the
  // count a translated pick kept from before VS Data, as an unbuilt pick is priced (`unbuiltPointsOf`).
  const saved = Object.values(pick.models).reduce((total, count) => total + count, 0) || held.models
  const sized = saved ? vsResized(definitions, { unit, models: first.models, options: first.options }, saved, faction) : first
  const { unit: _unit, size: _size, models = {}, options = {}, ...rest } = { ...first, ...sized }
  // Only its wargear is reselected: its Warlord and Enhancement stand where this release still holds them, as `vsPickIn`
  // reads them, so the list keeps its Warlord and what it paid for.
  const kept = {
    ...(pick.warlord && definitions.get('model', pick.warlord)?.data.unit === unit ? { warlord: pick.warlord } : {}),
    ...(pick.enhancement && definitions.get('enhancement', pick.enhancement) ? { enhancement: pick.enhancement } : {}),
  }
  return builtVsPick(loaded, { ...held, vs: { models, options, ...rest, ...kept } }, list, context, bought) ?? null
}

/** A VS Data pick without its Enhancement or Upgrade. */
function withoutEnhancement<T extends { enhancement?: string }>(vs: T): T {
  const { enhancement: _dropped, ...rest } = vs
  return rest as T
}

const savedVersions = new WeakMap<LoadedCatalogue, Map<string, LoadedCatalogue>>()

/**
 * The catalogue as it reads VS Data in another rules version: its own catalogue tree, with that version's roster
 * definitions and points (`vsRosterIn`); none where the host gives no such lookup or holds no release for it.
 */
export function savedVersionOf(loaded: LoadedCatalogue, rulesVersion: string): LoadedCatalogue | null {
  const versions = savedVersions.get(loaded) ?? new Map<string, LoadedCatalogue>()
  savedVersions.set(loaded, versions)
  // A version the host has not loaded yet, as a device reading its part, is asked again next time.
  if (!versions.has(rulesVersion)) {
    const vsRoster = loaded.vsRosterIn?.(rulesVersion)
    if (vsRoster) versions.set(rulesVersion, { ...loaded, vsRoster })
  }
  return versions.get(rulesVersion) ?? null
}

/** The datasheet and `vs` a VS pick is read as in `loaded`'s VS Data (`vsPickReadIn`); undefined where it does not hold the pick. */
function vsPickHeld(loaded: LoadedCatalogue, pick: RosterPick, list: PickList) {
  if (!pick.vs) return undefined
  const saved = vsUnitIdOf(loaded, list.unitCatalogueId ?? pickBookOf(list.catalogueId, pick.catalogueId), pick.entryId)
  const definitions = saved ? vsDefinitionsOf(loaded) : null
  // A datasheet split since it was saved is built as the one its wargear is on now.
  return saved && definitions ? vsPickReadIn(definitions, saved, pick.vs) : undefined
}

/** The earlier rules versions `buildPick` reads these picks in: those of the picks `loaded`'s own VS Data does not hold. */
export const savedVersionsRead = (loaded: LoadedCatalogue, list: PickList, picks: readonly RosterPick[]) =>
  new Set(picks.flatMap((pick) => (pick.vs && pick.rulesVersion && !vsPickHeld(loaded, pick, list) ? [pick.rulesVersion] : [])))

/**
 * A VS pick built by `loaded`'s VS Data (`buildVsUnit`); undefined where this VS Data does not hold the pick, as a pick
 * moved from another rules version or datasheet.
 */
function builtVsPick(
  loaded: LoadedCatalogue,
  pick: RosterPick,
  list: PickList,
  context: ChoiceOptions,
  bought: BoughtEnhancements | null = null,
): BuiltUnit | undefined {
  const read = vsPickHeld(loaded, pick, list)
  const definitions = read ? vsDefinitionsOf(loaded) : null
  const unit = read?.unit
  const found = read?.vs
  // The release that builds the pick reads its Enhancement, and the list's bought Detachments through its own map.
  const release = loaded.vsRoster
  const offered = bought && release ? (enhancement: string) => bought.vs(release, enhancement) : undefined
  const vs = found?.enhancement && offered && !offered(found.enhancement) ? withoutEnhancement(found) : found
  if (vs && definitions && unit) {
    const { faction, detachments, ...granting } = vsListOf(loaded, list.catalogueId, list.detachmentIds)
    // VS Data prices, checks and arms its choices, so a translated pick's own catalogue choices arm none of it.
    const plain = buildVsUnit({ ...pick, vs }, { definitions, unit, ...(faction ? { army: faction } : {}) })
    const without = removedAbilityIds(loaded.vsRoster!, definitions, plain.vs.unit, pick.custom)
    const built = without.length ? { ...plain, vs: { ...plain.vs, unit: { ...plain.vs.unit, without } } } : plain
    // The player edits what VS Data offers the pick, so its choices and Warlord are VS Data's.
    const roster = { roster: { faction: faction ?? '', detachments, ...granting }, warlordElsewhere: context.warlordElsewhere, offered }
    // A Warlord a datasheet must be, as Angron must, is VS Data's too (`warlord: 'required'`), so its toggle says so.
    return {
      ...built,
      choices: withPrerequisites(definitions, unit, vsUnitChoices(definitions, built.vs.unit, roster)),
      toggles: vsUnitToggles(definitions, built.vs.unit, roster),
    }
  }
  return undefined
}

/**
 * Each option's choice with what the unit must take before it is offered, as the reference page words it
 * (`vsOptionStatements`), so the builder says why it appeared and what putting the other choice down would take away.
 */
function withPrerequisites(definitions: VsDataDefinitions, unit: string, choices: UnitChoice[]): UnitChoice[] {
  const { options } = vsOptionStatements(definitions, unit)
  return choices.map((choice) => {
    const prerequisites = options.get(choice.key)?.prerequisites
    return prerequisites ? { ...choice, prerequisites } : choice
  })
}

/** The list as VS Data's roster reads it, its VS picks fielded by their own selections and every other unit by its ID. */
function vsRosterOf(
  loaded: LoadedCatalogue,
  definitions: VsDataDefinitions,
  list: { catalogueId: string; detachmentIds: readonly string[]; limit?: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
) {
  const { faction, ...listed } = vsListOf(loaded, list.catalogueId, list.detachmentIds)
  const battleSize = definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id
  // Where each unit sits in the VS roster; a unit VS Data does not know has no place, though it still counts in the list.
  const at = new Map<number, number>()
  const read: VsRoster['units'] = []
  units.forEach((unit, position) => {
    const id = unit.vs?.unit.unit ?? inBook(loaded.vsRoster?.units, list.catalogueId, unit.entryId)
    if (!id) return
    at.set(position, read.length)
    read.push(unit.vs?.unit ?? { unit: id })
  })
  const roster: VsRoster = { faction: faction ?? '', ...listed, ...(battleSize ? { battleSize } : {}), units: read }
  return { roster, at }
}

/**
 * What each VS pick costs under VS Data's points, by its position in `units`, copies of a datasheet counted across the
 * whole list as the field manual counts them. A pick VS Data leaves any part of unpriced has no price here.
 */
export function vsPickPrices(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
): Map<number, number> {
  // VS Data prices a pick under the Detachments the list buys (`boughtDetachmentIds`), never one it only holds.
  const list = { ...stored, detachmentIds: boughtDetachmentIds(loaded, stored.catalogueId, stored.detachmentIds) }
  // A pick read in its saved rules version is priced there, among that version's picks; here it counts as its datasheet.
  const prices = pricesIn(
    loaded,
    list,
    units.map((unit) => (unit.vs?.rulesVersion ? { entryId: unit.entryId } : unit)),
  )
  for (const rulesVersion of new Set(units.flatMap((unit) => unit.vs?.rulesVersion ?? []))) {
    const saved = savedVersionOf(loaded, rulesVersion)
    const own = units.map((unit) => (unit.vs?.rulesVersion === rulesVersion ? unit : { entryId: '' }))
    if (saved) for (const [position, points] of pricesIn(saved, list, own)) prices.set(position, points)
  }
  return prices
}

function pricesIn(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
): Map<number, number> {
  const definitions = units.some((unit) => unit.vs) ? vsDefinitionsOf(loaded) : null
  if (!definitions) return new Map()
  const { roster, at } = vsRosterOf(loaded, definitions, list, units)
  const price = priceVsRoster(definitions, roster)
  return new Map(
    units.flatMap((unit, position) => {
      const place = at.get(position)
      const priced = place === undefined ? undefined : price.units[place]
      return unit.vs && priced && !priced.unpriced.length ? [[position, priced.points] as const] : []
    }),
  )
}

/**
 * A VS pick's keywords in its list: its datasheet's, each conditional one the list or its allegiance gives it, and those of
 * each model it fields, since a unit has all its models' keywords, as a squad led by a Character is one.
 */
export function vsPickKeywords(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
  position: number,
): string[] | null {
  return vsPickKeywordsFor(loaded, list, units)(position)
}

/**
 * How a VS pick's sheet changes to list the keywords it holds in its list (`sheetKeywordChangesOf`): those to add, which
 * a sheet drawn from its catalogue tree may lack too, and those to take off. It is read in the release that built the
 * pick, as its sheet is, so a pick kept in the rules version it was saved in never takes another release's changes.
 */
export function vsPickSheetKeywords(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
  position: number,
): { given: string[]; removed: string[] } | null {
  // A roster-level condition, as which model is the Warlord, reads every pick in the list; keywords never hang on points.
  const read = vsPickReleaseReadFor(loaded, { ...list, limit: 0 }, units, { whole: true })(position)
  if (!read) return null
  const { given, removed } = sheetKeywordChangesOf(read.definitions, read.roster, read.picked)
  return { given: given.map(keywordName), removed: removed.map(keywordName) }
}

/**
 * Reuses the VS Data roster when reading keywords for more than one pick. Only the Detachments the list buys give a pick
 * keywords (`boughtDetachmentIds`), as a catalogue pick's are read: a stale list may store one its book doesn't offer,
 * which its legality still reports.
 */
export function vsPickKeywordsFor(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
): (position: number) => string[] | null {
  return vsPickReadFor(loaded, stored, units, countedKeywordsOf)
}

/** One keyword `read` of each VS pick in a list under the Detachments it buys, reusing one VS Data roster. */
function vsPickReadFor(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit?: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
  read: (definitions: VsDataDefinitions, roster: VsRoster, picked: VsRoster['units'][number]) => string[],
): (position: number) => string[] | null {
  const list = { ...stored, detachmentIds: boughtDetachmentIds(loaded, stored.catalogueId, stored.detachmentIds) }
  let definitions: VsDataDefinitions | null | undefined
  let roster: VsRoster | undefined
  return (position) => {
    const built = units[position]?.vs
    if (!built) return null
    definitions ??= vsDefinitionsOf(loaded)
    if (!definitions?.get('unit', built.unit.unit)) return null
    roster ??= vsRosterOf(loaded, definitions, list, units).roster
    return read(definitions, roster, built.unit).map(keywordName)
  }
}

/**
 * What each VS pick in a list is shelved by: the release that built it, its unit there, and its own keywords in the
 * list, read in that release, as a pick kept in the rules version it was saved in is built and priced there. Its keywords
 * are those the Detachments the list buys give it, as `vsPickKeywordsFor` reads them.
 */
export function vsPickShelfReadFor(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
): (position: number) => { definitions: VsDataDefinitions; unit: string; keywords: string[] } | null {
  const readAt = vsPickReleaseReadFor(loaded, stored, units)
  return (position) => {
    const read = readAt(position)
    return (
      read && { definitions: read.definitions, unit: read.picked.unit, keywords: keywordsOf(read.definitions, read.roster, read.picked) }
    )
  }
}

/**
 * Each VS pick's keywords as it is fielded in the list, its models' among them (`countedKeywordsOf`), read in the release
 * that built it, as `vsPickShelfReadFor` reads it: a pick kept in the rules version it was saved in reads its unit there.
 */
export function vsPickFieldedKeywordsFor(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
): (position: number) => string[] | null {
  // A roster-level condition, as which model is the Warlord, reads every pick in the list, whichever release built it.
  const readAt = vsPickReleaseReadFor(loaded, stored, units, { whole: true })
  return (position) => {
    const read = readAt(position)
    return read && countedKeywordsOf(read.definitions, read.roster, read.picked).map(keywordName)
  }
}

/**
 * Each VS pick with the definitions and roster of the release that built it, one roster per release: of that release's
 * picks alone, as `vsPickPrices` prices them, or of every pick in the list where `whole`.
 */
function vsPickReleaseReadFor(
  loaded: LoadedCatalogue,
  stored: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly { entryId: string; vs?: BuiltUnit['vs'] }[],
  { whole = false }: { whole?: boolean } = {},
): (position: number) => { definitions: VsDataDefinitions; roster: VsRoster; picked: VsRoster['units'][number] } | null {
  const list = { ...stored, detachmentIds: boughtDetachmentIds(loaded, stored.catalogueId, stored.detachmentIds) }
  const rosters = new Map<string, { definitions: VsDataDefinitions; roster: VsRoster } | null>()
  return (position) => {
    const built = units[position]?.vs
    if (!built) return null
    const version = built.rulesVersion ?? ''
    if (!rosters.has(version)) {
      const release = (built.rulesVersion && savedVersionOf(loaded, built.rulesVersion)) || loaded
      const definitions = vsDefinitionsOf(release)
      const own = whole ? units : units.map((unit) => ((unit.vs?.rulesVersion ?? '') === version ? unit : { entryId: '' }))
      rosters.set(version, definitions ? { definitions, roster: vsRosterOf(release, definitions, list, own).roster } : null)
    }
    const read = rosters.get(version)
    if (!read?.definitions.get('unit', built.unit.unit)) return null
    return { ...read, picked: built.unit }
  }
}

/** The keywords only some of a VS pick's fielded models have beyond the unit's, with the models that have each set. */
export function vsPickModelKeywords(
  loaded: LoadedCatalogue,
  built: NonNullable<BuiltUnit['vs']>,
): { models: string[]; keywords: string[] }[] {
  const definitions = vsDefinitionsOf(loaded)
  const groups = new Map<string, { models: string[]; keywords: string[] }>()
  for (const model of definitions?.modelsOf(built.unit.unit) ?? []) {
    const own = model.data.keywords ?? []
    // A keyword a rule gives the whole unit is the unit's, not one only some of its models have.
    const changed = definitions && own.length ? withKeywordChanges(definitions, built.unit, own) : []
    const held = changed.filter((keyword) => own.includes(keyword))
    if (!built.unit.models?.[model.id] || !held.length) continue
    const keywords = held.map(keywordName)
    const key = keywords.join('\0')
    groups.set(key, { keywords, models: [...(groups.get(key)?.models ?? []), model.name] })
  }
  return [...groups.values()]
}

import { armyIds, attachmentRoleInArmy } from '../core/attach'
import { attachedUnit, attachmentHost } from '../core/attachedUnits'
import { keywordIds, keywordNames, type Selection } from '../core/evaluate'
import type { RosterPick } from '../core/roster'
import { keywordName } from '../core/text'
import { hasWarlordToggle } from '../core/unitChoices'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { countedKeywordsOf, type VsRoster } from '../core/vsDataRoster'
import { keywordsIn } from './catalogue'
import { datasheetsOf, type LoadedCatalogue } from './catalogueIndex'
import { detachmentKeywordsIn, unmetKeywordsAt, vsKeywordsWithName, withoutUnmet } from './fieldedKeywords'
import { rosterDetachments } from './rosterDetachments'
import {
  buildLoadoutPick,
  buildPick,
  savedVersionOf,
  vsDefinitionsOf,
  vsListOf,
  vsOwnSelections,
  vsPickFieldedKeywordsFor,
} from './vsDataBuild'
import { attachmentIndexFor } from './vsBookAttachments'
import { isVsOnlyEntry } from './vsDataPoints'
import { vsOnlyUnitOf } from './vsDataOffers'

/**
 * One pick built the way the roster around it builds it. A VS pick's tree here is its datasheet's default at its size
 * (`buildVsUnit`), so what reads the tree, as the BattleScribe export does, reads none of its choices; its `vs` holds them.
 */
export function buildRosterPick(
  loaded: LoadedCatalogue,
  catalogueId: string,
  detachments: readonly Selection[],
  pick: RosterPick,
  detachmentIds: readonly string[] = [],
  /** The book the pick's entry ID is mapped in, an allied pick's own, where it isn't the list's (`catalogueId`). */
  unitCatalogueId?: string,
) {
  const list = { catalogueId, detachmentIds, ...(unitCatalogueId ? { unitCatalogueId } : {}) }
  return buildPick(loaded, pick, list, { primaryCatalogueId: catalogueId, roster: detachments })
}

/** One pick built as `buildRosterPick` builds it, a VS pick's tree armed with its VS Data choices (`buildLoadoutPick`). */
export function buildRosterLoadoutPick(
  loaded: LoadedCatalogue,
  catalogueId: string,
  detachments: readonly Selection[],
  pick: RosterPick,
  detachmentIds: readonly string[] = [],
  unitCatalogueId?: string,
) {
  const list = { catalogueId, detachmentIds, ...(unitCatalogueId ? { unitCatalogueId } : {}) }
  return buildLoadoutPick(loaded, pick, list, { primaryCatalogueId: catalogueId, roster: detachments })
}

/**
 * A projection whose trees are its loadout trees (`loadoutSelections`), for #3397's reads that still take a VS pick's
 * catalogue tree's wargear (`buildLoadoutPick`) until they read VS Data alone (#184, F2 #141). Every other reader takes
 * `selections`, where a VS pick's tree is its datasheet's default.
 */
export const withVsLoadoutTrees = <Projection extends { selections: readonly Selection[]; loadoutSelections?: () => Selection[] }>(
  projection: Projection,
): Projection => (projection.loadoutSelections ? { ...projection, selections: projection.loadoutSelections() } : projection)

export function rosterDatasheetSelections(
  loaded: LoadedCatalogue,
  data: {
    catalogueId: string
    /** The list's own book, where its picks are read with another (`catalogueId`), as an allied pick's sheet is. */
    listCatalogueId?: string
    detachmentIds: string[]
    picks: RosterPick[]
  },
  /**
   * Whether each pick is built in the list's book with its entry ID mapped in its own, an ally's frozen entry as its
   * unit, as the loadout of a pick with no catalogue tree reads the units it stands with (`rosterLoadoutDatasheets`).
   * Every other reader builds each pick in the book read with (`catalogueId`), as pricing builds each in the list's.
   */
  { picksInOwnBook = false }: { picksInOwnBook?: boolean } = {},
) {
  // The list buys its Detachments from its own book, whichever book a pick's sheet is read with.
  const listCatalogueId = data.listCatalogueId ?? data.catalogueId
  const detachments = rosterDetachments(loaded, listCatalogueId, data.detachmentIds).selections
  const build = (pick: RosterPick, loadout: boolean) => {
    const builder = loadout ? buildRosterLoadoutPick : buildRosterPick
    return picksInOwnBook
      ? builder(loaded, listCatalogueId, detachments, pick, data.detachmentIds, pick.catalogueId)
      : builder(loaded, data.catalogueId, detachments, pick, data.detachmentIds)
  }
  const builtUnits = data.picks.flatMap((pick, index) => {
    const unit = build(pick, false)
    if (!unit) return []
    // A VS pick is sized by its `vs`, so only a catalogue build can be asked for a size it does not field.
    const refused = !unit.vs && pick.models !== undefined && pick.models !== unit.size.models ? pick.models : undefined
    // A unit only VS Data defines has no catalogue tree; it stands in the roster by its own ID, which no catalogue entry
    // answers, so its readers take its VS pick for everything, as the simulator does (`vsOnlySheet`).
    const selection = unit.selection ?? (unit.vs && isVsOnlyEntry(pick.entryId) ? { id: pick.entryId } : undefined)
    return [{ index, selection, models: unit.size.models, refused, vs: unit.vs, warlord: hasWarlordToggle(unit.toggles) }]
  })
  const trees = builtUnits.flatMap((unit) => unit.selection ?? [])
  // A VS pick's loadout tree stands where its default tree does, built only once a reader asks (`withVsLoadoutTrees`).
  let loadoutTrees: Selection[] | undefined
  const loadoutSelections = () =>
    (loadoutTrees ??= [
      ...detachments,
      ...builtUnits.flatMap((unit) => {
        if (!unit.selection) return []
        if (!unit.vs) return [unit.selection]
        return [build(data.picks[unit.index]!, true)?.selection ?? unit.selection]
      }),
    ])
  let nextPlace = detachments.length
  const vsUnits: Record<number, VsBuiltUnit> = {}
  for (const unit of builtUnits) if (unit.vs) vsUnits[unit.index] = unit.vs
  return {
    selections: [...detachments, ...trees],
    /** The Detachments' selections, which open `selections`. */
    detachments,
    loadoutSelections,
    /** Each VS pick by its index in the list, as VS Data fields it: its roster unit, size, models, carriers and wargear. */
    vsUnits,
    /**
     * Every pick that builds, by its place in the list. A pick with no catalogue tree, as a unit only VS Data defines, has
     * no `selectionIndex`; a reader that still reads trees takes only `placedUnits`.
     */
    unitSelections: builtUnits.map((unit) => ({
      pickIndex: unit.index,
      ...(unit.selection ? { selectionIndex: nextPlace++ } : {}),
      models: unit.models,
      ...(unit.refused === undefined ? {} : { refusedModels: unit.refused }),
      // Whether it holds the Warlord, which a keyword its VS Data unit grants may ask (`conditionalKeywordsUnmetIn`).
      ...(unit.warlord ? { warlord: true as const } : {}),
      // A VS pick's models carry what VS Data fields, which its catalogue tree, built at its default loadout, does not.
      ...(unit.vs ? { carriers: unit.vs.carriers, vs: unit.vs } : {}),
    })),
  }
}

/**
 * Whether the list's pick at `pickIndex` joins its bodyguard unit as a Leader, by the place the list's check gives it in
 * that unit in this army (`attachmentRoleInArmy`): reading its own selections and the keywords it and the unit it joins
 * are fielded with, a VS pick's from VS Data, its models' among them, as pricing's check reads them. Each member of an
 * attached unit reads its own, as the simulator fields them.
 */
export function leadsInList(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetSelections>[1],
  roster: Pick<ReturnType<typeof rosterDatasheetSelections>, 'selections' | 'unitSelections' | 'vsUnits'> & { vsRoster?: VsRoster },
  pickIndex: number,
): boolean {
  const pick = data.picks[pickIndex]
  // The unit it is attached to, as the list's check reads its role there, not the bodyguard at the end of a chain.
  const hostIndex = pick?.attachedTo
  const hostPick = hostIndex === undefined ? undefined : data.picks[hostIndex]
  if (!pick || hostIndex === undefined || !hostPick || !attachedUnit(data.picks, pickIndex).length || hostIndex === pickIndex) return false
  const definitions = roster.vsRoster ? vsDefinitionsOf(loaded) : null
  // A catalogue pick's as pricing fields them: without those its list doesn't meet the conditions of, and with those the
  // list's Detachments give it. The conditions are the list's, by its own book.
  const list = { ...data, catalogueId: data.listCatalogueId ?? data.catalogueId }
  // A VS pick's keep the catalogue's keyword naming its datasheet, which attachment conditions may name it by, as
  // pricing's do (`vsKeywordsWithName`).
  const keywordsAt = (index: number) => {
    const held = data.picks[index]!
    const vsPick = roster.vsUnits[index]
    const at = roster.unitSelections.find((unit) => unit.pickIndex === index)?.selectionIndex
    const pickCatalogueId = held.catalogueId ?? data.catalogueId
    if (vsPick && definitions && roster.vsRoster)
      return vsKeywordsWithName(
        { name: loaded.index.definitions.get(held.entryId)?.name ?? '' },
        countedKeywordsOf(definitions, roster.vsRoster, vsPick.unit).map(keywordName),
        datasheetsOf(loaded.index, pickCatalogueId).has(held.entryId) ? keywordsIn(loaded, pickCatalogueId, held.entryId) : [],
      )
    if (at === undefined) return undefined
    const names = keywordNames(keywordIds(roster.selections, at, loaded.index, { primaryCatalogueId: pickCatalogueId }), loaded.index)
    return detachmentKeywordsIn(loaded, list)(withoutUnmet(names, unmetKeywordsAt(loaded, list, roster, index)))
  }
  // The unit it joins, named as the list's check names it: its datasheet's name, or its VS Data unit's where none stands for it.
  const host = {
    name:
      loaded.index.definitions.get(hostPick.entryId)?.name ??
      vsOnlyUnitOf(loaded, list.catalogueId, hostPick.entryId)?.name ??
      hostPick.entryId,
    keywords: keywordsAt(hostIndex),
    vsUnit: loaded.vs?.saved.unit(list.catalogueId, hostPick.entryId),
  }
  const vsPick = roster.vsUnits[pickIndex]
  const at = roster.unitSelections.find((unit) => unit.pickIndex === pickIndex)?.selectionIndex
  return (
    attachmentRoleInArmy(
      pick.entryId,
      attachmentIndexFor(loaded, list.catalogueId),
      (vsPick && vsOwnSelections(loaded, pick.entryId, vsPick)) || (at === undefined ? undefined : roster.selections[at]),
      armyIds(
        data.picks.map((held) => held.entryId),
        loaded.index,
        data.detachmentIds,
      ),
      host,
      keywordsAt(pickIndex),
    ) === 'leader'
  )
}

/**
 * What a pick with no catalogue tree, which `companions` cannot place, stands with in its attached unit, as its list's
 * Detachment grants read it and pricing gives it (`detachmentGrantsIn`): the other units, a VS pick by the keywords VS
 * Data fields it with in the release that built it, any other by its tree's as its list fields them, each by its
 * datasheet's name with the bodyguard unit marked; and whether it joins that unit as a Leader (`leadsInList`). Nothing
 * where it stands alone.
 */
export function attachmentOfUntreedPick(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetSelections>[1],
  roster: ReturnType<typeof rosterDatasheetSelections>,
  pickIndex: number,
): { attachedUnits?: () => { keywords: string[]; names: string[]; host: boolean }[]; leads?: () => boolean } {
  const others = attachedUnit(data.picks, pickIndex)
  if (!others.length) return {}
  const host = attachmentHost(data.picks, pickIndex)
  const listCatalogueId = data.listCatalogueId ?? data.catalogueId
  const list = { ...data, catalogueId: listCatalogueId }
  const picked = data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: roster.vsUnits[at] }))
  let vsFielded: ReturnType<typeof vsPickFieldedKeywordsFor> | undefined
  // A list's keywords hang on its Detachments and units, never on its points, so the battle size is not read.
  const vsFieldedAt = (index: number) => (vsFielded ??= vsPickFieldedKeywordsFor(loaded, { ...list, limit: 0 }, picked))(index)
  const keywordsOf = (index: number) => {
    const fielded = roster.vsUnits[index] ? vsFieldedAt(index) : null
    if (fielded) return fielded
    const at = roster.unitSelections.find((unit) => unit.pickIndex === index)?.selectionIndex
    if (at === undefined) return undefined
    const pickCatalogueId = data.picks[index]?.catalogueId ?? listCatalogueId
    const names = keywordNames(keywordIds(roster.selections, at, loaded.index, { primaryCatalogueId: pickCatalogueId }), loaded.index)
    return detachmentKeywordsIn(loaded, list)(withoutUnmet(names, unmetKeywordsAt(loaded, list, roster, index)))
  }
  const nameOf = (index: number) => {
    const vs = roster.vsUnits[index]
    const release = vs?.rulesVersion ? (savedVersionOf(loaded, vs.rulesVersion) ?? loaded) : loaded
    return (
      loaded.index.definitions.get(data.picks[index]?.entryId ?? '')?.name ??
      (vs && vsDefinitionsOf(release)?.get('unit', vs.unit.unit)?.name)
    )
  }
  const vsList = vsListOf(loaded, listCatalogueId, data.detachmentIds)
  const vsRoster: VsRoster = { ...vsList, faction: vsList.faction ?? '', units: Object.values(roster.vsUnits).map((vs) => vs.unit) }
  let leading: boolean | undefined
  return {
    attachedUnits: () =>
      others.flatMap((index) => {
        const keywords = keywordsOf(index)
        const name = nameOf(index)
        return keywords ? [{ keywords, names: name ? [name] : [], host: index === host }] : []
      }),
    leads: () => (leading ??= leadsInList(loaded, data, { ...roster, vsRoster }, pickIndex)),
  }
}

/** The picks with a catalogue tree, each with its place in `selections`. */
export const placedUnits = <Unit extends { selectionIndex?: number }>(units: readonly Unit[]) =>
  units.filter((unit): unit is Unit & { selectionIndex: number } => unit.selectionIndex !== undefined)

export function rosterDatasheetContext(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetSelections>[1] & { pickIndex: number | null },
  prepared?: ReturnType<typeof rosterDatasheetSelections>,
) {
  if (data.pickIndex === null) return undefined
  const roster = prepared ?? rosterDatasheetSelections(loaded, data)
  const placed = placedUnits(roster.unitSelections)
  // A pick with no catalogue tree has no datasheet context yet.
  const selected = placed.find((unit) => unit.pickIndex === data.pickIndex)
  if (!selected) return undefined
  const attached = attachedUnit(data.picks, data.pickIndex)
  const hostIndex = attached.length ? attachmentHost(data.picks, data.pickIndex) : undefined
  const host = placed.find((unit) => unit.pickIndex === hostIndex)?.selectionIndex
  // The list's faction and Detachments decide the keywords each pick takes, an allied pick's too.
  const vsList = vsListOf(loaded, data.listCatalogueId ?? data.catalogueId, data.detachmentIds)
  const vsRoster: VsRoster = {
    ...vsList,
    faction: vsList.faction ?? '',
    units: Object.values(roster.vsUnits).map((vs) => vs.unit),
  }
  const pickIndex = data.pickIndex
  let leading: boolean | undefined
  return {
    ...roster,
    vsAtSelection: Object.fromEntries(
      placed.flatMap((unit) => (roster.vsUnits[unit.pickIndex] ? [[unit.selectionIndex, roster.vsUnits[unit.pickIndex]!.unit]] : [])),
    ),
    vsRoster,
    unitSelectionIndex: selected.selectionIndex,
    companions: placed.flatMap((unit) => (attached.includes(unit.pickIndex) ? [unit.selectionIndex] : [])),
    // The bodyguard unit its Leaders join, where the pick stands in an attached unit.
    ...(host === undefined ? {} : { host }),
    // Read once, where a leader's grant asks.
    ...(host === undefined ? {} : { leads: () => (leading ??= leadsInList(loaded, data, { ...roster, vsRoster }, pickIndex)) }),
    ...(data.listCatalogueId && data.listCatalogueId !== data.catalogueId ? { listCatalogueId: data.listCatalogueId } : {}),
  }
}

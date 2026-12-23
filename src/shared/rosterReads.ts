import type { Datasheet } from '../contracts/catalogue'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { type LoadedCatalogue, ownReferenceRoute } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { attachmentOfUntreedPick, placedUnits, rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import { withDetachmentGrants, withVsListGrants, withVsShownCharacteristics } from './catalogue'
import { detachmentUpgradeRecords } from './abilitySummaryRecords'
import { describeDatasheetAbilities } from './datasheetDescriptions'
import { detachmentKeywordsIn, fieldedSheet, keywordKey, unmetKeywordsAt, withKeywords } from './fieldedKeywords'
import { withSavedAlertKeys } from './savedAlertKeys'
import { vsDefinitionsOf, vsPickFieldedKeywordsFor, vsPickSheetKeywords } from './vsDataBuild'
import { vsOnlyLoadout, vsReleaseOf } from './vsOnlySheet'
import { vsCarriersOnShownLines } from './vsCarrierProfiles'
import { vsFirstPickOf } from './vsDataPicks'
import { withWeaponUpgrade } from './weaponUpgrade'

type ListData = {
  catalogueId: string
  /** The list's own book, where the pick is read with another (`catalogueId`), as an allied pick is. */
  listCatalogueId?: string
  entryId: string
  detachmentIds: string[]
  picks: RosterPick[]
}

type FieldedSheet = { keywords: string[]; modelKeywords?: { models: string[]; keywords: string[] }[] }

/**
 * `ownRoster` is the list's picks each built in its own book (`picksInOwnBook`), which a reader of every pick builds once
 * for the list rather than once per pick: it depends on the list alone.
 */
export function rosterLoadoutDatasheets(
  loaded: LoadedCatalogue,
  data: ListData & { pickIndex: number | null },
  rules: LoadedRules | null,
  ownRoster?: ReturnType<typeof rosterDatasheetSelections>,
) {
  const { pickIndex } = data
  const roster = pickIndex === null ? undefined : (ownRoster ?? rosterDatasheetSelections(loaded, data, { picksInOwnBook: true }))
  const built = roster && pickIndex !== null ? roster.vsUnits[pickIndex] : undefined
  // A pick shows a sheet only as its VS build reads it; one VS Data builds nothing for shows none.
  const own = built && roster && pickIndex !== null ? vsOwnViews(loaded, { ...data, pickIndex }, roster, built) : null
  const upgradeOf = detachmentUpgradeRecords(loaded, rules, data.detachmentIds)
  const shown = (sheet: Datasheet) =>
    withUpgradeRecords(
      describeDatasheetAbilities(loaded, data.catalogueId, withSavedAlertKeys(loaded, data.entryId, sheet), rules),
      upgradeOf,
    )
  return {
    carriers: own?.carriers ?? [],
    // A VS pick's models as VS Data fields them, before its shown sheet splits them over its lines (`carriers`).
    ...(own && built ? { vsCarriers: built.carriers } : {}),
    selected: own ? shown(own.selected) : null,
    available: own ? shown(own.available) : null,
  }
}

/**
 * The sheet with each Upgrade ability that names no record of its own given the list's Detachment record of it, so the
 * option that takes it shows that record's summary: its catalogue text names that record only by a Game Datacards token.
 */
function withUpgradeRecords<Sheet extends { abilities: readonly { name: string; kind: string; vsDataId?: string }[] }>(
  sheet: Sheet | null,
  upgradeOf: ReturnType<typeof detachmentUpgradeRecords>,
): Sheet | null {
  if (!sheet) return sheet
  let recorded = false
  const abilities = sheet.abilities.map((ability) => {
    const vsDataId = ability.vsDataId ? undefined : upgradeOf(ability)
    if (!vsDataId) return ability
    recorded = true
    return { ...ability, vsDataId }
  })
  return recorded ? { ...sheet, abilities } : sheet
}

/**
 * The read of a saved list's pick at `pickIndex`, as the builder reads it: with the pick's own book, an allied pick's,
 * which its sheet and its frozen entry ID are read by, and the list's beside it where the two differ, which the list's
 * Detachments are bought from. Null where the list holds no pick there.
 */
export function savedPickRead(
  roster: { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] },
  pickIndex: number,
): (ListData & { pickIndex: number }) | null {
  const pick = roster.picks[pickIndex]
  if (!pick) return null
  const catalogueId = pick.catalogueId ?? roster.catalogueId
  return {
    catalogueId,
    ...(catalogueId === roster.catalogueId ? {} : { listCatalogueId: roster.catalogueId }),
    entryId: pick.entryId,
    detachmentIds: roster.detachmentIds,
    picks: roster.picks,
    pickIndex,
  }
}

/** Whether the pick at `pickIndex` is a VS pick, which reads its sheet from VS Data alone. */
const isVsPick = (data: { picks?: readonly RosterPick[] }, pickIndex: number | null | undefined) =>
  pickIndex !== null && pickIndex !== undefined && Boolean(data.picks?.[pickIndex]?.vs)

export function rosterDatasheet(
  loaded: LoadedCatalogue,
  data: {
    catalogueId: string
    listCatalogueId?: string
    entryId: string
    detachmentIds?: string[]
    picks?: RosterPick[]
    pickIndex?: number | null
  },
  everyWeapon: boolean,
  rules: LoadedRules | null,
): ReturnType<typeof describeDatasheetAbilities> {
  // A VS pick's sheet in its list is its loadout read's: every weapon it may take, or those it carries. Its list is built
  // once, in each pick's own book as that read builds it, which also says whether it stands in the list (`placedUnits`).
  // Any other datasheet is read as the VS pick the builder adds (`untreedPreview`), as one the picker previews; one VS Data
  // fields no pick for shows nothing.
  const { picks, pickIndex } = isVsPick(data, data.pickIndex) ? data : (untreedPreview(loaded, data) ?? data)
  if (picks && isVsPick({ picks }, pickIndex)) {
    const list = { ...data, detachmentIds: data.detachmentIds ?? [], picks, pickIndex: pickIndex! }
    const ownRoster = rosterDatasheetSelections(loaded, list, { picksInOwnBook: true })
    if (placedUnits(ownRoster.unitSelections).some((unit) => unit.pickIndex === pickIndex)) {
      const sheets = rosterLoadoutDatasheets(loaded, list, rules, ownRoster)
      return everyWeapon ? sheets.available : sheets.selected
    }
  }
  return null
}

/**
 * The list a datasheet is read in where its pick holds no VS build, as a unit the picker previews: with its pick as the
 * builder adds it (`vsFirstPickOf`), in its place in the list, else alone. None for one VS Data fields no pick for.
 */
function untreedPreview(
  loaded: LoadedCatalogue,
  data: Pick<
    Parameters<typeof rosterDatasheet>[1],
    'catalogueId' | 'listCatalogueId' | 'entryId' | 'detachmentIds' | 'picks' | 'pickIndex'
  >,
): { picks: RosterPick[]; pickIndex: number } | null {
  const vs = vsFirstPickOf(loaded, { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds ?? [] }, data.entryId)
  if (!vs) return null
  const { picks = [], pickIndex } = data
  const at = pickIndex ?? -1
  if (picks[at]?.entryId === data.entryId)
    return { picks: picks.map((pick, index) => (index === at ? { ...pick, vs } : pick)), pickIndex: at }
  const ally = data.listCatalogueId && data.listCatalogueId !== data.catalogueId ? { catalogueId: data.catalogueId } : {}
  return { picks: [{ entryId: data.entryId, ...ally, vs }], pickIndex: 0 }
}

/**
 * The views of a VS pick (`vsOnlyLoadout`) in its list: with the abilities its list's Detachment
 * rules give it by the models and keywords VS Data fields it with and the units it stands with, as the simulator reads
 * it (`withDetachmentGrants`), and the keywords they give it (`fieldedSheets`). The list buys its Detachments from its
 * own book, an allied pick's included.
 */
function vsOwnViews(
  loaded: LoadedCatalogue,
  data: ListData & { pickIndex: number },
  roster: ReturnType<typeof rosterDatasheetSelections>,
  vs: VsBuiltUnit,
) {
  const { custom } = data.picks[data.pickIndex] ?? {}
  const read = vsOnlyLoadout(loaded, data.catalogueId, data.entryId, vs, custom)
  if (!read) return null
  // Its keywords as fielded in its list, those its allegiance, wargear and Detachments give it among them, as pricing
  // matches its grants by (`vsPickFieldedKeywordsFor`); a list's keywords never hang on its points.
  const list = { catalogueId: data.listCatalogueId ?? data.catalogueId, detachmentIds: data.detachmentIds, limit: 0 }
  const picked = data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: roster.vsUnits[at] }))
  const unitKeywords = vsPickFieldedKeywordsFor(loaded, list, picked)(data.pickIndex)
  const context = {
    selections: roster.selections,
    // The units it stands with, as pricing reads them, which a grant to a bodyguard's keyword or a Leader asks.
    ...attachmentOfUntreedPick(loaded, data, roster, data.pickIndex),
    ...(unitKeywords ? { unitKeywords } : {}),
    vsUnit: vs.unit,
    vsDefinitions: vsDefinitionsOf(vsReleaseOf(loaded, vs)) ?? undefined,
    ...(data.listCatalogueId ? { listCatalogueId: data.listCatalogueId } : {}),
  }
  // A pick keeps the page its book prints for it, which the panel's keywords and its full datasheet link read
  // (`ownReferenceRoute`). Its lines take what its wargear
  // and the rules it stands with change, as the simulator fields it (`withVsShownCharacteristics`), as a Tomb Blade's
  // Shieldvanes, and its weapons and abilities what its list gives them (`withVsListGrants`), as a Detachment's Assault.
  const page = untreedPage(loaded, data.catalogueId, data.entryId)
  const placedContext = rosterDatasheetContext(loaded, data, roster)
  const placed = placedContext ? { ...placedContext, ...context } : undefined
  const shown = (sheet: Datasheet) =>
    placed
      ? withVsListGrants(
          loaded,
          data.catalogueId,
          placed,
          withVsShownCharacteristics(loaded, data.catalogueId, placed, sheet, custom),
          read.carriers,
        )
      : sheet
  const granted = (sheet: Datasheet) =>
    shown({
      ...withDetachmentGrants(loaded, data.catalogueId, context, sheet),
      ...(page ? { slug: page.slug, referenceRoute: page.referenceRoute } : {}),
    })
  // The weapon its Enhancement improves, after its other changes, as the simulator fields it. What it could take
  // (`available`) keeps its printed line, since the Enhancement improves only one of those it carries.
  const { sheet: selected, carriers } = withWeaponUpgrade(loaded, vs.unit.enhancement, {
    sheet: granted(read.selected),
    carriers: read.carriers,
  })
  return {
    // Placed on its lines before the shown sheet split them, as for a Shas'ui with one Shield Drone and a Shas'vre with two.
    carriers: vsCarriersOnShownLines(carriers, selected.profiles),
    ...fieldedSheets(loaded, data, roster, { selected, available: granted(read.available) }),
  }
}

/** The page a book prints for a datasheet, from VS Data alone (`ownReferenceRoute`); none where it prints none. */
function untreedPage(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Pick<Datasheet, 'slug' | 'referenceRoute'> | null {
  const referenceRoute = ownReferenceRoute(loaded, catalogueId, entryId)
  return referenceRoute && { slug: referenceRoute.slug, referenceRoute }
}

/**
 * A pick's sheets in its list with the keywords its Detachments' rules give it (`detachmentKeywordsIn`), and a catalogue
 * pick's without those its VS Data unit grants only under conditions the list doesn't meet (`unmetKeywordsAt`), as its
 * unit card and the simulator read it, an allied pick's by its list's.
 */
function fieldedSheets<Views extends Record<string, FieldedSheet | null | undefined>>(
  loaded: LoadedCatalogue,
  data: {
    catalogueId: string
    listCatalogueId?: string
    detachmentIds: readonly string[]
    picks: readonly RosterPick[]
    pickIndex: number
  },
  context: Pick<ReturnType<typeof rosterDatasheetSelections>, 'vsUnits' | 'unitSelections'>,
  views: Views,
): Views {
  // The builder, the print pack and a saved list's read (`savedPickRead`) read a pick with its own book (`catalogueId`)
  // and name the list's beside it where the two differ, as an ally's do. The conditions are the list's: its book, and the
  // Detachments it buys, as an ally's unit card reads them.
  const list = { ...data, catalogueId: data.listCatalogueId ?? data.catalogueId }
  // A VS pick's sheet lists the keywords it holds as pricing reads them: those its Detachments, its list or wargear
  // meeting a conditional keyword, and the rules it holds give it, which its sheet may lack, and without each of its own
  // a met conditional keyword replaces or a rule takes away, as Daemon of Change's SLAANESH (#3583).
  const vs = context.vsUnits[data.pickIndex]
  const units = data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: context.vsUnits[at] }))
  const changes = vs ? vsPickSheetKeywords(loaded, list, units, data.pickIndex) : null
  const unmet = vs ? new Set((changes?.removed ?? []).map(keywordKey)) : unmetKeywordsAt(loaded, list, context, data.pickIndex)
  const given = vs ? (names: string[]) => withKeywords(names, changes?.given ?? []) : detachmentKeywordsIn(loaded, list)
  const read = Object.entries(views).map(([key, sheet]) => [key, sheet && fieldedSheet(sheet, unmet, given)] as const)
  return read.every(([key, sheet]) => sheet === views[key]) ? views : (Object.fromEntries(read) as Views)
}

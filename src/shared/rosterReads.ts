import type { Datasheet } from '../contracts/catalogue'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { type LoadedCatalogue, ownReferenceRoute } from './catalogueIndex'
import type { LoadedRules } from './rules'
import {
  attachmentOfUntreedPick,
  placedUnits,
  rosterDatasheetContext,
  rosterDatasheetSelections,
  vsRosterOf,
} from './rosterDatasheetContext'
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
  /**
   * The list's own book, where the pick is read with another (`catalogueId`), as an allied pick is.
   */
  listCatalogueId?: string
  entryId: string
  detachmentIds: string[]
  picks: RosterPick[]
}

type FieldedSheet = { keywords: string[]; modelKeywords?: { models: string[]; keywords: string[] }[] }

/**
 * `ownRoster` is the list's picks each built in its own book (`picksInOwnBook`), which a reader of
 * every pick builds once for the list, as it depends on the list alone.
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
  const own = built && roster && pickIndex !== null ? vsOwnViews(loaded, { ...data, pickIndex }, roster, built) : null
  const upgradeOf = detachmentUpgradeRecords(loaded, rules, data.detachmentIds)
  const shown = (sheet: Datasheet) =>
    withUpgradeRecords(
      describeDatasheetAbilities(loaded, data.catalogueId, withSavedAlertKeys(loaded, data.entryId, sheet), rules),
      upgradeOf,
    )
  return {
    carriers: own?.carriers ?? [],
    // Its models before its shown sheet splits them over its lines (`carriers`).
    ...(own && built ? { vsCarriers: built.carriers } : {}),
    selected: own ? shown(own.selected) : null,
    available: own ? shown(own.available) : null,
  }
}

/**
 * An Upgrade ability with no record of its own takes the list's Detachment record of it, so the
 * option that takes it shows that record's summary.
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
 * Read with the pick's own book, with the list's beside it where an ally's differs, which the
 * Detachments are bought from; null where the list holds no pick there.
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
  // Built once, in each pick's own book, for every weapon it may take or those it carries; any
  // other datasheet is read as the VS pick the builder adds (`untreedPreview`).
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
 * For a pick with no VS build, as a unit the picker previews: the pick the builder adds
 * (`vsFirstPickOf`), in its place in the list or alone.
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
 * With what its list's Detachments and attached units give it, as the simulator reads it; the list
 * buys its Detachments from its own book, an allied pick's included.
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
  // As pricing matches its grants by (`vsPickFieldedKeywordsFor`); a list's keywords never hang on
  // its points.
  const list = { catalogueId: data.listCatalogueId ?? data.catalogueId, detachmentIds: data.detachmentIds, limit: 0 }
  const picked = data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: roster.vsUnits[at] }))
  const unitKeywords = vsPickFieldedKeywordsFor(loaded, list, picked)(data.pickIndex)
  const context = {
    selections: roster.selections,
    // A grant to a bodyguard's keyword or a Leader asks these.
    ...attachmentOfUntreedPick(loaded, data, roster, data.pickIndex),
    ...(unitKeywords ? { unitKeywords } : {}),
    vsUnit: vs.unit,
    vsDefinitions: vsDefinitionsOf(vsReleaseOf(loaded, vs)) ?? undefined,
    ...(data.listCatalogueId ? { listCatalogueId: data.listCatalogueId } : {}),
  }
  // The panel's keywords and its full datasheet link read the page its book prints for the pick.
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
      ...withDetachmentGrants(loaded, data.catalogueId, placed ?? context, sheet),
      ...(page ? { slug: page.slug, referenceRoute: page.referenceRoute } : {}),
    })
  // The weapon its Enhancement improves changes last, as the simulator fields it; `available` keeps
  // its printed line, since the Enhancement improves only one of those it carries.
  const { sheet: selected, carriers } = withWeaponUpgrade(
    loaded,
    vs.unit.enhancement,
    {
      sheet: granted(read.selected),
      carriers: read.carriers,
    },
    vs.unit.enhancement
      ? {
          definitions: context.vsDefinitions ?? null,
          roster: placedContext?.vsRoster ?? vsRosterOf(loaded, list.catalogueId, data.detachmentIds, roster.vsUnits),
          unit: vs.unit,
        }
      : undefined,
  )
  return {
    // Placed on its lines before the shown sheet split them, as for a Shas'ui with one Shield Drone
    // and a Shas'vre with two.
    carriers: vsCarriersOnShownLines(carriers, selected.profiles),
    ...fieldedSheets(loaded, data, roster, { selected, available: granted(read.available) }),
  }
}

/** None where the book prints none (`ownReferenceRoute`). */
function untreedPage(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Pick<Datasheet, 'slug' | 'referenceRoute'> | null {
  const referenceRoute = ownReferenceRoute(loaded, catalogueId, entryId)
  return referenceRoute && { slug: referenceRoute.slug, referenceRoute }
}

/** As its unit card and the simulator read them, an allied pick's by its list's conditions. */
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
  // The conditions are the list's: its book, and the Detachments it buys, even where the pick is
  // read with its own.
  const list = { ...data, catalogueId: data.listCatalogueId ?? data.catalogueId }
  // A keyword the list gives replaces or removes some of the sheet's own, as Daemon of Change's
  // SLAANESH (#3583).
  const vs = context.vsUnits[data.pickIndex]
  const units = data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: context.vsUnits[at] }))
  const changes = vs ? vsPickSheetKeywords(loaded, list, units, data.pickIndex) : null
  const unmet = vs ? new Set((changes?.removed ?? []).map(keywordKey)) : unmetKeywordsAt(loaded, list, context, data.pickIndex)
  const given = vs ? (names: string[]) => withKeywords(names, changes?.given ?? []) : detachmentKeywordsIn(loaded, list)
  const read = Object.entries(views).map(([key, sheet]) => [key, sheet && fieldedSheet(sheet, unmet, given)] as const)
  return read.every(([key, sheet]) => sheet === views[key]) ? views : (Object.fromEntries(read) as Views)
}

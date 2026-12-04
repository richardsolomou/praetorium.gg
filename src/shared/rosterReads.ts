import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { rosterDatasheetContext } from './rosterDatasheetContext'
import { datasheetViewsIn, datasheetIn } from './catalogue'
import { describeDatasheetAbilities } from './datasheetDescriptions'
import { datacardOf } from './datasheetJoin'
import { unmetKeywordsAt, withoutUnmetOnSheet } from './fieldedKeywords'

type FieldedSheet = { keywords: string[]; modelKeywords?: { models: string[]; keywords: string[] }[] }

/** A book's ID without its rules version's prefix, as a list and its picks may name one book either way. */
const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)

export function rosterLoadoutDatasheets(
  loaded: LoadedCatalogue,
  data: {
    catalogueId: string
    /** The list's own book, where the pick is read with another (`catalogueId`), as an allied pick is. */
    listCatalogueId?: string
    entryId: string
    detachmentIds: string[]
    picks: RosterPick[]
    pickIndex: number | null
  },
  rules: LoadedRules | null,
) {
  const context = rosterDatasheetContext(loaded, data)
  const read = context ? datasheetViewsIn(loaded, data.catalogueId, data.entryId, context) : null
  const { pickIndex } = data
  const views =
    read && context && pickIndex !== null
      ? { ...read, ...fieldedSheets(loaded, { ...data, pickIndex }, context, { selected: read.selected, available: read.available }) }
      : read
  // With no roster context everyWeapon changes nothing, so both views are one read.
  const alone = views ? null : rosterDatasheet(loaded, data, undefined, false, rules)
  return {
    datacardJoin: datacardOf(loaded, data.catalogueId, data.entryId) ? ('name' as const) : ('missing' as const),
    carriers: views?.carriers ?? [],
    selected: views ? describeDatasheetAbilities(loaded, data.catalogueId, views.selected, rules) : alone,
    available: views ? describeDatasheetAbilities(loaded, data.catalogueId, views.available, rules) : alone,
  }
}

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
  context: ReturnType<typeof rosterDatasheetContext>,
  everyWeapon: boolean,
  rules: LoadedRules | null,
) {
  const sheet = datasheetIn(loaded, data.catalogueId, data.entryId, context ? { ...context, everyWeapon } : undefined)
  const { picks, pickIndex } = data
  const fielded =
    sheet && context && picks && pickIndex !== undefined && pickIndex !== null
      ? fieldedSheets(loaded, { ...data, detachmentIds: data.detachmentIds ?? [], picks, pickIndex }, context, { selected: sheet }).selected
      : sheet
  return describeDatasheetAbilities(loaded, data.catalogueId, fielded, rules)
}

/**
 * A catalogue pick's sheets in its list without the keywords its VS Data unit grants only under conditions the list
 * doesn't meet (`unmetKeywordsAt`), as its unit card and the simulator read it; a VS pick's sheets, and an allied pick's,
 * as they are.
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
  context: NonNullable<ReturnType<typeof rosterDatasheetContext>>,
  views: Views,
): Views {
  // The builder and the print pack read a pick with its own book (`catalogueId`) and name the list's beside it, which a
  // pick the builder adds also carries. A pick of another book than its list's, an ally, is read with its own book, which
  // can't judge its list's Detachments: its sheet stays as the catalogue reads it.
  const listBook = data.listCatalogueId ?? data.catalogueId
  const pickBook = data.picks[data.pickIndex]?.catalogueId ?? listBook
  if (context.vsUnits[data.pickIndex] || bookOf(pickBook) !== bookOf(listBook)) return views
  const unmet = unmetKeywordsAt(loaded, { ...data, catalogueId: listBook }, context, data.pickIndex)
  if (!unmet.size) return views
  return Object.fromEntries(Object.entries(views).map(([key, sheet]) => [key, sheet && withoutUnmetOnSheet(sheet, unmet)])) as Views
}

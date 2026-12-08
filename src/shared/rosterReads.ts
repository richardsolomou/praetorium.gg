import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { rosterDatasheetContext } from './rosterDatasheetContext'
import { datasheetViewsIn, datasheetIn } from './catalogue'
import { describeDatasheetAbilities } from './datasheetDescriptions'
import { datacardOf } from './datasheetJoin'
import { detachmentKeywordsIn, fieldedSheet, unmetKeywordsAt } from './fieldedKeywords'
import { vsPickKeywords } from './vsDataBuild'

type FieldedSheet = { keywords: string[]; modelKeywords?: { models: string[]; keywords: string[] }[] }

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
  const vs = context && pickIndex !== null ? context.vsUnits[pickIndex] : undefined
  return {
    datacardJoin: datacardOf(loaded, data.catalogueId, data.entryId) ? ('name' as const) : ('missing' as const),
    carriers: views?.carriers ?? [],
    // A VS pick's models as VS Data fields them, which `carriers`, read from its catalogue tree, are not: that tree can
    // field other models, as a Canis Rex's also holds Sir Hekhtur.
    ...(vs ? { vsCarriers: vs.carriers } : {}),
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
  context: NonNullable<ReturnType<typeof rosterDatasheetContext>>,
  views: Views,
): Views {
  // The builder and the print pack read a pick with its own book (`catalogueId`) and name the list's beside it where the
  // two differ, as an ally's do; a saved list's read names the list's own. Either way the conditions are the list's: its
  // book, and the Detachments it buys, as an ally's unit card reads them.
  const list = { ...data, catalogueId: data.listCatalogueId ?? data.catalogueId }
  // A VS pick's sheet keeps every keyword its catalogue tree reads, as VS Data's own conditions hold it, and takes those its
  // Detachments' rules give it as its card in pricing does: by the keywords VS Data fields it with, which its catalogue
  // tree may lack.
  const vs = context.vsUnits[data.pickIndex]
  const unmet = vs ? new Set<string>() : unmetKeywordsAt(loaded, list, context, data.pickIndex)
  const fielded = vs
    ? vsPickKeywords(
        loaded,
        list,
        data.picks.map((pick, at) => ({ entryId: pick.entryId, vs: context.vsUnits[at] })),
        data.pickIndex,
      )
    : null
  const givenIn = detachmentKeywordsIn(loaded, list)
  const given = fielded ? (names: string[]) => givenIn(names, fielded) : givenIn
  const read = Object.entries(views).map(([key, sheet]) => [key, sheet && fieldedSheet(sheet, unmet, given)] as const)
  return read.every(([key, sheet]) => sheet === views[key]) ? views : (Object.fromEntries(read) as Views)
}

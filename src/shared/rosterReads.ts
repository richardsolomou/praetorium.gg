import type { Datasheet } from '../contracts/catalogue'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { type LoadedCatalogue, ownReferenceRoute } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { attachmentOfUntreedPick, placedUnits, rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import {
  datasheetAbilitiesIn,
  datasheetViewsIn,
  datasheetIn,
  shownPickSheet,
  vsDataAbilityIdOf,
  withDetachmentGrants,
  withVsListGrants,
  withVsShownCharacteristics,
} from './catalogue'
import { reminderKey } from '../core/reminders'
import { detachmentUpgradeRecords } from './abilitySummaryRecords'
import { describeDatasheetAbilities } from './datasheetDescriptions'
import { detachmentKeywordsIn, fieldedSheet, keywordKey, unmetKeywordsAt, withKeywords } from './fieldedKeywords'
import { vsDefinitionsOf, vsPickFieldedKeywordsFor, vsPickSheetKeywords } from './vsDataBuild'
import { vsOnlyLoadout, vsReleaseOf } from './vsOnlySheet'
import { vsCarriersOnShownLines } from './vsCarrierProfiles'
import { vsFirstPickOf } from './vsDataPicks'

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
  const untreed = readsOwnVsSheet(loaded, data)
  const roster =
    pickIndex === null ? undefined : untreed && ownRoster ? ownRoster : rosterDatasheetSelections(loaded, data, { picksInOwnBook: untreed })
  const built = roster && pickIndex !== null ? roster.vsUnits[pickIndex] : undefined
  const own = built && roster && pickIndex !== null && untreed ? vsOwnViews(loaded, { ...data, pickIndex }, roster, built) : null
  const context = own ? undefined : rosterDatasheetContext(loaded, data, roster)
  const read = context ? datasheetViewsIn(loaded, data.catalogueId, data.entryId, context) : null
  const views =
    own ??
    (read && context && pickIndex !== null
      ? { ...read, ...fieldedSheets(loaded, { ...data, pickIndex }, context, { selected: read.selected, available: read.available }) }
      : read)
  // With no roster context everyWeapon changes nothing, so both views are one read.
  const alone = views ? null : listedDatasheet(loaded, data, undefined, false, rules)
  const vs = own || context ? built : undefined
  const upgradeOf = detachmentUpgradeRecords(loaded, rules, data.detachmentIds)
  return {
    carriers: views?.carriers ?? [],
    // A VS pick's models as VS Data fields them, which `carriers`, read from its catalogue tree, are not: that tree can
    // field other models, as a Canis Rex's also holds Sir Hekhtur.
    ...(vs ? { vsCarriers: vs.carriers } : {}),
    selected: withUpgradeRecords(views ? describeDatasheetAbilities(loaded, data.catalogueId, views.selected, rules) : alone, upgradeOf),
    available: withUpgradeRecords(views ? describeDatasheetAbilities(loaded, data.catalogueId, views.available, rules) : alone, upgradeOf),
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
  listContext: () => ReturnType<typeof rosterDatasheetContext>,
  everyWeapon: boolean,
  rules: LoadedRules | null,
): ReturnType<typeof describeDatasheetAbilities> {
  // A VS pick's sheet in its list is its loadout read's: every weapon it may take, or those it carries. Its list is built
  // once, in each pick's own book as that read builds it, which also says whether it stands in the list (`placedUnits`),
  // as its list context would; any other pick reads its tree in its list context (`listContext`). A datasheet with no
  // tree is read as the VS pick the builder adds (`untreedPreview`), as one the picker previews.
  const { picks, pickIndex } = isVsPick(data, data.pickIndex) ? data : (untreedPreview(loaded, data) ?? data)
  if (picks && isVsPick({ picks }, pickIndex)) {
    const list = { ...data, detachmentIds: data.detachmentIds ?? [], picks, pickIndex: pickIndex! }
    const ownRoster = rosterDatasheetSelections(loaded, list, { picksInOwnBook: true })
    if (placedUnits(ownRoster.unitSelections).some((unit) => unit.pickIndex === pickIndex)) {
      const sheets = rosterLoadoutDatasheets(loaded, list, rules, ownRoster)
      return everyWeapon ? sheets.available : sheets.selected
    }
  }
  return listedDatasheet(loaded, data, listContext(), everyWeapon, rules)
}

/**
 * The list a datasheet no catalogue tree defines is read in where its pick holds no VS build, as a unit the picker
 * previews: with its pick as the builder adds it (`vsFirstPickOf`), in its place in the list, else alone. None for a
 * datasheet with a tree, or one VS Data fields no pick for.
 */
function untreedPreview(
  loaded: LoadedCatalogue,
  data: Pick<
    Parameters<typeof rosterDatasheet>[1],
    'catalogueId' | 'listCatalogueId' | 'entryId' | 'detachmentIds' | 'picks' | 'pickIndex'
  >,
): { picks: RosterPick[]; pickIndex: number } | null {
  if (loaded.index.definitions.has(data.entryId)) return null
  const vs = vsFirstPickOf(loaded, { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds ?? [] }, data.entryId)
  if (!vs) return null
  const { picks = [], pickIndex } = data
  const at = pickIndex ?? -1
  if (picks[at]?.entryId === data.entryId)
    return { picks: picks.map((pick, index) => (index === at ? { ...pick, vs } : pick)), pickIndex: at }
  const ally = data.listCatalogueId && data.listCatalogueId !== data.catalogueId ? { catalogueId: data.catalogueId } : {}
  return { picks: [{ entryId: data.entryId, ...ally, vs }], pickIndex: 0 }
}

/** A pick's sheet read from its catalogue tree in its list (`context`), or its entry's datasheet alone with none. */
function listedDatasheet(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheet>[1],
  context: ReturnType<typeof rosterDatasheetContext>,
  everyWeapon: boolean,
  rules: LoadedRules | null,
): ReturnType<typeof describeDatasheetAbilities> {
  const { picks, pickIndex } = data
  const shown = context
    ? shownPickSheet(
        loaded,
        data.catalogueId,
        data.entryId,
        datasheetIn(loaded, data.catalogueId, data.entryId, { ...context, everyWeapon }),
      )
    : datasheetIn(loaded, data.catalogueId, data.entryId)
  const fielded =
    shown && context && picks && pickIndex !== undefined && pickIndex !== null
      ? fieldedSheets(loaded, { ...data, detachmentIds: data.detachmentIds ?? [], picks, pickIndex }, context, { selected: shown }).selected
      : shown
  return describeDatasheetAbilities(loaded, data.catalogueId, fielded, rules)
}

/**
 * Whether a pick reads its sheet from its VS build alone (`vsOwnViews`), as pricing reads it, with each unit it stands
 * with built by its own book's entry: a VS pick, whether or not a catalogue tree stands for it, and a frozen entry the
 * catalogue no longer defines. Any other pick reads from its tree. Its alerts are keyed by that sheet
 * (`datasheetReminderAbilities`), as its loadout shows them.
 */
export const readsOwnVsSheet = (
  loaded: LoadedCatalogue,
  data: { entryId: string; picks?: readonly RosterPick[]; pickIndex?: number | null },
) => !loaded.index.definitions.has(data.entryId) || isVsPick(data, data.pickIndex)

/**
 * A VS pick's sheet with the alert keys its entry's catalogue profiles had (`mergedKeys`), each on the ability that stands
 * for the VS Data record its profile does: a player's alert saved while the pick read its catalogue tree is keyed by that
 * profile's ID, which a VS Data ability's key never matches. The alert keeps its key, so nothing saved is rewritten; the
 * ability shows it as its own, and its unit fields it. An entry with no catalogue tree has no such keys.
 *
 * The keys come from the entry's tree alone and from its tree in the list (`placed`) with every wargear profile shown: a
 * saved pick held some profiles only once their wargear was taken, as a Vox-caster, and some under another kind or
 * profile than its bare tree prints, as a Cabal of Sorcerers held as a core rule.
 *
 * A profile whose record the sheet doesn't print, or that has none, lends its keys by name instead, to the one ability
 * its sheet prints under that name apart from its value (`abilityNameStem`): the two sheets type some abilities apart, as
 * the tree's Leader and Bondsman against VS Data's core Leader and army rule Bondsman, or the tree's core Damaged 4
 * against VS Data's Damaged: 1-4 Wounds Remaining, and a profile shared by several datasheets, as a Fortification, has
 * another unit's record. One whose record the sheet prints lends to that ability alone, so no other ability of its name
 * shows its alert. The tree must print one name under that stem too, so an alert saved on Daemonic Pact: Khorne never
 * comes back on Daemonic Pact: Tzeentch. An ability the VS Data sheet doesn't print, as one an errata deleted, keeps no key.
 * Only this read knows the old keys, so an alert saved on the VS Data key isn't read by a build that keys the pick by its
 * tree.
 */
function catalogueAlertKeys(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  placed: Parameters<typeof datasheetAbilitiesIn>[3] | undefined,
): (sheet: Datasheet) => Datasheet {
  const printed = loaded.index.definitions.has(entryId) ? datasheetIn(loaded, catalogueId, entryId) : null
  if (!printed) return (sheet) => sheet
  const held = placed ? datasheetAbilitiesIn(loaded, catalogueId, entryId, { ...placed, everyWargearAbility: true }) : null
  const byRecord = new Map<string, Set<string>>()
  // Each name's keys, with the record of the profile that lends them, if it has one.
  const byName = new Map<string, { record: string | null; key: string }[]>()
  const treeNames = new Map<string, Set<string>>()
  // The tree in its list also shows rules VS Data gives, to wargear the catalogue prints none for (`vs:`) or by a
  // Detachment (`granted:vs:`), which no alert was saved under a catalogue key of.
  const fromVsData = (id: string) => id.startsWith('vs:') || id.startsWith('granted:vs:')
  const tree = [...printed.abilities, ...(held?.abilities.filter((ability) => !fromVsData(ability.id)) ?? [])]
  for (const ability of tree) {
    const stem = abilityNameStem(ability.name)
    treeNames.set(stem, new Set([...(treeNames.get(stem) ?? []), ability.name.toLowerCase()]))
    for (const id of [ability.id, ...(ability.mergedIds ?? [])]) {
      // A wargear profile that is a Detachment's Upgrade was shown, and keyed, as the Upgrade.
      const kinds = ability.kind === 'wargear' ? (['wargear', 'upgrade'] as const) : [ability.kind]
      const keys = kinds.map((kind) => reminderKey({ ...ability, id, kind }))
      // Core and army rules have no record of their own.
      const record =
        ability.kind === 'core' || ability.kind === 'faction' ? null : (vsDataAbilityIdOf(loaded, catalogueId, entryId, id) ?? null)
      if (record) byRecord.set(record, new Set([...(byRecord.get(record) ?? []), ...keys]))
      byName.set(stem, [...(byName.get(stem) ?? []), ...keys.map((key) => ({ record, key }))])
    }
  }
  return (sheet) => {
    const named = new Map<string, number>()
    for (const ability of sheet.abilities) named.set(abilityNameStem(ability.name), (named.get(abilityNameStem(ability.name)) ?? 0) + 1)
    const records = new Set(sheet.abilities.flatMap((ability) => ability.vsDataId ?? []))
    const lentByName = (stem: string) =>
      stem !== '' && named.get(stem) === 1 && treeNames.get(stem)?.size === 1
        ? (byName.get(stem) ?? []).flatMap(({ record, key }) => (record && records.has(record) ? [] : [key]))
        : []
    let changed = false
    const abilities = sheet.abilities.map((ability) => {
      const own = reminderKey(ability)
      const keys = [
        ...(ability.vsDataId ? (byRecord.get(ability.vsDataId) ?? []) : []),
        ...lentByName(abilityNameStem(ability.name)),
      ].filter((key) => key !== own)
      if (!keys.length) return ability
      changed = true
      return { ...ability, mergedKeys: [...new Set([...(ability.mergedKeys ?? []), ...keys])] }
    })
    return changed ? { ...sheet, abilities } : sheet
  }
}

/** An ability's name apart from the value it prints and its punctuation: "Damaged: 1-4 Wounds Remaining" and "Damaged 4" are "damaged". */
const abilityNameStem = (name: string) =>
  name
    .toLowerCase()
    .split(/[:(\d"]/)[0]!
    .replace(/[^a-z' ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')

/**
 * The views of a VS pick with no catalogue tree (`vsOnlyLoadout`) in its list: with the abilities its list's Detachment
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
  const read = vsOnlyLoadout(loaded, data.catalogueId, data.entryId, vs)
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
  // A pick keeps the page its book prints for it, which the panel's keywords and its full datasheet link read: its printed
  // datasheet's, else, with no tree, the one VS Data alone prints (`ownReferenceRoute`). Its lines take what its wargear
  // and the rules it stands with change, as the simulator fields it (`withVsShownCharacteristics`), as a Tomb Blade's
  // Shieldvanes, and its weapons and abilities what its list gives them (`withVsListGrants`), as a Detachment's Assault.
  const printed = datasheetIn(loaded, data.catalogueId, data.entryId)
  const page = printed ?? untreedPage(loaded, data.catalogueId, data.entryId)
  const placedContext = rosterDatasheetContext(loaded, data, roster)
  const placed = placedContext ? { ...placedContext, ...context } : undefined
  const shown = (sheet: Datasheet) =>
    placed
      ? withVsListGrants(
          loaded,
          data.catalogueId,
          placed,
          withVsShownCharacteristics(loaded, data.catalogueId, placed, sheet),
          read.carriers,
        )
      : sheet
  // Its tree alone under the list's Detachments, which the old keys need, as cheaper to walk than its tree in the list.
  const tree = placedContext?.selections[placedContext.unitSelectionIndex]
  const alertKeys = catalogueAlertKeys(
    loaded,
    data.catalogueId,
    data.entryId,
    tree && { selections: [...roster.detachments, tree], unitSelectionIndex: roster.detachments.length },
  )
  const granted = (sheet: Datasheet) =>
    alertKeys(
      shown({
        ...withDetachmentGrants(loaded, data.catalogueId, context, sheet),
        ...(page ? { slug: page.slug, referenceRoute: page.referenceRoute } : {}),
      }),
    )
  const selected = granted(read.selected)
  return {
    // Placed on its lines before the shown sheet split them, as for a Shas'ui with one Shield Drone and a Shas'vre with two.
    carriers: vsCarriersOnShownLines(read.carriers, selected.profiles),
    ...fieldedSheets(loaded, data, roster, { selected, available: granted(read.available) }),
  }
}

/** The page a book prints for a datasheet no catalogue tree defines, from VS Data alone (`ownReferenceRoute`); none where it prints none. */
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

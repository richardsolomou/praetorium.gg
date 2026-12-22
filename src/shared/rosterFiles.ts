import { countBy, groupBy, remember } from '../core/collections'
import { version } from '../../package.json'
import { admitsHost, referenceAttachmentOf, type Attachment, type HostRole } from '../core/attach'
import { vsDecidesUnitHost } from './vsAttachmentView'
import { attachmentRows } from '../core/attachmentRows'
import { fromBattleBaseText, isPraetoriumFamilyText } from '../core/battlebase'
import { type Definition, type Modifier, nameOf, resolve } from '../core/catalogue'
import { childrenOf, eachDefinition, isRosterToggle, maximumCount, modelProfileOf } from '../core/definitions'
import { detachmentNameVariants } from '../core/detachmentName'
import { ENHANCEMENT_COST, type Selection } from '../core/evaluate'
import { fromNewRecruitText } from '../core/newRecruit'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind, normalizedNameVariants, withoutFactionPrefix } from '../core/name'
import type { OptionalRuleId } from '../core/battleFormat'
import {
  fromListForgeText,
  fromListForgeShortText,
  fromListForgeSimpleText,
  fromListForgeWtcText,
  listForgeSimpleBaseNames,
} from '../core/listForge'
import { fromFortyKAppText } from '../core/fortyKApp'
import { fromWarmindText } from '../core/warmind'
import { fromWarOrganText } from '../core/warOrgan'
import { fromIronbuiltText } from '../core/ironbuilt'
import { fromWarscribeText } from '../core/warscribe'
import { fromNewRecruitMarkdown } from '../core/newRecruitMarkdown'
import { fromWtcText } from '../core/wtcText'
import { fromMiniHeadquartersText } from '../core/miniHeadquarters'
import { fromSectionedListText } from '../core/sectionedList'
import { fromPlainListText } from '../core/plainList'
import type { RosterSource } from '../core/savedRoster'
import { defaultSelection } from '../core/expand'
import { buildUnit } from '../core/roster'
import { builtPickSelections } from '../core/rosterSelections'
import { modelCountOf } from '../core/unitSize'
import { at as selectionAt } from '../core/selection'
import { hasWarlordToggle, unitChoices, unitToggles, type UnitToggle } from '../core/unitChoices'
import { wargearOf } from '../core/wargear'
import { wargearKey } from '../core/wargearNames'
import { textNickname, textNote, type TextRoster, type TextRosterUnit } from '../core/textRoster'
import { nicknamedUnit } from '../core/unitNotes'
import { battleScribeRosterFile } from './battleScribeRoster'
import { type ListTextRoster, readableWargear, sectionOf, toListText } from '../core/listText'
import type { UnitGroup } from '../core/unitGroups'
import {
  allowsPointsBudget,
  battleSizeTitle,
  customPointsBudget,
  GAME_SIZES,
  isGameSize,
  pointsBudgetError,
  type Roster,
  ROSTER_NAME_MAX_LENGTH,
} from '../core/battle'
import { kindLinesSchema } from '../core/commands'
import type { SealedTextFacts } from '../core/rosterSnapshot'
import { bookNameIn, catalogueFactionName, factionDisplayName, vsFactionOf } from './factionNames'
import { englishNames, NO_TRANSLATIONS, translationsOf, type CatalogueTranslations } from './catalogueTranslations'
import { frozenBookNames, frozenNames, NO_IMPORT_NAMES, type ImportNames } from './importNames'
import { inBook, isVsOnlyEntry, pointsAppBuild } from './vsDataPoints'
import { nonMatchedPlayKindIn } from './catalogueUnit'
import {
  appSpellingsOf,
  datasheetName,
  type FrozenDatasheetNames,
  vsDatasheetName,
  vsDetachmentName,
  vsEnhancementName,
  vsFactionName,
  vsWargearNames,
} from './vsDataNames'
import {
  attachmentReason,
  normalized,
  type UnmatchedName,
  unmatchedDatasheetReason,
  unmatchedDetachmentReason,
  NO_REMOVALS,
  type RemovedNames,
  unmatchedFactionReason,
  type UnplacedChoice,
  unplacedChoiceReason,
  squadSizeReason,
  DROPPED_REASON,
  WARLORD_REASON,
  factionOfDatasheets,
  chapterOfDatasheets,
  enhancementDetachment,
  type ImportReach,
  vsEnhancementOption,
} from './importMismatch'
import { DISPOSITIONS, type LoadedCatalogue } from './catalogueIndex'
import { ARTICLE, SPELLINGS } from './wargearSpellings'
import { type ImportFallback, type ImportVsMaps, vsFixedWargearNames, withImportedVsPicks } from './importedVsPicks'
import {
  type BsDataNames,
  printedWargearNote,
  upgradeName,
  vsArmyWargearNamed,
  vsCharacterOf,
  vsNamesOf,
  vsPrintReading,
  vsTextPick,
  vsTextPickLeavingOut,
} from './importedVsText'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { SAVED_CHOICE_UNAVAILABLE, vsDataEnhancementOptions } from './vsDataLegality'
import { keywordsIn } from './catalogue'
import { withoutUpgrade } from './mfm'
import { rosterDetachments } from './rosterDetachments'
import { importRosterSchema, type ExportRosterInput, type ImportRosterInput } from '../contracts/schemas'
import {
  calculateRosterExportPrice,
  calculateRosterPrice,
  rosterAttachmentErrors,
  SAVED_DATASHEET_UNAVAILABLE,
  unavailablePriceSelections,
} from './pricing'
import { alliedSource, frozenBookDatasheets, holdsNoBsdataBooks, vsDataRefused, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { isVsUnoffered, vsArmyOf } from './vsDataPicks'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsUnderMinimum } from '../core/vsDataRoster'
import type { LoadedRules } from './rules'
import type { RosterExchange } from '../core/rosterExchange'
import type { RosterPick, VsPick } from '../core/roster'

type DetachmentOption = LoadedCatalogue['detachments'] extends ReadonlyMap<string, { options: readonly (infer Option)[] }> ? Option : never
const reaches = new WeakMap<LoadedCatalogue, ImportReach<DetachmentOption>>()

/**
 * What import reasons and faction inference read of a loaded rules version: the datasheets each book reaches, every entry
 * beneath them, and names for where the rules carry no frozen names: an entry's from its definition, a book's from the
 * loaded books (`bookNameIn`).
 */
export const importReachOf = (loaded: LoadedCatalogue): ImportReach<DetachmentOption> =>
  remember(reaches, loaded, () => {
    const vs = holdsNoBsdataBooks(loaded) ? vsReach(loaded) : undefined
    return {
      ...(loaded.edition ? { edition: loaded.edition } : {}),
      factions: loaded.factions,
      detachments: loaded.detachments,
      ...(loaded.vsRoster ? { vsRoster: loaded.vsRoster } : {}),
      datasheets: vs?.datasheets ?? loaded.index.datasheets,
      entriesOf: (catalogueId) => {
        if (vs) return [...(vs.datasheets.get(catalogueId) ?? [])]
        const ids: string[] = []
        eachDefinition(loaded.index.datasheets.get(catalogueId) ?? [], loaded.index, (definition) => ids.push(definition.id))
        return ids
      },
      catalogueName: (id) => {
        const definition = loaded.index.definitions.get(id)
        return definition ? nameOf(definition, loaded.index.definitions) : (vs?.names.get(id) ?? bookNameIn(loaded, id))
      },
    }
  })

/**
 * Where no BSData books are loaded, each book reaches the units VS Data offers in it, allies included, as a chapter's
 * Deathwatch Terminator Squad is among the catalogue's datasheets: a list stating Space Marines whose Roboute Guilliman
 * only Ultramarines offers still reads as Ultramarines.
 */
function vsReach(loaded: LoadedCatalogue) {
  const datasheets = new Map<string, string[]>()
  const names = new Map<string, string>()
  for (const { id: catalogueId } of loaded.factions) {
    const offered = vsOnlyUnitsIn(loaded, catalogueId)
    datasheets.set(
      catalogueId,
      offered.map(({ entryId }) => entryId),
    )
    for (const { entryId, unit } of offered) if (!names.has(entryId)) names.set(entryId, unit.name)
  }
  return { datasheets, names }
}

/** Which tool or layout wrote an imported text, as `roster_imported` and `roster_import_failed` report it. */
export type RosterTextFormat =
  | 'praetorium'
  | 'newrecruit'
  | 'battlebase'
  | 'roster-file'
  | 'listforge'
  | 'listforge-simple'
  | 'listforge-wtc'
  | 'warorgan'
  | 'warmind'
  | 'ironbuilt'
  | 'warscribe'
  | 'wtc'
  | '40k-app'
  | 'miniheadquarters'
  | 'sectioned-list'
  | 'plain-list'

// One import reads its text several times: for its format, its faction, its units' faction, and to match it.
let lastRead: { file: string; found: ReturnType<typeof readImport> } | undefined

function parsedImport(file: string) {
  if (lastRead?.file !== file) lastRead = { file, found: spelledBy(readImport(file)) }
  return lastRead.found
}

/**
 * A list whose footer gives the official app's data version, as the app's and Warscribe's do, or that Praetorium wrote,
 * as spelled in the app's names; one NewRecruit wrote as spelled in BSData's.
 */
function spelledBy(found: ReturnType<typeof readImport>) {
  if (found && (found.parsed.dataVersion !== undefined || found.format === 'praetorium'))
    return { ...found, parsed: { ...found.parsed, spelling: 'app' as const } }
  if (found?.format === 'newrecruit') return { ...found, parsed: { ...found.parsed, spelling: 'newrecruit' as const } }
  return found
}

/**
 * Matching a name against the catalogue takes time that grows with the square of its length, and a name is as long as
 * its line. The longest line among five thousand published lists is 1,112 characters.
 */
const MAX_LIST_LINE = 2_000

function readImport(file: string): { parsed: TextRoster; format: RosterTextFormat } | null {
  if (file.split('\n').some((line) => line.length > MAX_LIST_LINE)) return null
  // Praetorium's copy in the official app's layout is read by that layout's reader alone: New Recruit's would take its
  // army block and find no units under it.
  if (isPraetoriumFamilyText(file)) {
    const own = fromBattleBaseText(file)
    return own && { parsed: own, format: 'praetorium' }
  }
  const praetorium = /Exported with Praetorium\.gg/i.test(file)
  const newRecruit = fromNewRecruitText(file)
  if (newRecruit && (newRecruit.units.length || praetorium)) return { parsed: newRecruit, format: praetorium ? 'praetorium' : 'newrecruit' }
  const markdown = fromNewRecruitMarkdown(file)
  if (markdown) return { parsed: markdown, format: 'newrecruit' }
  // Warscribe writes the WTC and official-app layouts too, so it is told apart by its footer first.
  const warscribe = fromWarscribeText(file)
  if (warscribe) return { parsed: warscribe, format: 'warscribe' }
  // New Recruit also writes the WTC header over the official app's unit layout.
  const wtc = fromWtcText(file)
  if (wtc) return { parsed: wtc, format: newRecruit ? 'newrecruit' : 'wtc' }
  if (newRecruit) return { parsed: newRecruit, format: 'newrecruit' }
  const warmind = fromWarmindText(file)
  if (warmind) return { parsed: warmind, format: 'warmind' }
  // Short text has no bullets, so it is read before the detailed export, which would take its lines for unit names.
  const listForgeShort = fromListForgeShortText(file)
  if (listForgeShort) return { parsed: listForgeShort, format: 'listforge' }
  const listForge = fromListForgeText(file)
  if (listForge) return { parsed: listForge, format: 'listforge' }
  const ironbuilt = fromIronbuiltText(file)
  if (ironbuilt) return { parsed: ironbuilt, format: 'ironbuilt' }
  const listForgeWtc = fromListForgeWtcText(file)
  if (listForgeWtc) return { parsed: listForgeWtc, format: 'listforge-wtc' }
  const warOrgan = fromWarOrganText(file)
  if (warOrgan) return { parsed: warOrgan, format: 'warorgan' }
  const fortyKApp = fromFortyKAppText(file)
  if (fortyKApp) return { parsed: fortyKApp, format: '40k-app' }
  const miniHeadquarters = fromMiniHeadquartersText(file)
  if (miniHeadquarters) return { parsed: miniHeadquarters, format: 'miniheadquarters' }
  const sectioned = fromSectionedListText(file)
  if (sectioned) return { parsed: sectioned, format: 'sectioned-list' }
  const listForgeSimple = fromListForgeSimpleText(file)
  if (listForgeSimple) return { parsed: listForgeSimple, format: 'listforge-simple' }
  const battleBase = fromBattleBaseText(file, { setupOptional: true })
  if (battleBase)
    return {
      parsed: battleBase,
      format: praetorium ? 'praetorium' : /Exported with BattleBase/i.test(file) ? 'battlebase' : 'roster-file',
    }
  // Last, as it reads only what every export reader left: a list typed by hand under the app's section headings.
  const plain = fromPlainListText(file)
  if (plain) return { parsed: plain, format: 'plain-list' }
  return null
}

/** The roster origin a format saves as; formats without one of their own save as a roster file. */
const savedSource = (format: RosterTextFormat): RosterSource =>
  format === 'praetorium' || format === 'newrecruit' || format === 'battlebase' ? format : 'roster-file'

/** The points total an import printed, or null when it printed none or one too long to read as a number. */
export const importedReportedPoints = ({ reportedPoints }: { reportedPoints: number | null }) =>
  reportedPoints !== null && Number.isFinite(reportedPoints) ? reportedPoints : null

/** Whether an import printed a points total and Praetorium priced the list at a different one. */
export function importPointsMismatch(imported: { reportedPoints: number | null; currentPoints: number | null }) {
  const reported = importedReportedPoints(imported)
  return reported !== null && imported.currentPoints !== null && reported !== imported.currentPoints
}

/** The format of a pasted text, or `unrecognized` when no importer reads it. */
export function importRosterFormat(file: string): RosterTextFormat | 'unrecognized' {
  return parsedImport(file)?.format ?? 'unrecognized'
}

export function importRosterFaction(file: string) {
  return parsedImport(file)?.parsed.faction ?? null
}

/** The faction a text's units belong to, for a text whose stated faction no book answers to, as one translated by the official app. */
export function importRosterUnitFaction(
  file: string,
  loaded: LoadedCatalogue,
  names: ImportNames = NO_IMPORT_NAMES,
  translations: CatalogueTranslations = NO_TRANSLATIONS,
) {
  const parsed = parsedImport(file)?.parsed
  return parsed ? unitFaction(parsed, loaded, { ...NO_IMPORT_NAMES, ...names }, translations) : null
}

/** Each name a unit can answer to: as written, and in English where a list typed in another language names it as the official app translates it. */
const unitCandidates = (names: readonly string[], translations: CatalogueTranslations) =>
  names.map((name) => [name, ...englishNames(name, translations)])

const unitFaction = (parsed: TextRoster, loaded: LoadedCatalogue, names: ImportNames, translations: CatalogueTranslations) => {
  const units = parsed.units.map((unit) => unit.name)
  const id =
    factionOfDatasheets(unitCandidates(units, translations), importReachOf(loaded), names) ??
    (parsed.defaultLoadouts
      ? factionOfDatasheets(
          unitCandidates(
            units.map((name) => listForgeSimpleBaseNames(name)[0] ?? name),
            translations,
          ),
          importReachOf(loaded),
          names,
        )
      : null)
  return loaded.factions.find((faction) => faction.id === id) ?? null
}

/** The rules version an earlier Praetorium export says a list was built under, on a line of its own. */
export function importRosterCatalogueId(file: string) {
  return /^Ruleset: ((?:[a-z0-9-]{1,20}~)?[^\s~]{1,40})$/m.exec(file.replaceAll('\r', ''))?.[1] ?? null
}

/** What a text's faction is matched against: a book's frozen BSData names, and the VS Data faction it plays where it has one. */
export type ImportFactionNames = { bookNames: readonly string[]; vsFaction?: { name: string } | null }

/**
 * Whether a text's faction names this book: any name of the VS Data faction it plays, as "Heretic Astartes" and "Chaos Space
 * Marines", or a translation of one, read from the whole text or its last part, as New Recruit prints "Chaos - Chaos Space
 * Marines". The catalogue's own name, which New Recruit prints and the community translates, and a keyword it stands for,
 * still read too, as does a book whose VS Data faction is its parent's, as an earlier rules version's Salamanders book.
 */
export function matchesImportFaction(stated: string, book: ImportFactionNames, translations: CatalogueTranslations = NO_TRANSLATIONS) {
  if (book.bookNames.some((name) => matchesBookName(stated, name, translations))) return true
  if (!book.vsFaction) return false
  const wanted = new Set([stated, stated.split(' - ').at(-1)!].map(unaccented))
  // A faction's names are grouped together in the translations, and the community's translate each of them.
  return translationsOf(book.vsFaction.name, translations)
    .flatMap((name) => translationsOf(name, translations))
    .some((name) => wanted.has(unaccented(name)))
}

function matchesBookName(stated: string, name: string, translations: CatalogueTranslations) {
  const wanted = new Set([stated, catalogueFactionName(stated)].map(unaccented))
  const leaf = name.split(' - ').at(-1) ?? ''
  return [...translationsOf(name, translations), ...translationsOf(leaf, translations)].some((candidate) =>
    [candidate, candidate.split(' - ').at(-1) ?? ''].some((part) => wanted.has(unaccented(part))),
  )
}

/** Translations spell names with and without accents, as "Tiranidos" for "Tiránidos". */
const unaccented = (value: string) => normalized(value).normalize('NFD').replace(/\p{M}/gu, '')

export const UNSUPPORTED_ARMY_TEXT = 'it is not a supported army-text export'

/** Hears why each imported pick stays a catalogue pick rather than coming in as a VS pick (`ImportFallback`). */
export type ImportFallbackListener = (entryId: string, fallback: ImportFallback) => void

export function importRosterFile(
  data: ImportRosterInput,
  loaded: LoadedCatalogue | null,
  factionNames?: readonly string[],
  rules: LoadedRules | null = null,
  translations: CatalogueTranslations = NO_TRANSLATIONS,
  removed: RemovedNames = NO_REMOVALS,
  vsMaps?: ImportVsMaps,
  fellBack?: ImportFallbackListener,
) {
  importRosterSchema.parse(data)
  const found = parsedImport(data.file)
  if (found) return importParsedRoster(found.parsed, found.format, loaded, factionNames, rules, translations, removed, vsMaps, fellBack)
  return {
    name: 'Imported list',
    catalogueId: null,
    catalogueName: null,
    detachmentIds: [],
    units: [],
    unknown: [{ name: 'the pasted text', reason: UNSUPPORTED_ARMY_TEXT }],
    unplaced: [],
    source: null,
    format: null,
    reportedPoints: null,
    currentPoints: null,
    sourceUnitCount: 0,
  }
}

/** A list already read into army text matched unit by unit, for a caller that prices it itself. */
export function matchParsedRoster(
  parsed: TextRoster,
  loaded: LoadedCatalogue | null,
  {
    factionNames,
    translations = NO_TRANSLATIONS,
    removed = NO_REMOVALS,
    names = NO_IMPORT_NAMES,
    dataBuild,
    vsMaps,
    officialApp,
  }: {
    factionNames?: readonly string[]
    translations?: CatalogueTranslations
    removed?: RemovedNames
    names?: ImportNames
    dataBuild?: number
    vsMaps?: ImportVsMaps
    officialApp?: boolean
  } = {},
) {
  if (parsed.units.length > 100) throw new Error('An imported roster can contain at most 100 entries.')
  // A device's download from an earlier release can carry fewer of the names.
  return importTextRoster(parsed, loaded, factionNames, {
    translations,
    removed,
    names: { ...NO_IMPORT_NAMES, ...names },
    dataBuild,
    vsMaps,
    officialApp,
  })
}

/**
 * A list already read into army text, from a pasted export or another app's own format, matched and priced. With
 * `vsMaps`, which only the server holds, a unit the builder adds by VS Data comes in as a VS pick.
 */
export function importParsedRoster(
  parsed: TextRoster,
  format: RosterTextFormat,
  loaded: LoadedCatalogue | null,
  factionNames?: readonly string[],
  rules: LoadedRules | null = null,
  translations: CatalogueTranslations = NO_TRANSLATIONS,
  removed: RemovedNames = NO_REMOVALS,
  vsMaps?: ImportVsMaps,
  fellBack?: ImportFallbackListener,
) {
  const { prints, keptSizes, ...result } = matchParsedRoster(parsed, loaded, {
    factionNames,
    translations,
    removed,
    names: rules?.importNames,
    dataBuild: rules?.appDataBuild,
    vsMaps,
    officialApp: format === 'roster-file' && parsed.dataVersion !== undefined,
  })
  // A borrow the list can no longer pay for, or whose battle size offers none, is left out, so the list fields its own.
  let borrow: { borrowedDetachmentId?: string; optionalRules?: OptionalRuleId[] } =
    'borrowedDetachmentId' in result ? { borrowedDetachmentId: result.borrowedDetachmentId, optionalRules: result.optionalRules } : {}
  const price = (units: readonly RosterPick[]) =>
    result.catalogueId
      ? calculateRosterPrice(
          {
            catalogueId: result.catalogueId,
            detachmentIds: result.detachmentIds,
            disposition: 'disposition' in result ? (result.disposition ?? null) : null,
            limit: 'limit' in result ? (result.limit ?? 2000) : 2000,
            ...borrow,
            units: [...units],
          },
          loaded,
          rules,
        )
      : null
  const offered = price(result.units)
  const refusedBorrow = 'borrowedDetachmentId' in result ? (offered?.borrowedError ?? null) : null
  if (refusedBorrow) borrow = {}
  // A const, so `translating` below narrows it for `withImportedVsPicks`.
  const priced = refusedBorrow ? price(result.units) : offered
  const built = priced ? asBuilt(result.units, priced, price, keptSizes) : result.units
  // Each pick that stays a catalogue pick is heard once, with why; a listener that fails can't change what is read.
  const heard = (key: number, fallback: ImportFallback) => {
    try {
      fellBack?.(built[key]?.entryId ?? '', fallback)
    } catch {
      // ignored: see above
    }
  }
  const translating = priced && vsMaps && loaded && result.catalogueId
  if (!translating)
    built.forEach((pick, key) => {
      if (!(pick as { vs?: VsPick }).vs) heard(key, priced ? 'no-vs-data' : 'unbuilt')
    })
  const units: ((typeof built)[number] & { vs?: VsPick })[] = translating
    ? withImportedVsPicks(
        built,
        { catalogueId: result.catalogueId, detachmentIds: result.detachmentIds },
        loaded,
        (entryId, models, choices, context) => buildUnit(entryId, loaded.index, models, choices, context),
        vsMaps,
        priced,
        price,
        keptSizes,
        heard,
      )
    : built
  const final = units === built ? priced : price(units)
  // An export from other app data prints that data's points, so only one from the build the rules version's prices were
  // copied from unchanged is checked. A field manual that amends that build's points, as MFM 1.7 did build 995's, leaves
  // every app export printing older points than the list is priced at.
  const appBuild = pointsAppBuild(loaded?.vsRoster?.construction)
  const pointsCurrent = Boolean(parsed.dataVersion && appBuild && parsed.dataVersion === appBuild)
  // An export from no later app data than the rules read (a BattleBase export's version is a date) whose points are not
  // the rules version's, which the import says beside the two totals.
  const olderPoints =
    parsed.dataVersion && rules?.appDataBuild && parsed.dataVersion <= rules.appDataBuild && !pointsCurrent
      ? { exported: parsed.dataVersion, rulesVersion: loaded?.edition?.name ?? loaded?.servedEdition?.name ?? null }
      : null
  return {
    ...result,
    ...('borrowedDetachmentId' in result ? { borrowedDetachmentId: borrow.borrowedDetachmentId, optionalRules: borrow.optionalRules } : {}),
    ...(refusedBorrow
      ? { unknown: [...result.unknown, { name: `Force Disposition borrowed from ${parsed.borrowedDetachment}`, reason: refusedBorrow }] }
      : {}),
    units,
    unplaced:
      loaded && final && result.catalogueId
        ? withPrintNotes(
            result.unplaced,
            prints,
            units,
            final,
            loaded,
            { catalogueId: result.catalogueId, detachmentIds: result.detachmentIds },
            pointsCurrent,
            keptSizes,
          )
        : result.unplaced,
    source: savedSource(format),
    format,
    reportedPoints: parsed.reportedPoints ?? null,
    currentPoints: final?.points ?? null,
    olderPoints,
    sourceUnitCount: parsed.units.length,
  }
}

/**
 * A text unit as its list prints it, kept beside the pick it came in as for `withPrintNotes`; `read` where its wargear
 * is checked against the print: a list in the app's names prints every piece, and a NewRecruit list, read in BSData's
 * names (`bsData`), the pieces a model takes beyond what it always carries.
 */
type PrintedUnit = { label: string; unit: TextRosterUnit; read?: { bsData?: BsDataNames } }

/**
 * An import's notes with each unit whose wargear came in apart from what its list prints and, where `pointsCurrent`,
 * each whose points did. A size the datasheet no longer fields (`keptSizes`) has no price of its own to check.
 */
function withPrintNotes(
  unplaced: readonly UnplacedChoices[],
  prints: readonly PrintedUnit[],
  picks: readonly RosterPick[],
  priced: NonNullable<ReturnType<typeof calculateRosterPrice>>,
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  pointsCurrent: boolean,
  keptSizes: ReadonlySet<number>,
) {
  const notes = new Map(unplaced.map((entry) => [entry.unit, entry.choices]))
  const built = new Map(priced.units.map((unit) => [unit.key, unit]))
  // A later copy of a datasheet, or an Enhancement two detachments offer at different costs, costs more on one copy than
  // another, and the app's print need not order the copies as it counted them; so a datasheet's copies are checked by
  // their total, and not at all where one of them prints or prices no points.
  const totals = new Map<string, { printed: number; current: number; copies: number }>()
  for (const [key, pick] of picks.entries()) {
    const total = totals.get(pick.entryId) ?? { printed: 0, current: 0, copies: 0 }
    totals.set(pick.entryId, {
      printed: total.printed + (prints[key]?.unit.points ?? Number.NaN),
      current: total.current + (keptSizes.has(key) ? Number.NaN : (built.get(key)?.points ?? Number.NaN)),
      copies: total.copies + 1,
    })
  }
  const unchecked = (entryId: string) => {
    const total = totals.get(entryId)!
    return Number.isNaN(total.printed + total.current) || (total.copies > 1 && total.printed === total.current)
  }
  for (const [key, pick] of picks.entries()) {
    const unit = built.get(key)
    const print = prints[key]
    if (!unit || !print) continue
    const { points } = print.unit
    const found = [
      print.read ? printedWargearNote(loaded, list, print.unit, pick, print.read.bsData, holdsNoBsdataBooks(loaded)) : undefined,
      pointsCurrent && points !== undefined && points !== unit.points && !unchecked(pick.entryId)
        ? { name: `${points} points`, reason: `it came in at ${unit.points} points` }
        : undefined,
    ].filter((choice) => choice !== undefined)
    if (found.length) notes.set(print.label, [...(notes.get(print.label) ?? []), ...found])
  }
  return [...notes].map(([unit, choices]) => ({ unit, choices }))
}

type PricedUnits = {
  units: readonly {
    key: number
    size: { models: number }
    points: number
    wargear: unknown
    choices: Parameters<typeof builtPickSelections>[1]['choices']
  }[]
}

const buildShape = (priced: PricedUnits) =>
  JSON.stringify(
    priced.units.map((unit) => [
      unit.key,
      unit.size.models,
      unit.points,
      unit.wargear,
      unit.choices.map((choice) => [choice.key, choice.options]),
    ]),
  )

/**
 * An import's picks saved as they build, so the list check never reads a size or count the matcher settled differently
 * as a data change; a size the list printed (`keptSizes`, by pick) stays for the check to refuse. Selections are
 * rewritten only when the rewrite builds the same units.
 */
function asBuilt<T extends RosterPick>(
  picks: readonly T[],
  priced: PricedUnits,
  price: (units: readonly RosterPick[]) => PricedUnits | null,
  keptSizes: ReadonlySet<number>,
): T[] {
  const built = new Map(priced.units.map((unit) => [unit.key, unit]))
  const sized = picks.map((pick, key) => {
    const unit = built.get(key)
    return unit && !keptSizes.has(key) && pick.models !== unit.size.models ? { ...pick, models: unit.size.models } : pick
  })
  const selected = sized.map((pick, key) => {
    const unit = built.get(key)
    return unit ? builtPickSelections(pick, unit) : pick
  })
  if (selected.every((pick, key) => pick === sized[key])) return sized
  const rebuilt = price(selected)
  return rebuilt && buildShape(rebuilt) === buildShape(priced) ? selected : sized
}

/**
 * An exchange code's roster, checked against the rules version it names.
 *
 * Detachments that version no longer offers are left out with a reason. Every entry is kept, one it cannot build too,
 * which the review names to replace; only an attachment to a position outside the list is dropped, with a reason.
 */
export function importRosterExchange(exchange: RosterExchange, loaded: LoadedCatalogue, rules: LoadedRules | null, factionName: string) {
  const unknown: UnmatchedName[] = []
  const offered = new Set((loaded.detachments.get(exchange.catalogueId)?.options ?? []).map((option) => option.id))
  const detachmentIds = exchange.detachmentIds.filter((id) => {
    if (offered.has(id)) return true
    unknown.push({ name: `Detachment ${id}`, reason: 'this rules version no longer offers it' })
    return false
  })
  const roster = { ...exchange, detachmentIds, units: exchange.picks }
  const name = (pick: RosterPick, at: number) =>
    loaded.index.definitions.has(pick.entryId)
      ? `${datasheetName(loaded, exchange.catalogueId, pick.entryId) ?? pick.entryId} (entry ${at + 1})`
      : `Entry ${at + 1}`
  // Every entry is kept, as one the rules version cannot build too: the list reports it as unavailable, by its saved name
  // and at its VS Data price, rather than the import quietly dropping it and what it pays for.
  const unplaced: UnplacedChoices[] = []
  const units = exchange.picks.map((pick, at) => {
    const { attachedTo, ...rest } = pick
    if (attachedTo === undefined || exchange.picks[attachedTo]) return pick
    unplaced.push({
      unit: name(pick, at),
      choices: [{ name: `Attached to entry ${attachedTo + 1}`, reason: 'that entry is not in the list' }],
    })
    return rest
  })
  const priced = calculateRosterPrice({ ...roster, units }, loaded, rules)
  // A kept entry the rules version cannot build is said in the review, by the name the list reports it under, so the
  // import never reads as matching in full while it holds a unit to replace: an unavailable datasheet, or one the code
  // carries a kept record of (`servedFrozenPick`), which reads as a unit to reselect. Each error also names picks that
  // still build, as a datasheet no longer offered to lists or a choice to reselect; those import as they always did, so
  // only unbuilt picks are said.
  const built = new Set(priced?.units.map((unit) => unit.key) ?? [])
  // Each is kept but not matched, so the review counts it apart from the entries that matched.
  let toReplace = 0
  for (const error of priced?.errors ?? []) {
    if (error.message !== SAVED_DATASHEET_UNAVAILABLE && error.message !== SAVED_CHOICE_UNAVAILABLE) continue
    const picks: readonly number[] = ('picks' in error && Array.isArray(error.picks) && error.picks) || []
    for (const at of picks) {
      if (built.has(at)) continue
      toReplace += 1
      unplaced.push({
        unit: `${error.entryName} (entry ${at + 1})`,
        choices: [{ name: 'its datasheet', reason: 'this rules version cannot build it, so it is kept as an unavailable unit to replace' }],
      })
    }
  }
  return {
    name: exchange.name,
    catalogueId: exchange.catalogueId,
    catalogueName: factionName,
    detachmentIds,
    disposition: exchange.disposition,
    borrowedDetachmentId: exchange.borrowedDetachmentId,
    limit: exchange.limit,
    pointsBudget: exchange.pointsBudget ?? null,
    waivedRules: exchange.waivedRules,
    optionalRules: exchange.optionalRules,
    units,
    /** How many of `units` were kept only to be replaced, as the rules version cannot build them. */
    toReplace,
    unknown,
    unplaced,
    source: 'praetorium' as const,
    format: 'praetorium' as const,
    reportedPoints: exchange.points,
    currentPoints: priced?.points ?? null,
    sourceUnitCount: exchange.picks.length,
  }
}

/** Choices a list states that its unit could not be given, named back per unit with why. */
type UnplacedChoices = { unit: string; choices: UnplacedChoice[] }

const slug = (value: string) =>
  normalized(value)
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

type Spellings = {
  translations: CatalogueTranslations
  removed: RemovedNames
  names: ImportNames
  dataBuild?: number
  /** Reads wargear in the official app's spellings before the catalogue's, for a list the app's names spell. */
  appFirst?: boolean
  /** The frozen maps, which only the server holds, that read a list spelled in BSData's names straight into VS Data. */
  vsMaps?: ImportVsMaps
  /** The official app's own export, which names the models of any unit of more than one. */
  officialApp?: boolean
}

/**
 * Where each unit of a group that does not say which is its bodyguard goes: to the one other unit it can join, or of
 * several, the one that joins nothing itself, as an Ogryn Bodyguard joins its Command Squad while the squad leads its
 * regiment's troops. A unit that can join none joins the group's one bodyguard, and legality then judges it.
 */
/**
 * The largest set of `links` that `admitted` accepts together, the earliest links first among sets of one size, so an
 * import keeps the same links each time. A group larger than any list fields is judged whole, then link by link.
 */
export function largestAdmitted<T>(links: readonly T[], admitted: (chosen: readonly T[]) => boolean): readonly T[] {
  if (links.length > 6) {
    if (admitted(links)) return links
    // One pass in import order, then the links it skipped once more beside those it kept, as a link that needs a later one.
    const kept: T[] = []
    const skipped: T[] = []
    for (const candidate of links) (admitted([...kept, candidate]) ? kept : skipped).push(candidate)
    for (const candidate of skipped) if (admitted([...kept, candidate])) kept.push(candidate)
    return links.filter((candidate) => kept.includes(candidate))
  }
  // Each size from the whole group down, its sets in import order: the first admitted set of the largest size wins.
  const choose = (from: number, size: number): T[][] =>
    size === 0 ? [[]] : links.slice(from).flatMap((first, at) => choose(from + at + 1, size - 1).map((rest) => [first, ...rest]))
  for (let size = links.length; size > 0; size -= 1) {
    const found = choose(0, size).find(admitted)
    if (found) return found
  }
  return []
}

/** Each unit's one host in a group, where it has one (`groupHostCandidates`). */
export function groupHosts<T>(members: readonly T[], joins: (member: T, host: T) => boolean): Map<T, T> {
  return new Map(
    [...groupHostCandidates(members, joins)].flatMap(([member, hosts]) => (hosts.length === 1 ? [[member, hosts[0]!] as const] : [])),
  )
}

/**
 * The units each unit of a group can join: the one it can join, or among several those nothing else takes it to, or else
 * them all, which the list's own check then picks between, as a Champion of Titan beside a Strike Squad and a Paladin
 * Squad; a unit that can join none, the group's one bodyguard, where its units with one host reach one.
 */
export function groupHostCandidates<T>(members: readonly T[], joins: (member: T, host: T) => boolean): Map<T, readonly T[]> {
  const candidates = new Map(members.map((member) => [member, members.filter((host) => host !== member && joins(member, host))]))
  const roots = members.filter((member) => !candidates.get(member)!.length)
  const hosts = new Map<T, readonly T[]>()
  for (const [member, found] of candidates) {
    if (!found.length) continue
    const amongRoots = found.filter((candidate) => roots.includes(candidate))
    hosts.set(member, found.length === 1 ? found : amongRoots.length ? amongRoots : found)
  }
  const single = (member: T) => {
    const found = hosts.get(member)
    return found?.length === 1 ? found[0] : undefined
  }
  const rootOf = (member: T) => {
    const seen = new Set<T>()
    let at = member
    for (let next = single(at); next !== undefined; next = single(at)) {
      if (seen.has(at)) return undefined
      seen.add(at)
      at = next
    }
    return at
  }
  const reached = new Set([...hosts.keys()].filter((member) => single(member) !== undefined).map(rootOf))
  // Two units that each join only the other leave the group as it was written.
  if (reached.has(undefined)) return new Map()
  const bodyguard = reached.size === 1 ? [...reached][0] : undefined
  if (bodyguard !== undefined) for (const root of roots) if (root !== bodyguard) hosts.set(root, [bodyguard])
  return hosts
}

function importTextRoster(
  parsed: TextRoster,
  loaded: LoadedCatalogue | null,
  offeredNames: readonly string[] | undefined,
  spellings: Spellings,
) {
  const { translations, removed, names: appNames } = spellings
  // Builders allow longer titles than a saved roster keeps.
  const title = parsed.name.slice(0, ROSTER_NAME_MAX_LENGTH)
  const bookNames = (book: LoadedCatalogue['factions'][number]) => frozenBookNames(appNames.bookNames, book.id, () => [book.name])
  const factionNames = offeredNames ?? loaded?.factions.flatMap((book) => bookNames(book).slice(-1)) ?? []
  const stated = loaded?.factions.find((candidate) =>
    matchesImportFaction(parsed.faction, { bookNames: bookNames(candidate), vsFaction: vsFactionOf(loaded, candidate.id) }, translations),
  )
  // A list can state a chapter's parent faction, whose units then name the chapter.
  const names = unitCandidates(
    parsed.units.map((unit) => unit.name),
    translations,
  )
  const chapterId = loaded && stated ? chapterOfDatasheets(names, stated.id, importReachOf(loaded), appNames) : null
  const faction =
    loaded &&
    (loaded.factions.find((candidate) => candidate.id === chapterId) ?? stated ?? unitFaction(parsed, loaded, appNames, translations))
  if (!loaded || !faction) {
    return {
      name: title,
      catalogueId: null,
      catalogueName: parsed.faction,
      detachmentIds: [],
      units: [],
      // A list typed by hand can name no faction, leaving its units to say which army it is.
      unknown: [{ name: parsed.faction || 'Unnamed faction', reason: unmatchedFactionReason(parsed.faction, factionNames) }],
      unplaced: [],
      prints: [],
      keptSizes: new Set<number>(),
    }
  }

  const offered = loaded.detachments.get(faction.id)?.options ?? []
  // A list cut down to its units can keep its detachment's name on a line of its own above them.
  const unread = parsed.unread ?? []
  const namedDetachment = parsed.detachment
    ? undefined
    : unread.find((line) => detachmentsNamed(line, offered, translations, appNames, loaded).length)
  const detachmentName = parsed.detachment ?? namedDetachment
  const whole = detachmentName ? detachmentsNamed(detachmentName, offered, translations, appNames, loaded) : []
  // Where one of several detachments is unknown, the others still count, so their enhancements stay. The last two are
  // joined by a word, "and" or a translation of it, that a detachment's own name can also hold, so a part splits at the
  // word only where one side is a known detachment.
  const known = (name: string) => detachmentsNamed(name, offered, translations, appNames, loaded).length > 0
  const joined = (part: string) => {
    const words = part.split(' ')
    for (let at = 1; at < words.length - 1; at++) {
      const sides = [words.slice(0, at).join(' '), words.slice(at + 1).join(' ')]
      if (sides.some(known)) return sides
    }
    return [part]
  }
  const parts = whole.length || !detachmentName ? [] : detachmentName.split(/,\s+/).flatMap((part) => (known(part) ? [part] : joined(part)))
  // A list that names no detachment, as a New Recruit export without its header, still took the ones its enhancements belong to.
  const enhancementDetachments = () => [
    ...new Set(
      parsed.units.flatMap((unit) =>
        unit.selections.flatMap((selection) => {
          const [, name] = selection.name.match(/^Enhancements?:\s*(.+)$/i) ?? []
          return enhancementDetachment(upgradeName(name ?? '').trim(), importReachOf(loaded), faction.id, appNames) ?? []
        }),
      ),
    ),
  ]
  const detachments = whole.length
    ? whole
    : detachmentName
      ? parts.flatMap((part) => detachmentsNamed(part, offered, translations, appNames, loaded))
      : enhancementDetachments()
  const unknown: UnmatchedName[] = parts
    .filter((part) => !known(part))
    .map((part) => ({ name: part, reason: unmatchedDetachmentReason(part, faction.id, importReachOf(loaded), appNames, removed) }))
  for (const line of unread)
    if (line !== namedDetachment) unknown.push({ name: line, reason: 'this line is not understood by the text importer' })
  const detachmentIds = detachments.map((detachment) => detachment.id)
  const detachmentSelections = rosterDetachments(loaded, faction.id, detachmentIds).selections
  const sourceToImported = new Map<number, number>()
  const keptSizes = new Set<number>()
  const unplaced = new Map<number, Map<string, string>>()
  const prints: PrintedUnit[] = []
  const label = (unit: TextRosterUnit, at: number) =>
    parsed.units.filter((other) => normalized(other.name) === normalized(unit.name)).length > 1
      ? `${unit.name} (entry ${at + 1})`
      : unit.name
  // A datasheet answers to every name BSData gave it, which New Recruit prints, as frozen; the official app's names are read
  // through VS Data below.
  // Once the catalogue is gone, every unit is one no BSData datasheet stands for, read by its VS Data name; a catalogue with
  // BSData books reads only its own datasheets, as it always has.
  const vsOnlyNames = new Map(
    holdsNoBsdataBooks(loaded) ? vsOnlyUnitsIn(loaded, faction.id).map(({ entryId, unit }) => [entryId, vsUnitName(unit)]) : [],
  )
  // A datasheet the book offered that VS Data no longer builds at all, as one it retires, is still the book's: once the
  // catalogue is gone it answers only to its frozen names, after every unit the picker offers, and comes in unbuilt by its
  // saved entry ID, so the list reports it as a datasheet no longer available rather than dropping it. So does one the
  // book held but no longer offered, as the retired Tactical Squad (`frozenBookDatasheets`). One VS Data still defines but
  // the picker leaves out, as one it leaves unpriced, stays out as before: a VS read would build it at no points.
  const unbuildable = new Set(
    holdsNoBsdataBooks(loaded)
      ? frozenBookDatasheets(faction.id).filter((id) => !vsOnlyNames.has(id) && !vsUnitIdOf(loaded, faction.id, id))
      : [],
  )
  // Beside BSData books, a unit only VS Data defines that the picker offers the list comes in by its `vs:` entry, read
  // only after every catalogue datasheet had its turn and only on the current rules version the server reads with the
  // frozen maps; a device, which holds none, and an earlier rules version read such a unit as unknown, as before. As in
  // the picker, one VS Data refuses the list's book or Detachments stays out; a Legends or Crucible unit comes in as a
  // catalogue Legends datasheet does, for the list's check to judge.
  const offeredVs =
    !holdsNoBsdataBooks(loaded) && spellings.vsMaps && (!loaded.edition || loaded.edition.default)
      ? (() => {
          const refused = vsDataRefused(loaded, faction.id, detachmentIds)
          return vsOnlyUnitsIn(loaded, faction.id).filter(
            ({ entryId, unit }) => isVsOnlyEntry(entryId) && !refused.has(entryId) && !isVsUnoffered(loaded, unit.id),
          )
        })()
      : []
  const offeredVsNames = new Map(offeredVs.map(({ entryId, unit }) => [entryId, vsUnitName(unit)]))
  /** An allegiance as VS Data names it, as a note says it. */
  const godOf = (allegiance: string | undefined) =>
    (allegiance && vsDefinitionsOf(loaded)?.get('allegiance', allegiance)?.name) ?? allegiance ?? 'its god'
  /** A datasheet's name as a note says it: the catalogue's where it has the datasheet, else as BSData last named it, else VS Data's. */
  const datasheetNameOf = (id: string) => {
    const definition = loaded.index.definitions.get(id)
    return definition
      ? nameOf(definition, loaded.index.definitions)
      : (frozenNames(appNames.datasheetNames, loaded, id, () => []).at(-1) ?? vsOnlyNames.get(id) ?? offeredVsNames.get(id) ?? id)
  }
  const datasheets = [...(loaded.index.datasheets.get(faction.id) ?? []), ...vsOnlyNames.keys(), ...unbuildable].flatMap((id) => {
    const own = () => {
      const definition = loaded.index.definitions.get(id)
      return definition ? [nameOf(definition, loaded.index.definitions)] : vsOnlyNames.has(id) ? [vsOnlyNames.get(id)!] : []
    }
    const frozen = frozenNames(appNames.datasheetNames, loaded, id, own)
    // A unit only VS Data defines, by its `vs:` entry, has no name BSData froze, so it answers to VS Data's.
    return (frozen.length || !isVsOnlyEntry(id) ? frozen : own()).map((name) => ({ id, name: normalized(name) }))
  })
  // A datasheet another app names in the plural, as BattleBase's "Myphitic Blight-haulers", is still the one datasheet it can be;
  // one it names without the catalogue's "[Legends]" mark, as 40k.app's "Whirlwind", is the Legends datasheet.
  // A list can also name it after its faction, as 40k.app's "Chaos Warhound Titan" is a Chaos army's "Warhound Titan".
  const factionWords = new Set(bookNames(faction).flatMap((name) => normalized(name).split(/[\s-]+/)))
  const spelled = (name: string) => name.replaceAll('defence', 'defense')
  // Praetorium's own text names the book each unit comes from: an allied unit's, else the list's own (`ally` null). Its units
  // are looked up in that book alone, so a datasheet of the same name in another book never stands in for one it lacks; any
  // other list's (`ally` undefined) in every book.
  const alliedBooks = new Map<string, string[]>()
  const alliedAs = (id: string) =>
    remember(alliedBooks, id, () => {
      const source = alliedSource(loaded, faction.id, id)
      return source ? [normalized(source), normalized(factionDisplayName(source))] : []
    })
  const inBookOf = (ally: string | null | undefined) => (id: string) =>
    ally === undefined || (ally === null ? !alliedAs(id).length : alliedAs(id).includes(normalized(ally)))
  const pools = new Map<string | null | undefined, typeof datasheets>()
  const poolOf = (ally: string | null | undefined) =>
    remember(pools, ally, () => (ally === undefined ? datasheets : datasheets.filter((datasheet) => inBookOf(ally)(datasheet.id))))
  /**
   * The one offered `vs:` entry a list's name names, with or without its "[Legends]" mark, as a list names a Legends
   * datasheet; else, where the name itself names none, the one its English names name between them. None where the name,
   * or else its English, names several.
   */
  const offeredVsNamed = (name: string, ally?: string | null) => {
    const named = (candidate: string) =>
      offeredVs.flatMap(({ entryId, unit }) =>
        inBookOf(ally)(entryId) && [unit.name, vsUnitName(unit)].some((own) => spelled(normalized(own)) === spelled(candidate))
          ? [entryId]
          : [],
      )
    const direct = named(name)
    const found = direct.length ? direct : [...new Set(englishNames(name, translations).flatMap((english) => named(normalized(english))))]
    return found.length === 1 ? found[0] : undefined
  }
  // A retired datasheet can keep the current one's name, hidden until it moves to Legends, as the 200-point Marneus Calgar does.
  const shownFirst = (matches: typeof datasheets) =>
    matches.find((datasheet) => {
      const definition = loaded.index.definitions.get(datasheet.id)
      return !definition || !resolve(definition, loaded.index).hidden
    }) ?? matches[0]
  const datasheetNamed = (name: string, ally?: string | null): string | undefined => {
    const pool = poolOf(ally)
    const exact =
      shownFirst(pool.filter((datasheet) => spelled(datasheet.name) === spelled(name))) ??
      pool.find((datasheet) => spelled(datasheet.name) === `${spelled(name)} [legends]`)
    const plural = pool.filter((datasheet) => nameVariants(datasheet.name).includes(name))
    // Older official-app data names a squad by its models, as "Witchseekers" for "Witchseeker Squad".
    const squad = pool.filter((datasheet) => nameVariants(datasheet.name.replace(/ (?:squad|sodality)$/, '')).includes(name))
    const found = exact?.id ?? [plural, squad].find((matches) => matches.length === 1)?.[0]!.id
    const [first, ...rest] = name.split(' ')
    return found ?? (rest.length && factionWords.has(first!) ? datasheetNamed(rest.join(' '), ally) : undefined)
  }
  // A list exported in another language names its units in it, as the French "Mékadakka de Gros Mek", in the words the
  // official app prints or the community translations give. Entries sharing a catalogue name, as Wolf Guard Headtakers
  // and their Crusade variant, resolve as that name does.
  const printedIn = new WeakMap<typeof datasheets, Map<string, Set<string>>>()
  const printedDatasheet = (name: string, ally?: string | null) => {
    const pool = poolOf(ally)
    const owns = remember(printedIn, pool, () =>
      pool
        .flatMap((datasheet) =>
          (inBook(appNames.datasheets, faction.id, datasheet.id) ?? []).map((spelling) => [normalized(spelling), datasheet.name] as const),
        )
        .reduce(
          (found, [spelling, own]) => found.set(spelling, (found.get(spelling) ?? new Set()).add(own)),
          new Map<string, Set<string>>(),
        ),
    ).get(name)
    return owns?.size === 1 ? datasheetNamed([...owns][0]!, ally) : undefined
  }
  const namedInAnyLanguage = (name: string, ally?: string | null) =>
    datasheetNamed(name, ally) ??
    printedDatasheet(name, ally) ??
    englishNames(name, translations)
      .map((english) => datasheetNamed(normalized(english), ally))
      .find(Boolean)
  // BSData splits a datasheet the official app offers a choice for, as the app's "Soul Grinder" with "Daemonic Allegiance:
  // Tzeentch" is the "Tzeentch Soul Grinder"; the line that chose it is then no wargear.
  const variantNamed = (unit: TextRosterUnit, ally?: string | null) =>
    unit.selections.flatMap((selection) => {
      const entryId = datasheetNamed(normalized(`${selection.name.replace(/^(?:Enhancements?|Upgrade):\s*/i, '')} ${unit.name}`), ally)
      return entryId ? [{ entryId, unit: { ...unit, selections: unit.selections.filter((other) => other !== selection) } }] : []
    })
  // Some apps print a "Soul Grinder" with no allegiance at all, so the unit still comes in, as the first god's, for the player to check.
  const allegiancesOf = (name: string, ally?: string | null) =>
    CHAOS_GODS.flatMap((god) => datasheetNamed(`${god} ${normalized(name)}`, ally) ?? [])
  const native = parsed.native === true
  // Praetorium's text marks a Legends or Crucible unit, which the catalogue can name without the mark; the datasheet's own
  // record has to carry that mark for the bare name to read as it.
  const markedBare = (name: string, ally?: string | null) => {
    const kind = nonMatchedPlayKind(name)
    const bare = kind ? namedInAnyLanguage(normalized(matchedPlayName(name)), ally) : undefined
    return bare && nonMatchedPlayKindIn(loaded, faction.id, bare) === kind ? bare : undefined
  }
  const units = parsed.units.flatMap((written, sourceIndex): RosterPick[] => {
    // An allegiance the list states apart is read as the line other lists print it on.
    const listed = written.allegiance
      ? { ...written, selections: [...written.selections, { name: written.allegiance, count: 1 }] }
      : written
    const ally = native ? (listed.alliedFaction ?? null) : undefined
    const named =
      namedInAnyLanguage(normalized(listed.name), ally) ??
      (native ? markedBare(listed.name, ally) : undefined) ??
      (parsed.defaultLoadouts
        ? listForgeSimpleBaseNames(listed.name)
            .map((name) => namedInAnyLanguage(normalized(name)))
            .find(Boolean)
        : undefined)
    const variants = named ? [] : variantNamed(listed, ally)
    const gods = named || variants.length ? [] : allegiancesOf(listed.name, ally)
    const offeredEntry = named || variants.length || gods.length ? undefined : offeredVsNamed(normalized(listed.name), ally)
    // A unit reads straight into VS Data where it reads one way: a list spelled in the app's names anywhere, any other
    // through the frozen per-choice map first, as today's reading reads BSData's names before the app's. Only the server
    // holds the map, so a device reads those lists through the catalogue as before.
    const app = parsed.spelling === 'app'
    const bsData = !app && spellings.vsMaps ? { maps: spellings.vsMaps, entryNames: spellings.names.entryNames } : undefined
    const vsOnly = holdsNoBsdataBooks(loaded)
    // With no BSData books nothing else reads a list, so on a device, which holds no map, one spelled in BSData's names
    // reads by VS Data's names and the reviewed spellings, as the app's names do.
    const readsVs = app || Boolean(bsData) || vsOnly
    const list = { catalogueId: faction.id, detachmentIds, officialApp: spellings.officialApp }
    // With no BSData books, a unit whose god the list doesn't name is read as each god's datasheet; the one god under which
    // its printed wargear reads in full is the god it is. Where none or several do, it comes in as the first god's.
    const readGods =
      vsOnly && gods.length > 1
        ? gods.flatMap((godEntry) => {
            const godSplit = joinedSplit(listed, godEntry, loaded.index, vsNamesOf(loaded, faction.id, godEntry))
            const vs = vsTextPick(loaded, list, godEntry, godSplit, bsData, true)
            const full =
              vs &&
              vsPrintReading(loaded, list, godEntry, godSplit, bsData, undefined, { alone: true })?.printsWargear &&
              !printedWargearNote(loaded, list, godSplit, { entryId: godEntry, vs }, bsData, true)
            return full ? [{ entryId: godEntry, vs }] : []
          })
        : []
    const readGod = readGods.length === 1 ? readGods[0]! : undefined
    const guessed = readGod ? undefined : gods[0]
    const { entryId, unit } = named
      ? { entryId: named, unit: listed }
      : variants.length === 1
        ? variants[0]!
        : { entryId: readGod?.entryId ?? guessed ?? offeredEntry ?? null, unit: listed }
    if (!entryId) {
      unknown.push({
        name: label(unit, sourceIndex),
        reason: unmatchedDatasheetReason(unit.name, faction.id, importReachOf(loaded), appNames, removed),
      })
      return []
    }
    sourceToImported.set(sourceIndex, sourceToImported.size)
    const split = joinedSplit(unit, entryId, loaded.index, vsOnly ? vsNamesOf(loaded, faction.id, entryId) : undefined)
    // With no BSData books the catalogue reads nothing, so a unit whose god the list doesn't name is read by VS Data too,
    // as the god its frozen datasheet stands for.
    const vs = readGod?.vs ?? ((!guessed || vsOnly) && readsVs ? vsTextPick(loaded, list, entryId, split, bsData, vsOnly) : undefined)
    prints.push({
      label: label(listed, sourceIndex),
      unit: split,
      ...(guessed ? {} : app ? { read: {} } : parsed.spelling === 'newrecruit' && bsData ? { read: { bsData } } : {}),
    })
    const allegiance = readGod
      ? [{ name: 'Allegiance', reason: `the list names no god; its wargear reads as ${godOf(readGod.vs.allegiance)}` }]
      : guessed
        ? [{ name: 'Allegiance', reason: `the list names no god, so it came in as ${datasheetNameOf(guessed)}` }]
        : []
    const kept = { ...(unit.nickname ? { nickname: unit.nickname } : {}), ...(unit.note ? { note: unit.note } : {}) }
    // With no BSData books, a size or loadout the datasheet no longer takes comes in as the list prints it, noted, for
    // the list check to refuse; a size it no longer fields has no price of its own to check.
    const asPrinted = (pick: VsPick) => {
      const size = vsOnly ? vsSizeRefused(loaded, faction.id, entryId, pick) : []
      if (size.length) keptSizes.add(sourceToImported.get(sourceIndex)!)
      return {
        refused: [...size, ...(vsOnly ? vsLoadoutRefused(loaded, faction.id, entryId, pick) : [])],
        models: size.length ? { models: Object.values(pick.models).reduce((total, n) => total + n, 0) } : {},
      }
    }
    if (vs) {
      const { refused, models } = asPrinted(vs)
      if (allegiance.length || refused.length) note(unplaced, sourceIndex, [...allegiance, ...refused])
      return [{ entryId, catalogueId: faction.id, vs, ...models, ...kept }]
    }
    // With no BSData books, a unit with lines VS Data does not name still reads by the rest, and says what it left out.
    const partly = vsOnly && readsVs && !unbuildable.has(entryId) ? vsTextPickLeavingOut(loaded, list, entryId, split, bsData) : undefined
    if (partly) {
      const where = { reach: importReachOf(loaded), catalogueId: faction.id, detachmentIds, names: appNames, removed }
      // VS Data's reach names its datasheets, not their wargear, so a weapon another of the army's datasheets takes is one
      // this datasheet doesn't offer, as the tree says, not a name nothing answers to.
      const left = partly.leftOut.map((name) => {
        const reason = unplacedChoiceReason(name, where)
        const offeredElsewhere = reason.startsWith('nothing in') && vsArmyWargearNamed(loaded, faction.id, name)
        return { name, reason: offeredElsewhere ? 'this datasheet does not offer it' : reason }
      })
      // A lone line nothing in the catalogue answers to is the player's note, as `textRosterPick` reads one.
      const noteAt = left.findIndex(
        (choice) => normalized(choice.name) === normalized(unit.noteOrWargear ?? '') && choice.reason.startsWith('nothing in'),
      )
      const noted = noteAt < 0 ? kept : { ...kept, note: textNote([unit.noteOrWargear!, ...(kept.note ? [kept.note] : [])]) }
      if (noteAt >= 0) left.splice(noteAt, 1)
      const { refused, models } = asPrinted(partly.vs)
      if (allegiance.length || left.length || refused.length) note(unplaced, sourceIndex, [...allegiance, ...left, ...refused])
      return [{ entryId, catalogueId: faction.id, vs: partly.vs, ...models, ...noted }]
    }
    // With no BSData books, a unit VS Data can't read has nothing else to read it: it comes in unbuilt, for the player to add
    // again, and says so; so does an offered `vs:` entry, which no catalogue tree reads.
    if (vsOnly || isVsOnlyEntry(entryId)) {
      const reason = unbuildable.has(entryId)
        ? 'this datasheet is no longer available; choose a current unit'
        : 'its loadout could not be read, so add it again'
      note(unplaced, sourceIndex, [...allegiance, { name: unit.name, reason }])
      return [{ entryId, catalogueId: faction.id, ...kept }]
    }
    const read = textRosterPick(split, entryId, faction.id, detachmentIds, detachmentSelections, loaded, {
      ...spellings,
      appFirst: parsed.spelling === 'app',
    })
    if (read.unplaced.length || allegiance.length) note(unplaced, sourceIndex, [...allegiance, ...read.unplaced])
    if (read.keptSize) keptSizes.add(sourceToImported.get(sourceIndex)!)
    return [read.pick]
  })

  takeEnhancementsOnce(units, loaded, detachmentIds, detachmentSelections)
  assumeWarlord(units, undefined, (pick) => (pick.vs && !pick.toggles ? vsCharacterOf(loaded, faction.id, pick.entryId) : undefined))
  attachTextUnits(parsed.units, units, sourceToImported)
  // VS Data decides a joiner's hosts where it records them, as the builder does; the catalogue's reading stands elsewhere.
  const joins = (member: { entryId: string }, host: { entryId: string }) => {
    // In the current rules version, VS Data decides by its own units, read from the list's IDs at this boundary, before
    // any catalogue tree is asked for, as a `vs:` entry has none.
    const joiner = loaded.vs?.saved.unit(faction.id, member.entryId)
    const bodyguardUnit = loaded.vs?.saved.unit(faction.id, host.entryId)
    const vsDecided = loaded.vs && joiner && bodyguardUnit ? vsDecidesUnitHost(loaded.vs.definitions, joiner, bodyguardUnit) : undefined
    if (vsDecided !== undefined) return vsDecided
    const leader = loaded.index.definitions.get(member.entryId)
    const bodyguard = loaded.index.definitions.get(host.entryId)
    if (!leader || !bodyguard) return false
    const hostName = nameOf(bodyguard, loaded.index.definitions)
    const hostKeywords = keywordsIn(loaded, faction.id, host.entryId)
    const attachment = referenceAttachmentOf(leader, loaded.index)
    return Boolean(attachment && admitsHost(attachment, hostName, hostKeywords))
  }
  // The links pricing refuses among those `linked` makes, in the whole list as imported so far, each unit with the loadout
  // it came in with, as a Leader's own wargear gives or takes away hosts (`withWargear`, `withoutWargear`). Each refusal is
  // read at its unit's place in the list, before pricing says each message once, as two copies of a datasheet differ.
  const refusalsOf = (linked: readonly RosterPick[]) => {
    const places = new Set(linked.map((member) => units.indexOf(member)))
    return rosterAttachmentErrors(
      { catalogueId: faction.id, detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units },
      loaded,
    ).filter((error) => error.kind === 'link' && places.has(error.position))
  }
  const hostNameOf = (host: RosterPick) => datasheetNameOf(host.entryId)
  const grouped = [...sourceToImported].filter(([source]) => parsed.units[source]!.group !== undefined)
  // Each group's units with the hosts they can join in some army, in import order (`groupHostCandidates`).
  const candidates = [...groupBy(grouped, ([source]) => parsed.units[source]!.group).values()].map((members) => {
    const picks = members.map(([, imported]) => units[imported]!)
    return [...groupHostCandidates(picks, joins)]
      .filter(([member]) => member.attachedTo === undefined)
      .map(([member, hosts]) => ({ member, hosts, source: members[picks.indexOf(member)]![0] }))
      .toSorted((left, right) => units.indexOf(left.member) - units.indexOf(right.member))
  })
  type Link = { member: RosterPick; host: RosterPick; source: number }
  const link = (links: readonly Link[], attach: boolean) => {
    for (const { member, host } of links) member.attachedTo = attach ? units.indexOf(host) : undefined
  }
  const single = candidates.map((group) =>
    group.flatMap(({ member, hosts, source }) => (hosts.length === 1 ? [{ member, host: hosts[0]!, source }] : [])),
  )
  // A unit that could join several picks the one the list admits beside every other unit's one host, as a Champion of
  // Titan leads the Paladin Squad its armour lets it; where the list admits none of them, or more than one, it stays
  // unattached, and the import says why.
  link(single.flat(), true)
  const groups = candidates.map((group, at) =>
    [
      ...single[at]!,
      ...group.flatMap(({ member, hosts, source }) => {
        if (hosts.length === 1) return []
        const admitted = hosts.filter((host) => {
          link([{ member, host, source }], true)
          const refused = refusalsOf([member]).length > 0
          link([{ member, host, source }], false)
          return !refused
        })
        if (admitted.length === 1) return [{ member, host: admitted[0]!, source }]
        note(unplaced, source, [
          {
            name: `Attached to ${hosts.map(hostNameOf).join(' or ')}`,
            reason: admitted.length
              ? "as the list fields it, it can join more than one of them, and the list doesn't say which"
              : 'as the list fields it, it can join none of them',
          },
        ])
        return []
      }),
    ].toSorted((left, right) => units.indexOf(left.member) - units.indexOf(right.member)),
  )
  link(single.flat(), false)
  // Every group's links as the list fields them, judged together in the whole list, as a Technomancer's Cryptothralls
  // join only beside it; where that list refuses one, each group keeps the most links pricing admits together.
  link(groups.flat(), true)
  const refused = refusalsOf(groups.flat().map(({ member }) => member))
  link(groups.flat(), false)
  for (const links of groups) {
    const kept = refused.length
      ? largestAdmitted(links, (chosen) => {
          link(chosen, true)
          const refusals = refusalsOf(chosen.map(({ member }) => member))
          link(chosen, false)
          return !refusals.length
        })
      : links
    link(kept, true)
    // A link the list refuses, as a second Leader of a bodyguard one already leads, stays unmade, and the import says why.
    for (const left of links.filter((candidate) => !kept.includes(candidate))) {
      link([left], true)
      const reason = refusalsOf([left.member])[0]?.message
      link([left], false)
      note(unplaced, left.source, [
        {
          name: `Attached to ${hostNameOf(left.host)}`,
          reason: reason ? `as the list fields it, it ${reason}` : 'as the list fields it, it can join no unit in its group',
        },
      ])
    }
  }
  // Omitted units shift saved positions, so attachments are resolved after matching.
  const importedNames = new Set([...sourceToImported.keys()].map((source) => normalized(parsed.units[source]!.name)))
  const sourceOf = (entry: number) => parsed.units.findIndex((unit) => unit.entry === entry)
  for (const [source, imported] of sourceToImported) {
    const unit = parsed.units[source]!
    if (units[imported]?.attachedTo !== undefined) continue
    if (unit.attachedToEntry !== undefined) {
      // Praetorium's text writes each joiner under its host, so the note can name the unit it joined there.
      const host = native ? parsed.units[sourceOf(unit.attachedToEntry)] : undefined
      note(unplaced, source, [
        host
          ? {
              name: `Attached to ${host.name}`,
              reason: sourceToImported.has(sourceOf(unit.attachedToEntry))
                ? 'the attachment does not identify exactly one other matched entry'
                : 'the unit it joins did not import',
            }
          : {
              name: `Attached to entry ${unit.attachedToEntry}`,
              reason: 'the attachment does not identify exactly one other matched entry',
            },
      ])
      continue
    }
    if (!unit.leading) continue
    note(unplaced, source, [
      { name: `Leading ${unit.leading}`, reason: attachmentReason(unit.leading, importedNames.has(normalized(unit.leading))) },
    ])
  }

  // A unit starts the battle in the transport its list names, where both came in.
  for (const [source, imported] of sourceToImported) {
    const unit = parsed.units[source]!
    if (unit.embarkTarget === undefined) continue
    const transport = sourceToImported.get(sourceOf(unit.embarkTarget))
    if (transport !== undefined && transport !== imported) units[imported]!.embarkedIn = transport
    else
      note(unplaced, source, [
        {
          name: `Embarked in ${parsed.units[sourceOf(unit.embarkTarget)]!.name}`,
          reason: 'its transport did not import',
        },
      ])
  }

  const { limit, pointsBudget } = importedBattleSize(parsed, unknown)
  const disposition = importedDisposition(parsed.disposition, detachments, unknown, translations)
  // A King of the Colosseum list's borrow comes in where its Detachment does, for pricing to check it can still pay for it.
  const borrowed = parsed.borrowedDetachment ? detachmentsNamed(parsed.borrowedDetachment, offered, translations, appNames, loaded) : []
  if (parsed.borrowedDetachment && borrowed.length !== 1)
    unknown.push({
      name: `Force Disposition borrowed from ${parsed.borrowedDetachment}`,
      reason: unmatchedDetachmentReason(parsed.borrowedDetachment, faction.id, importReachOf(loaded), appNames, removed),
    })
  // An export from older app data can name what a later update renamed or removed, which explains what did not match.
  const current = spellings.dataBuild
  const olderData = parsed.dataVersion && current && parsed.dataVersion < current ? { exported: parsed.dataVersion, current } : null

  return {
    name: title,
    catalogueId: faction.id,
    catalogueName: bookNames(faction).at(-1) ?? null,
    detachmentIds,
    disposition,
    limit,
    pointsBudget,
    ...(borrowed.length === 1 ? { borrowedDetachmentId: borrowed[0]!.id, optionalRules: [BORROWED_DISPOSITION] } : {}),
    units,
    unknown,
    unplaced: [...unplaced].map(([at, choices]) => ({
      unit: label(parsed.units[at]!, at),
      choices: [...choices].map(([name, reason]) => ({ name, reason })),
    })),
    olderData,
    prints,
    keptSizes,
  }
}

/**
 * The stated force disposition, or its detachments' own when the text names it in another language. A text that lists
 * several is stating what its detachments offer, which the list keeps open for each battle to choose from.
 */
function importedDisposition(
  stated: string | null,
  detachments: readonly { disposition: string | null }[],
  unknown: UnmatchedName[],
  translations: CatalogueTranslations,
) {
  if (!stated || stated.includes(',')) return null
  const named = [stated, ...englishNames(stated, translations)].map(slug).find((name) => DISPOSITIONS.has(name))
  if (named) return named
  const own = new Set(detachments.map((detachment) => detachment.disposition))
  const [only] = own
  if (own.size === 1 && only) return only
  unknown.push({ name: stated, reason: 'this force disposition is not recognised' })
  return null
}

/**
 * The battle size a text states, and a custom points budget when it names a size beside other points.
 *
 * Points alone only ever choose a size whose total they equal, so an unnamed number is
 * never guessed into a format.
 */
function importedBattleSize(parsed: TextRoster, unknown: UnmatchedName[]): { limit: number | null; pointsBudget: number | null } {
  if (parsed.limit === null) return { limit: null, pointsBudget: null }
  const named = GAME_SIZES.find((size) => normalized(size.name) === normalized(parsed.sizeName ?? ''))
  if (named && allowsPointsBudget(named.limit)) {
    const error = pointsBudgetError(named.limit, parsed.limit)
    if (!error) return { limit: named.limit, pointsBudget: customPointsBudget(named.limit, parsed.limit) }
    unknown.push({
      name: `${named.name} at ${parsed.limit} points`,
      reason: `${error} It is imported at the standard ${named.limit} points.`,
    })
    return { limit: named.limit, pointsBudget: null }
  }
  if (isGameSize(parsed.limit)) return { limit: parsed.limit, pointsBudget: null }
  unknown.push({
    name: `${parsed.limit} point battle size`,
    reason: 'this battle size is not supported; choose a supported size in setup',
  })
  return { limit: null, pointsBudget: null }
}

/** A size a VS pick fields that its VS Data datasheet does not, as four Custodian Wardens from older app data, for the list check to refuse. */
function vsSizeRefused(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsPick): UnplacedChoice[] {
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  const sizes = [...new Set(unit ? (vsDefinitionsOf(loaded)?.get('unit', unit)?.data.sizes ?? []) : [])].toSorted((a, b) => a - b)
  const models = Object.values(vs.models).reduce((total, n) => total + n, 0)
  if (!sizes.length || sizes.includes(models)) return []
  const [min = 0, max = 0] = [sizes[0], sizes.at(-1)]
  const stepped = sizes.length === 2 || sizes.length !== max - min + 1
  return [{ name: `${models} models`, reason: squadSizeReason({ min, max, models, path: [], ...(stepped ? { options: sizes } : {}) }) }]
}

/** A loadout VS Data's checker refuses a VS pick, as more power fists than a squad may now take, for the list check to refuse. */
function vsLoadoutRefused(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsPick): UnplacedChoice[] {
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !unit) return []
  const problems = vsUnitProblems(definitions, { unit, models: vs.models, options: vs.options }, vsArmyOf(loaded, catalogueId) ?? '')
  return problems.some((problem) => problem.code.startsWith('option-') && !vsUnderMinimum(problem))
    ? [{ name: 'Loadout', reason: 'the current rules refuse it as read; it came in as the list prints it, to check in the builder' }]
    : []
}

function note(found: Map<number, Map<string, string>>, unit: number, choices: readonly UnplacedChoice[]) {
  const named = found.get(unit) ?? new Map<string, string>()
  for (const choice of choices) named.set(choice.name, choice.reason)
  found.set(unit, named)
}

type Crowned = { toggles?: Record<string, number>; vs?: VsPick }

/**
 * Marks a Warlord on a list that names none: the one unit that can be or, given `errors`, the one leaving the list fewest,
 * first listed on a tie, since a list that placed at a tournament had one even where the text it was published as leaves
 * it out. A datasheet the data makes Warlord whenever it is taken, as Ghazghkull Thraka, is found that way. A VS pick
 * holds it on the model `vsWarlord` names.
 */
export function assumeWarlord<T extends Crowned>(picks: readonly T[], errors?: () => number, vsWarlord?: (pick: T) => string | undefined) {
  if (picks.some((pick) => pick.vs?.warlord || Object.values(pick.toggles ?? {}).some((count) => count > 0))) return
  // A VS pick read with no catalogue tree has no Warlord toggle; it can be Warlord where `vsWarlord` names its model.
  const candidates = picks.filter((pick) => Object.keys(pick.toggles ?? {}).length || (pick.vs && !pick.toggles && vsWarlord?.(pick)))
  if (!candidates.length || (candidates.length > 1 && !errors)) return
  const crown = (pick: T, count: number) => {
    const [key] = Object.keys(pick.toggles ?? {})
    if (key) pick.toggles = { ...pick.toggles, [key]: count }
    if (!pick.vs) return
    const { warlord: _warlord, ...vs } = pick.vs
    const model = count ? vsWarlord?.(pick) : undefined
    pick.vs = model ? { ...vs, warlord: model } : vs
  }
  let best = candidates[0]!
  let fewest = Number.POSITIVE_INFINITY
  for (const pick of candidates.length > 1 ? candidates : []) {
    crown(pick, 1)
    const found = errors!()
    crown(pick, 0)
    if (found < fewest) [best, fewest] = [pick, found]
  }
  crown(best, 1)
}

/**
 * An army takes each enhancement once, so a second character naming one another detachment also offers under that name,
 * as Exhibition of Slaughter and Spectacle of Spite both offer a Periapt of Torments, takes that detachment's.
 */
function takeEnhancementsOnce(
  picks: readonly RosterPick[],
  loaded: LoadedCatalogue,
  detachmentIds: readonly string[],
  roster: readonly Selection[],
) {
  const { index } = loaded
  // An option VS Data files as an Enhancement, not an Upgrade, of one of the list's Detachments is one; in a Detachment
  // VS Data does not record, an option the catalogue prices as one.
  const definitions = vsDefinitionsOf(loaded)
  const upgrade = (option: string) =>
    detachmentIds.some((id) => {
      const vsId = loaded.vsRoster && loaded.vsRoster.enhancements[`${loaded.vsRoster.detachments[id]}/${option}`]
      return vsId !== undefined && definitions?.get('enhancement', vsId)?.data.type === 'upgrade'
    })
  const filed = new Set([...vsDataEnhancementOptions(loaded.vsRoster, detachmentIds)].filter((option) => !upgrade(option)))
  const unrecorded = detachmentIds.some((id) => !loaded.vsRoster?.detachments[id])
  const enhancementType = [...index.costTypes.values()].find((cost) => cost.name === ENHANCEMENT_COST)?.id
  const isEnhancement = (id: string) => {
    if (filed.has(id)) return true
    const definition = index.definitions.get(id)
    return Boolean(
      unrecorded && definition && resolve(definition, index).costs?.some((cost) => cost.typeId === enhancementType && cost.value > 0),
    )
  }
  const taken = new Set<string>()
  for (const pick of picks) {
    for (const [key, optionId] of Object.entries(pick.choices ?? {})) {
      if (!isEnhancement(optionId)) continue
      if (!taken.has(optionId)) {
        taken.add(optionId)
        continue
      }
      const path = key.split('/')
      const library = index.definitions.get(path.at(-2) ?? '')
      const name = nameOf(index.definitions.get(optionId)!, index.definitions)
      const named = (library ? childrenOf(library, index) : []).flatMap((group) =>
        childrenOf(group.definition, index)
          .filter((option) => !taken.has(option.id) && nameOf(option.definition, index.definitions) === name)
          .map((option) => ({ key: [...path.slice(0, -1), group.id].join('/'), id: option.id })),
      )
      if (!named.length) continue
      // Only a detachment the list takes offers its enhancement; another's would be a choice the unit cannot hold.
      const context = { primaryCatalogueId: pick.catalogueId, roster }
      const built = buildUnit(pick.entryId, index, pick.models, pick.choices, { ...context, spreads: pick.spreads, floor: pick.floor })
      const offered = built ? unitChoices(pick.entryId, built.selection, index, context) : []
      const other = named.find((candidate) =>
        offered.some((choice) => choice.key === candidate.key && choice.options.some((option) => option.id === candidate.id)),
      )
      if (!other) continue
      delete pick.choices![key]
      pick.choices![other.key] = other.id
      taken.add(other.id)
    }
  }
}

function attachTextUnits(units: readonly TextRosterUnit[], picks: { attachedTo?: number }[], imported: ReadonlyMap<number, number>) {
  const importedSources = units.flatMap((_, source) => (imported.has(source) ? [source] : []))
  for (const source of importedSources) {
    const unit = units[source]!
    if (unit.attachedToEntry === undefined) continue
    const targets = importedSources.filter((candidate) => units[candidate]!.entry === unit.attachedToEntry)
    const pick = picks[imported.get(source)!]
    if (targets.length === 1 && targets[0] !== source && pick) pick.attachedTo = imported.get(targets[0]!)
  }
  const sourceOccurrences = new Map<string, number>()
  for (const source of importedSources) {
    const unit = units[source]!
    if (!unit.leading || unit.attachedToEntry !== undefined) continue
    const sourceName = normalized(unit.name)
    const targetName = normalized(unit.leading)
    const key = `${sourceName}\0${targetName}`
    const occurrence = sourceOccurrences.get(key) ?? 0
    sourceOccurrences.set(key, occurrence + 1)
    const named = importedSources.filter((candidate) => normalized(units[candidate]!.name) === targetName)
    const confirmed = named.filter((candidate) => normalized(units[candidate]!.leader ?? '') === sourceName)
    const target = imported.get(confirmed[occurrence] ?? named[occurrence] ?? -1)
    const pick = picks[imported.get(source) ?? -1]
    if (pick && target !== undefined) pick.attachedTo = target
  }

  const targetOccurrences = new Map<string, number>()
  for (const target of importedSources) {
    const unit = units[target]!
    if (!unit.leader) continue
    const targetName = normalized(unit.name)
    const sourceName = normalized(unit.leader)
    const key = `${targetName}\0${sourceName}`
    const occurrence = targetOccurrences.get(key) ?? 0
    targetOccurrences.set(key, occurrence + 1)
    const named = importedSources.filter((candidate) => normalized(units[candidate]!.name) === sourceName)
    const confirmed = named.filter((candidate) => normalized(units[candidate]!.leading ?? '') === targetName)
    const sourceAt = confirmed[occurrence] ?? named[occurrence] ?? -1
    const source = imported.get(sourceAt)
    const pick = picks[source ?? -1]
    const host = imported.get(target)
    if (pick && units[sourceAt]?.attachedToEntry === undefined && pick.attachedTo === undefined && host !== undefined)
      pick.attachedTo = host
  }
}

function detachmentsNamed<T extends { id: string; name: string }>(
  combined: string,
  options: readonly T[],
  translations: CatalogueTranslations,
  appNames: ImportNames,
  loaded: LoadedCatalogue,
): T[] {
  const english = new Map(options.map((option) => [option, frozenNames(appNames.detachmentNames, loaded, option.id, () => [option.name])]))
  // A Detachment answers to the names BSData gave its stored ID, as frozen, and to VS Data's names of the Detachment that ID stands for.
  const names = new Map(
    options.map((option) => [
      option,
      [
        ...new Set(
          [
            ...english
              .get(option)!
              .flatMap(detachmentNameVariants)
              .flatMap((name) => translationsOf(name, translations)),
            ...(appNames.detachments.get(option.id) ?? []),
          ].map(normalized),
        ),
      ],
    ]),
  )
  const longest = (option: T) => Math.max(0, ...english.get(option)!.map((name) => normalized(name).length))
  const candidates = options.toSorted((left, right) => longest(right) - longest(left))
  const visit = (remaining: string, available: readonly T[]): T[] | null => {
    for (const candidate of available) {
      for (const name of names.get(candidate)!) {
        // "Haloscreed Battle Clade" is the catalogue's "Haloscreed Battleclade".
        if (remaining === name || remaining.replaceAll(' ', '') === name.replaceAll(' ', '')) return [candidate]
        if (!remaining.startsWith(name)) continue
        const after = remaining.slice(name.length)
        // The official app joins the last two with its own language's "and", as the Spanish "y".
        for (const separator of [/^,\s+/, /^,?\s+\S+\s+/].flatMap((pattern) => pattern.exec(after)?.[0] ?? [])) {
          const rest = visit(
            after.slice(separator.length),
            available.filter((option) => option.id !== candidate.id),
          )
          if (rest) return [candidate, ...rest]
        }
      }
    }
    return null
  }
  return visit(normalized(combined), candidates) ?? []
}

const nameVariants = (name: string) => normalizedNameVariants(normalized(name))

/** The optional rule a list plays to borrow another Detachment's Force Disposition. */
const BORROWED_DISPOSITION: OptionalRuleId = 'kotc-borrowed-disposition'
const modelLoadout = /\s+w\/\s*(.+)$/i
// BSData names these models after their units; neither the catalogue nor the cards hold the names the official app prints.
const APP_MODEL_NAMES = new Map([
  ['sentinel guard sodality', ['custodian guard']],
  ['aquilon terminators with solarite power gauntlets', ['aquilon custodians', 'aquilon terminator']],
  ['aquilon terminators with solarite power talons', ['aquilon custodians', 'aquilon terminator']],
  ['gyrfalcon jetbike sodality', ['agamatus custodians']],
])
const modelAliases = (name: string) => {
  const kind = name
    .replace(modelLoadout, '')
    .replace(/\s+\([^()]+\)$/, '')
    .replace(/\s+(?:Squad|Sodality)$/i, '')
  // Ork plurals end in z, as BSData's "Flash Gitz" model is the official app's "Flash Git".
  return [
    normalized(name),
    ...nameVariants(kind),
    ...(/[^z]z$/i.test(kind) ? [normalized(kind.slice(0, -1))] : []),
    ...(APP_MODEL_NAMES.get(normalized(name)) ?? []),
  ]
}
// BSData prefixes weapons the official app does not, as its "Astartes Chainsword" and "Steed's savage claws" are the app's "Chainsword" and "Savage claws".
// "Exo-armour" and "Exoarmour", "sabre & clawed limbs" and "sabre and clawed limbs", "Company Veteran w/ Bolt Rifle" and "with bolt rifle", are one piece.
// The official app's "Transdimensional isolator" and "Boss Nob" are the catalogue's "Dimensional isolator" and "Nob", and
// app data before v981 prints the Venerable Contemptor Dreadnought's "Contemptor Fist" as a "Contemptor combat weapon".
const spellingKey = (name: string) =>
  name
    .replace(/^contemptor combat weapon$/, 'contemptor fist')
    .replace(/^(?:astartes|\S+'s) /, '')
    .replace(/^transdimensional /, 'dimensional ')
    .replace(/^boss nob\b/, 'nob')
    .replaceAll('&', 'and')
    .replaceAll(/\s+with\s+/g, 'w/')
    .replaceAll(/[\s-]/g, '')
// The official app names a datasheet's plain melee profile "Close combat weapon" where the catalogue names it for what it is, as a Prosecutor's "Gun Stock".
const GENERIC_MELEE = spellingKey('close combat weapon')
const CHAOS_GODS = ['khorne', 'nurgle', 'slaanesh', 'tzeentch']
/** The kind of model a counted group fields, as "1 - 2 Gun Servitors" fields a "Gun Servitor", which the official app names it by. */
const groupKind = (name: string) => normalized(name).match(/^\d+(?:\s*-\s*\d+)?\s+(.+?)s?$/)?.[1]

/**
 * A unit whose lines join several pieces with commas and "and", as an "Agent Firearm and Mystic Stave", read as each piece,
 * only where every piece is a name the datasheet knows, since "and" also falls inside a name, as a "Lacerator and daemonic claw".
 * A comma falls inside a name too, as a Jakhals' "1 mauler chainblade, 7 chainblades", which a layout listing items with
 * commas cuts in two, so neighbouring lines that join into a name the datasheet knows are read as that one. ListForge's
 * short text likewise reads a bracketed qualifier as what a counted model carries, as "4x Drakolithe (Once per battle, per token)".
 */
function joinedSplit(
  unit: TextRosterUnit,
  entryId: string,
  index: LoadedCatalogue['index'],
  vsNamed?: (name: string) => boolean,
): TextRosterUnit {
  const respelled = respelledNames(entryId, index)
  // With no BSData books, the names a datasheet knows are VS Data's.
  const known = (name: string) => {
    const key = spellingKey(normalized(name))
    return respelled.has(key) || key === GENERIC_MELEE || !!vsNamed?.(name)
  }
  // A line holding lines of its own is a model printed by its loadout, as a Chaos Terminator's "Chainfist and combi-bolter".
  const holders = new Set(vsNamed ? unit.selections.flatMap((selection) => (selection.model ? [selection.model] : [])) : [])
  const selections = unit.selections.flatMap((selection) => {
    // A piece can carry its own count, as "Dual Caestus Fists and 2x Twin Neutronium Cascade Projectors".
    const pieces = selection.name.split(/,\s+|\s+and\s+/i).map((piece) => piece.match(/^(?:(\d+)x\s+)?(.+)$/)!)
    return pieces.length > 1 && !holders.has(selection.name) && !known(selection.name) && pieces.every((piece) => known(piece[2]!))
      ? pieces.map((piece) => ({ ...selection, name: piece[2]!, count: selection.count * Number(piece[1] ?? 1) }))
      : [selection]
  })
  const joined: typeof selections = []
  for (const selection of selections) {
    const before = joined.at(-1)
    const qualified = before && selection.model === before.name && `${before.name} (${selection.name})`
    const listed = before && selection.model === before.model && `${before.name}, ${selection.name}`
    // ListForge's short text cuts a model's bracketed wargear at its ampersands, which can be one option's name.
    const paired = before?.model && selection.model === before.model && `${before.name} & ${selection.name}`
    // The official app prints a piece VS Data keeps whole, as a Techmarine's "Omnissian Power Axe and Servo-arm", a line a weapon.
    const anded = vsNamed && before && selection.model === before.model && `${before.name} and ${selection.name}`
    // Only a line the datasheet does not know is a cut piece: a Terminator's "Power fist" stays apart from the "Combi-bolter" before it
    // although it offers a "Combi-bolter, Power fist", and a Sicarian Ruststalker's "Transonic razor and chordclaw" is what it carries.
    const name =
      before?.count === selection.count && !known(selection.name)
        ? [qualified, listed, paired, anded].find((candidate) => candidate && known(candidate))
        : undefined
    if (before && name) before.name = name
    else joined.push({ ...selection })
  }
  return { ...unit, selections: joined }
}

function wargearCounts(selection: Selection, index: LoadedCatalogue['index']) {
  const counts = new Map<string, number>()
  for (const piece of wargearOf(selection, index))
    for (const name of nameVariants(piece.name)) counts.set(name, (counts.get(name) ?? 0) + piece.count)
  return counts
}

/** A name without the bracketed qualifier a list can add, as "(Aura)". */
const withoutQualifier = (name: string) => name.replace(/\s*\([^()]*\)$/, '')

function textRosterPick(
  unit: TextRosterUnit,
  entryId: string,
  catalogueId: string,
  detachmentIds: readonly string[],
  roster: readonly Selection[],
  loaded: LoadedCatalogue,
  { translations, removed, names: appNames, appFirst, officialApp }: Spellings,
) {
  const stated = new Map<string, number>()
  const labels = new Map<string, string>()
  const statedUnder = new Map<string, Map<string, number>>()
  // Lines no model holds, which are the only ones that can name a body: a Terminator Champion's "Paired accursed weapons" is not a Terminator.
  const statedLines = new Map<string, number>()
  const respelled = respelledNames(entryId, loaded.index)
  // The official app prints some wargear as VS Data spells it, as a Corsair Voidscarred's "Channeller Stones" for the
  // catalogue's "Channeler stones": the one of this unit's names the reviewed spellings give that spelling. A spelling
  // that is only the name in another number, as Termagants' "Termagant spinefists", is left to `appSpelled` below.
  const vsSpelled = (label: string) => {
    const key = wargearKey(label).replace(ARTICLE, '')
    const names = [...new Set(respelled.values())].filter(
      (name) =>
        name !== null &&
        !nameVariants(name).includes(normalized(label)) &&
        [SPELLINGS[wargearKey(name).replace(ARTICLE, '')] ?? []].flat().includes(key),
    )
    return names.length === 1 ? names[0] : undefined
  }
  const models = modelNames(entryId, loaded.index)
  // Some exporters prefix wargear with the unit it belongs to, as BattleBase's "Scout sniper rifle" is a Scout Squad's "Sniper Rifle",
  // and the official app prefixes a model with a keyword of its unit, as a Cultist Mob's "Chaos Cultist" or a "World Eaters Terminator Champion".
  const unitWords = new Set(
    [unit.name, ...keywordsIn(loaded, catalogueId, entryId).map(withoutFactionPrefix)].flatMap((name) =>
      normalized(name).split(' ').flatMap(nameVariants),
    ),
  )
  const unprefixed = (label: string) => {
    const words = normalized(label).split(' ')
    for (let at = 1; at < words.length && unitWords.has(words[at - 1]!); at++) {
      const rest = words.slice(at).join(' ')
      const found = respelled.get(spellingKey(rest)) ?? (models.has(rest) ? rest : undefined)
      if (found) return found
    }
    // It can also prefix one with its squadmates' whole name, as a Purgation Squad's "Purgator Justicar".
    for (let at = 1; at < words.length; at++) {
      const [kind, rest] = [words.slice(0, at).join(' '), words.slice(at).join(' ')]
      if (models.has(kind) && models.has(rest)) return rest
    }
    return undefined
  }
  // A model answers to whose wargear it carries, as a Brotherhood Terminator Squad's "Ancient" or a "Paladin Ancient".
  const bearers = bearerNames(entryId, loaded.index)
  const bearer = (label: string) => bearers.get(spellingKey(normalized(label).split(' ').at(-1)!))
  // The official app can name a model for its whole loadout, as a "Kill Team Heavy Intercessor with Melta Rifle, Bolt Pistol and Ceramite Fists":
  // the one model of that kind carrying each piece listed beneath it, or else each piece the name lists, since the app can title
  // models by a squadmate's loadout.
  const loadouts = modelLoadouts(entryId, loaded.index)
  const loadoutModel = (label: string) => {
    const [, kind, loadout] = normalized(label).match(/^(.+?)\s+(?:with|w\/)\s*(.+?)\.?$/) ?? []
    if (!kind || !loadout) return undefined
    const beneath = unit.selections.filter((selection) => selection.model === label).map((selection) => normalized(selection.name))
    const candidates = loadouts.filter((model) => model.kinds.includes(kind))
    for (const pieces of [beneath, loadout.split(/,\s*|\s+(?:and|&)\s+/)]) {
      const holding = candidates.filter((model) => pieces.length > 0 && pieces.every((piece) => model.pieces.has(spellingKey(piece))))
      if (holding.length === 1) return holding[0]!.name
    }
    return undefined
  }
  const context = { primaryCatalogueId: catalogueId, roster }
  // The official app can spell an Enhancement or upgrade otherwise, as Path of the Outcast's "Assassins' Eye" is BSData's
  // "Assassin's Eye"; VS Data names it by the catalogue option it stands for.
  const appEnhancement = (label: string) => {
    const option = loaded.index.definitions.get(vsEnhancementOption(label, importReachOf(loaded), detachmentIds) ?? '')
    const name = option && normalized(nameOf(option, loaded.index.definitions))
    return name && (respelled.get(spellingKey(name)) ?? name)
  }
  const modelFor = new Map<string, string>()
  const defaultMelee = new Map<string, string | null>()
  const resolved = (label: string) => {
    // A list can add a qualifier the catalogue does not, as "Icon of Despair (Aura)" or "Pulsa Rokkit (Once per battle, per unit)".
    const key =
      [spellingKey(normalized(label)), spellingKey(normalized(withoutQualifier(label)))].find((candidate) => respelled.has(candidate)) ??
      spellingKey(normalized(label))
    return (
      (respelled.has(key) ? respelled.get(key) : (unprefixed(label) ?? bearer(label))) ??
      (key === GENERIC_MELEE ? remember(defaultMelee, key, () => soleDefaultMelee(entryId, loaded.index, context)) : null) ??
      loadoutModel(label) ??
      appEnhancement(label)
    )
  }
  // A list exported in another language names its wargear and enhancements in it, as the Spanish "Talismán del tormento".
  const translated = (label: string) =>
    [...new Set([label, withoutQualifier(label)])]
      .flatMap((name) => englishNames(name, translations))
      .map((english) => resolved(english))
      .find(Boolean)
  // The official app prints its own names, which can be another spelling of the catalogue's in any language.
  const printedGroups = inBook(appNames.pieces, catalogueId, entryId) ?? []
  const printedAs = (label: string) => printedGroups.filter((names) => names.some((name) => normalized(name) === normalized(label)))
  const printed = (label: string) =>
    printedAs(label)
      .flatMap((names) => names.filter((name) => normalized(name) !== normalized(label)))
      .map((name) => resolved(name))
      .find(Boolean)
  // A name only the card knows reads as its English one, so a French "Chef de Meute de Cavalerie sur Loups Tonnerre" is
  // the "Thunderwolf Cavalry Pack Leader" its datasheet titles.
  // What the text export writes for each of the unit's wargear, which an app-spelled list reads first and any list reads
  // last, so either spelling imports: an app export's "Bolt pistol*" is the catalogue's "Bolt pistol".
  const appSpellings = appSpellingsOf(
    loaded,
    catalogueId,
    entryId,
    new Set([...respelled.values()].filter((name): name is string => name !== null)),
  )
  const appSpelled = (label: string) => {
    const name = appSpellings.get(normalized(label))
    return name ? (resolved(name) ?? name) : undefined
  }
  const nameFor = (label: string) =>
    (appFirst ? appSpelled(label) : undefined) ??
    resolved(label) ??
    translated(label) ??
    printed(label) ??
    appSpelled(label) ??
    normalized(printedAs(label)[0]?.[0] ?? vsSpelled(label) ?? label)
  const unitEnhancements = new Map<string, number>()
  const countedLines = new Set(
    unit.selections.flatMap((selection) => (!selection.model && selection.count > 0 ? [normalized(selection.name)] : [])),
  )
  for (const selection of unit.selections) {
    const enhancement = /^(?:Enhancements?|Upgrade):/i.test(selection.name)
    const label = selection.name.replace(/^(?:Enhancements?|Upgrade):\s*(.+)$/i, (_, name: string) => upgradeName(name)).trim()
    const name = nameFor(label)
    // A piece named as the model line it sits under, as a Chaos Terminator's "Paired accursed weapons", is that model's
    // own wargear, which its line already counts: counted again, it would read as one more model of that kind. A list
    // that scopes pieces to models without printing the model lines, as Battlebase's, has no such line, so its piece counts.
    const ownLine =
      Boolean(selection.model) && normalized(label) === normalized(selection.model!) && countedLines.has(normalized(selection.model!))
    if (!ownLine) stated.set(name, (stated.get(name) ?? 0) + selection.count)
    if (!selection.model) statedLines.set(name, (statedLines.get(name) ?? 0) + selection.count)
    if (!labels.has(name)) labels.set(name, label)
    // A model's lines are kept under the name its line resolved to where that is one model's, so they scope it:
    // a stat line several models share, as Cthonian Beserks' "Beserk", says no more than the list did.
    if (!selection.model) {
      if (enhancement) unitEnhancements.set(name, (unitEnhancements.get(name) ?? 0) + selection.count)
      if (loadouts.filter((model) => model.name === name || model.profile === name).length === 1) modelFor.set(normalized(label), name)
      continue
    }
    const model = modelFor.get(normalized(selection.model)) ?? normalized(selection.model)
    const under = statedUnder.get(model) ?? new Map<string, number>()
    under.set(name, (under.get(name) ?? 0) + selection.count)
    statedUnder.set(model, under)
  }
  // The official app titles a model after its datasheet, as a "Thunderwolf Cavalry Pack Leader" the catalogue does not name;
  // a name the datasheet holds, as a "Piranha fusion blaster", is not one.
  const ownNames = [unit.name, nameOf(loaded.index.definitions.get(entryId)!, loaded.index.definitions)].flatMap(nameVariants)
  const namedForUnit = (name: string) => !respelled.has(spellingKey(name)) && ownNames.some((own) => name.startsWith(`${own} `))
  const statedModels = [...stated].reduce((total, [name, count]) => total + (models.has(name) || namedForUnit(name) ? count : 0), 0)
  // Only a stated size counts: an export that prints no model count leaves one to be inferred from its weapons, and
  // "1x" counts one entry of any size. The official app's model lines, the counted lines others sit under, state one
  // where each names a model of the unit; one that does not, as a Devastator Squad's "Devastator", leaves the size unread.
  const heads = new Set(unit.selections.flatMap((selection) => (selection.model ? [normalized(selection.model)] : [])))
  const headModels = unit.selections.reduce(
    (total, selection) => total + (!selection.model && heads.has(normalized(selection.name)) ? selection.count : 0),
    0,
  )
  const statedSize =
    unit.models !== undefined && unit.models !== null && unit.models !== 1
      ? unit.models
      : appFirst && headModels && headModels === statedModels
        ? headModels
        : undefined
  // Model lines size the unit; without them, its most numerous wargear stands in, except in the official app's own
  // export, which names the models of any unit of more than one, so a unit it prints without them fields one.
  const flat = !unit.selections.some((selection) => selection.model)
  const requestedModels =
    statedSize ??
    unit.models ??
    (unit.defaultSize
      ? undefined
      : statedModels || (officialApp && flat ? 1 : Math.max(1, ...unit.selections.map((selection) => selection.count))))
  const built = buildUnit(entryId, loaded.index, requestedModels, {}, context)
  // The app's stated size stays, where the datasheet no longer fields it, for the list check to refuse.
  const keptSize = Boolean(appFirst && built && statedSize !== undefined && built.size.models !== statedSize)
  const warlordNames = warlordAliases(entryId, loaded.index)
  const warlord = unit.warlord || [...warlordNames].some((name) => stated.has(name))
  const pickFrom = (selection: Selection, earlier: RosterPick['spreads'] = {}) => {
    const choices = unitChoices(entryId, selection, loaded.index, context)
    const toggles = Object.fromEntries(
      unitToggles(entryId, selection, loaded.index, context).map((toggle) => [toggle.key, warlord ? 1 : 0]),
    )
    const aliases = choices.map((choice) => optionAliases(choice.options, loaded, context))
    const held = wargearCounts(selection, loaded.index)
    // A choice on a model the list names, with its wargear listed beneath it, reads only those lines.
    const scopes = choices.map((choice) => {
      const path = choice.key.split('/')
      for (let depth = path.length - 1; depth >= 0; depth--) {
        const definition = loaded.index.definitions.get(path[depth]!)
        if (!definition || resolve(definition, loaded.index).type !== 'model') continue
        const names = [nameOf(definition, loaded.index.definitions), modelProfileOf(definition, loaded.index)]
        const under = names.flatMap((name) => statedUnder.get(normalized(name ?? '')) ?? [])[0]
        if (!under) break
        // An enhancement the official app prints for the whole unit is still its character's, as a Rogue Trader's
        // Fleetmaster in an Entourage whose models the list names; it joins only the lines of a model offered it.
        for (const [name, count] of unitEnhancements)
          if (choice.options.some((option) => normalized(option.name) === name)) under.set(name, count)
        const model = selectionAt(selection, path.slice(0, depth + 1))
        const own = model ? wargearCounts(model, loaded.index) : new Map<string, number>()
        return { stated: under, held: own, scoped: true }
      }
      return { stated, held, scoped: false }
    })
    // Lines a scoped model claims are not also the rest of the unit's to choose from, as a Scout Sergeant's shotgun is not a Scout's.
    // A choice offering that model still reads them, as the master vox under "4x Tempestus Scion" says which Scion carries it,
    // unless the list names its models apart, where each named model's lines already place its own wargear.
    // What the claiming model holds leaves with its lines, so a Champion's plasma pistol is not one a squadmate already has.
    const claims = scopes.flatMap((scope, at) => (scope.scoped ? [{ key: choices[at]!.key, stated: scope.stated, held: scope.held }] : []))
    const without = (from: ReadonlyMap<string, number>, taken: ReadonlyMap<string, number>) => {
      const left = new Map(from)
      for (const [name, count] of taken) {
        const rest = (left.get(name) ?? 0) - count
        if (rest > 0) left.set(name, rest)
        else left.delete(name)
      }
      return left
    }
    // A model claims only the lines it or its own choices could hold: a Chosen's Chaos icon, or an Intercessor squad's
    // grenade launcher, is still the squad's to place when the list prints it under the Champion or Sergeant.
    const holdable = (claimed: ReadonlyMap<string, number>, own: ReadonlyMap<string, number>) => {
      const names = new Set([
        ...own.keys(),
        ...choices.flatMap((_, at) =>
          scopes[at]!.stated === claimed ? [...aliases[at]!.values()].flatMap((offered) => [...offered.keys()]) : [],
        ),
      ])
      return new Map([...claimed].filter(([name]) => names.has(name)))
    }
    scopes.forEach((scope, at) => {
      if (scope.scoped) return
      const { key, options } = choices[at]!
      const namedApart = options.filter((option) => stated.has(normalized(option.name))).length > 1
      const offered = (claim: { key: string }) => !namedApart && options.some((option) => claim.key.startsWith(`${key}/${option.id}/`))
      const claimed = new Map(claims.filter((claim) => !offered(claim)).map((claim) => [claim.stated, claim.held]))
      scope.stated = [...claimed].map(([lines, own]) => holdable(lines, own)).reduce(without, stated)
      scope.held = [...claimed.values()].reduce(without, held)
    })
    const offeredBy = countBy(
      aliases.flatMap((choice) => [...new Set([...choice.values()].flatMap((names) => [...names.keys()]))]),
      (name) => name,
    )
    // Any line with wargear printed beneath it is a model's, as a "Canoptek Wraith" the official app names after its
    // datasheet, carrying the particle caster that marks its loadout.
    const modelLines = new Set([...models, ...statedUnder.keys()])
    // How many of a piece the unit's other choices could take, so a Crisis Shas'ui pair takes the two gun drones their
    // Shas'vre, who may carry one, leaves them. A choice enclosing this one, as a unit's size, offers nothing besides it.
    const roomBesides = (at: number) => (name: string) =>
      choices.reduce(
        (total, other, inner) =>
          inner === at || choices[at]!.key.startsWith(`${other.key}/`)
            ? total
            : total +
              Math.max(
                0,
                ...other.options
                  .filter((option) => aliases[inner]!.get(option.id)?.has(name))
                  .map((option) => Math.min(option.max, other.room)),
              ),
        0,
      )
    const countsAt = (
      choice: (typeof choices)[number],
      at: number,
      from: ReadonlyMap<string, ReadonlyMap<string, number>>,
      lines: ReadonlyMap<string, number>,
    ) =>
      countsForChoice(
        choice,
        from,
        lines,
        scopes[at]!.held,
        modelLines,
        offeredBy,
        (id) => optionWargear(id, loaded, context),
        roomBesides(at),
      )
    // The choices whose own lines field the models carrying them.
    const fielding = new Set<string>()
    // A model only a choice nested on it can arm, as the heavy weapon Terminator a reaper autocannon marks, is fielded by
    // what that choice states, as are the models of a group nested in this one, as Chaos Bikers with plasma guns; the
    // rest of the group divides what is left.
    const nestedBodies = (at: number) => {
      const { key, options } = choices[at]!
      const lines = scopes[at]!.stated
      const bodies = new Map<string, number>()
      const taken = new Map<string, number>()
      let besides = 0
      choices.forEach((nested, inner) => {
        if (!nested.key.startsWith(`${key}/`)) return
        const carrier = options.find((option) => nested.key.startsWith(`${key}/${option.id}/`))
        const grouped = !carrier && nested.options.every((option) => isModel(option.id, loaded.index))
        if (carrier ? !isModel(carrier.id, loaded.index) : !grouped || nested.key.slice(key.length + 1).includes('/')) return
        const elsewhere = new Set(
          aliases.flatMap((offered, other) =>
            other === inner ? [] : [...offered].flatMap(([id, names]) => (other === at && id === carrier?.id ? [] : [...names.keys()])),
          ),
        )
        let fielded = 0
        for (const names of aliases[inner]!.values()) {
          const marks = [...names].filter(([name]) => !elsewhere.has(name) && lines.has(name))
          if (!marks.length) continue
          const count = Math.min(...marks.map(([name, each]) => Math.floor(lines.get(name)! / each)))
          fielded += count
          for (const [name, each] of marks) taken.set(name, (taken.get(name) ?? 0) + count * each)
        }
        // The group's room already leaves out the nested models the unit fields.
        if (!carrier) {
          besides += Math.max(0, Math.min(nested.room, fielded) - nested.options.reduce((total, option) => total + option.count, 0))
          return
        }
        // No more of the model than it or the nested choice allows, so a second heavy weapon is reported rather than fielded.
        const most = Math.min(choices[at]!.room, Math.max(carrier.max, nested.room))
        if (!fielded) return
        bodies.set(carrier.id, Math.min(most, Math.max(bodies.get(carrier.id) ?? 0, fielded)))
        fielding.add(nested.key)
      })
      return { bodies, taken, besides }
    }
    const statedChoiceCounts = new Map(
      choices.map((choice, at) => {
        const { bodies, taken, besides } = nestedBodies(at)
        if (!bodies.size && !besides) return [choice.key, countsAt(choice, at, aliases[at]!, scopes[at]!.stated)]
        const room = choice.room - besides - [...bodies.values()].reduce((total, count) => total + count, 0)
        const rest = { ...choice, room, options: choice.options.filter((option) => !bodies.has(option.id)) }
        const others = new Map([...aliases[at]!].filter(([id]) => !bodies.has(id)))
        return [choice.key, new Map([...bodies, ...(room > 0 ? countsAt(rest, at, others, without(scopes[at]!.stated, taken)) : [])])]
      }),
    )
    // Models are counted even where only one may join, since choosing one would not place its body.
    const counted = (choice: (typeof choices)[number]) =>
      choice.room > 1 || choice.options.some((option) => isModel(option.id, loaded.index))
    const placed = new Set([...placeableNames(selection, aliases, models, unit.name, loaded), ...warlordNames])
    const fieldedKinds = new Set<string>()
    const spreadEntries: [string, Record<string, number>][] = []
    // A piece the counted choices already place is not also another choice's to take,
    // except the default of a choice on the placed model itself, as a heavy weapon
    // Terminator's accursed weapon is the one its melee choice decides.
    const spreadPlaced = (within: string, lines?: ReadonlyMap<string, number>) => {
      const pieces = new Map<string, number>()
      for (const [key, counts] of spreadEntries) {
        const at = choices.findIndex((choice) => choice.key === key)
        if (lines && scopes[at]!.stated !== lines) continue
        const names = aliases[at]
        for (const [id, count] of Object.entries(counts)) {
          if (within.startsWith(`${key}/${id}/`)) continue
          for (const [name, each] of names?.get(id) ?? []) pieces.set(name, (pieces.get(name) ?? 0) + count * each)
        }
      }
      return pieces
    }
    const spreadFor = (choice: (typeof choices)[number]): [string, Record<string, number>][] => {
      const at = choices.indexOf(choice)
      // A choice on a model another choice fields holds only as many as are fielded, as one Harlequin Player
      // with a special weapon holds one.
      const carrier = spreadEntries
        .flatMap(([key, counts]) =>
          choices
            .find((other) => other.key === key)!
            .options.filter((option) => choice.key.startsWith(`${key}/${option.id}/`))
            .map((option) => counts[option.id] ?? option.count),
        )
        .at(-1)
      const group = loaded.index.definitions.get(choice.key.split('/').at(-1)!)
      const each = group ? maximumCount(group, loaded.index) : null
      const room = carrier === undefined ? choice.room : Math.min(choice.room, carrier * (each ?? choice.room))
      // Wargear the list does not say who carries is read after the counted choices before it, so a Crisis
      // Shas'vre's drones are the ones its Shas'ui do not take.
      // A model the list names reads only what the choices before it placed from its own lines, as a Carnifex's second arm
      // takes the crushing claws its first arm leaves.
      const follows = spreadEntries.length > 0 && !choice.options.some((option) => isModel(option.id, loaded.index))
      const placedBefore = follows
        ? spreadPlaced(choice.key, scopes[at]!.scoped ? scopes[at]!.stated : undefined)
        : new Map<string, number>()
      const counts = follows
        ? countsForChoice(
            { ...choice, room },
            aliases[at]!,
            without(scopes[at]!.stated, placedBefore),
            without(scopes[at]!.held, placedBefore),
            modelLines,
            offeredBy,
            (id) => optionWargear(id, loaded, context),
            roomBesides(at),
          )
        : (statedChoiceCounts.get(choice.key) ?? new Map<string, number>())
      const explicit = counts.size > 0
      // A model the list does not count keeps the body a choice gave it: the cyclone
      // missile launcher brings its Terminator, and counting none would take it away.
      // A list naming every body in the group by kind, nested specialists included,
      // says what each model is: the rest are left out on purpose, and the weapons it
      // lists are no longer evidence of more bodies.
      if (choice.options.some((option) => isModel(option.id, loaded.index))) {
        const named = (option: { name: string }) => statedLines.get(normalized(option.name)) ?? 0
        const bodies = choices
          .filter((other) => other === choice || other.key.startsWith(`${choice.key}/`))
          .flatMap((other) => other.options)
          .filter((option) => isModel(option.id, loaded.index))
          .reduce((total, option) => total + named(option), 0)
        const groupNamed = groupKind(choice.name)
        const kindBodies = !bodies && groupNamed ? (stated.get(groupNamed) ?? 0) : 0
        let asked =
          bodies >= choice.room
            ? new Map(choice.options.map((option) => [option.id, named(option)]))
            : kindBodies
              ? kindCounts(
                  // What a first read fielded is its choice, not a default the second must keep.
                  choice.options.map((option) => (earlier[choice.key]?.[option.id] === undefined ? option : { ...option, count: 0 })),
                  counts,
                  kindBodies,
                )
              : explicit
                ? counts
                : null
        if (kindBodies) fieldedKinds.add(groupNamed!)
        // The official app names a model by its kind alone, as an "Eradicator" for the Eradicator with Multi-melta its wargear marks.
        // A kind with no option here is the model the unit is sized by, as the Kroot Farstalker the Pech'ra carrier is one of.
        for (const variant of bodies >= choice.room ? choice.options : []) {
          const kind = normalized(variant.name.replace(/\s+(?:w\/|with)\s*.+$/i, ''))
          // "With Jump Packs" names the standard model, while "w/ Plasma Pistol" names its loadout.
          const base =
            choice.options.find((option) => option !== variant && normalized(option.name) === kind) ??
            choice.options.find(
              (option) =>
                option !== variant &&
                modelLoadout.test(variant.name) &&
                !modelLoadout.test(option.name) &&
                normalized(option.name.replace(/\s+with\s+.+$/i, '')) === kind,
            )
          if (asked!.get(variant.id) || !counts.get(variant.id)) continue
          if (!base) {
            if (statedLines.has(kind)) asked!.set(variant.id, Math.min(counts.get(variant.id)!, statedLines.get(kind)!))
            continue
          }
          const moved = Math.min(counts.get(variant.id)!, asked!.get(base.id)!)
          asked!.set(base.id, asked!.get(base.id)! - moved)
          asked!.set(variant.id, moved)
        }
        if (!asked?.size) return []
        // A group nested in another fields only the bodies its squadmates' loadouts leave, so a Plague Marine
        // squad's second plasma gun, with no body left to take it, is its Champion's. Only a loadout marked by
        // wargear no nested model holds counts, as a heavy plague weapon does and a Chaos Biker's chainsword,
        // which his meltagun squadmates also carry, does not; nor does a model the list counts by its own line.
        const enclosing = choices.findIndex(
          (other) => choice.key.startsWith(`${other.key}/`) && !choice.key.slice(other.key.length + 1).includes('/'),
        )
        const around = spreadEntries.find(([key]) => key === choices[enclosing]?.key)?.[1]
        const squad = around && selectionAt(selection, choices[enclosing]!.key.split('/'))
        if (squad) {
          const total = (values: Iterable<number>) => [...values].reduce((sum, value) => sum + value, 0)
          const nested = new Set(
            choices.flatMap((other, inner) =>
              other.key === choice.key || other.key.startsWith(`${choice.key}/`)
                ? [...aliases[inner]!.values()].flatMap((names) => [...names.keys()])
                : [],
            ),
          )
          const marked = choices[enclosing]!.options.filter(
            (option) =>
              !statedLines.has(normalized(option.name)) &&
              [...(aliases[enclosing]!.get(option.id)?.keys() ?? [])].some((name) => stated.has(name) && !nested.has(name)),
          )
          let over = total(asked.values()) - (modelCountOf(squad, loaded.index) - total(marked.map((option) => around[option.id] ?? 0)))
          asked = new Map(asked)
          for (const [id, count] of [...asked].toSorted((left, right) => right[1] - left[1])) {
            const cut = Math.max(0, Math.min(count, over))
            asked.set(id, count - cut)
            over -= cut
          }
        }
        // Bodies that fill the group leave none for the model the unit is sized by.
        const full = [...asked.values()].reduce((total, count) => total + count, 0) >= choice.room
        const fielded = full ? choice.options.map((option) => [option.id, asked.get(option.id) ?? 0] as const) : [...asked]
        return [[choice.key, Object.fromEntries(fielded.map(([id, count]) => [id, Math.min(choice.room, count)]))]]
      }
      const spread = new Map(
        choice.options.map((option) => [option.id, Math.min(room, counts.get(option.id) ?? (explicit ? 0 : option.count))]),
      )
      // Every carrier of a required choice holds one, so those the list leaves unsaid keep the default, as heavy weapon
      // Terminators whose fists a list does not name. Carriers this choice's own lines field are not unsaid: a cyclone
      // the squad cannot take is reported, not swapped for another weapon.
      const unsaid =
        choice.least === undefined || fielding.has(choice.key) ? 0 : room - [...spread.values()].reduce((total, count) => total + count, 0)
      const fallback =
        choice.options.find((option) => option.default) ?? choice.options.toSorted((left, right) => right.count - left.count)[0]
      if (unsaid > 0 && fallback) spread.set(fallback.id, spread.get(fallback.id)! + unsaid)
      return [[choice.key, Object.fromEntries(spread)]]
    }
    for (const choice of choices.filter(counted)) spreadEntries.push(...spreadFor(choice))
    // A weapon spread or choice under a model the list leaves out would only bring that model back, including one a first
    // read left out, which a second read no longer offers a count for.
    const absent = [...Object.entries(earlier), ...spreadEntries].flatMap(([key, counts]) =>
      Object.entries(counts).flatMap(([id, count]) => (count === 0 && isModel(id, loaded.index) ? [`${key}/${id}/`] : [])),
    )
    // A line stated under its model is that model's alone, as a heavy weapon Terminator's power fist is not a squadmate's.
    // A piece another one-pick choice took is not also this one's, so a Battle Sisters Squad's one meltagun is the
    // special weapon Sister's, who must take one, and the Sister who may take a heavy weapon takes the multi-melta.
    // A choice nested in another decides what that one holds, so the two spend nothing against each other.
    const taken: { at: number; pieces: Map<string, number> }[] = []
    const spentBesides = (at: number) => {
      const spent = new Map<string, number>()
      const { key } = choices[at]!
      for (const { at: other, pieces } of taken) {
        const otherKey = choices[other]!.key
        if (scopes[other]!.stated !== scopes[at]!.stated || key.startsWith(`${otherKey}/`) || otherKey.startsWith(`${key}/`)) continue
        for (const [name, count] of pieces) spent.set(name, (spent.get(name) ?? 0) + count)
      }
      return spent
    }
    const leftFor = (at: number, id: string) => {
      const pieces = scopes[at]!.scoped ? new Map<string, number>() : spreadPlaced(choices[at]!.key)
      const spent = spentBesides(at)
      return [...(aliases[at]!.get(id) ?? [])].some(
        ([name]) => (scopes[at]!.stated.get(name) ?? 0) > (pieces.get(name) ?? 0) + (spent.get(name) ?? 0),
      )
    }
    const singlePicks = new Map<string, string>()
    const statedPicks = new Set<string>()
    for (const at of [...choices.keys()].toSorted((left, right) => Number(choices[left]!.optional) - Number(choices[right]!.optional))) {
      const choice = choices[at]!
      if (counted(choice)) continue
      // An optional choice takes nothing the list gives it no count for.
      const counts = [...(statedChoiceCounts.get(choice.key) ?? [])].filter(
        ([id, count]) => (!choice.optional || count > 0) && (count === 0 || leftFor(at, id)),
      )
      // A choice enclosing this one offers its options only through it, so a Lieutenant's ceramite fists are his melee
      // choice's, and the master-crafted power weapon he lists takes his bolter's place.
      const apart = countBy(
        aliases.flatMap((offered, inner) =>
          inner !== at && (choices[inner]!.key.startsWith(`${choice.key}/`) || choice.key.startsWith(`${choices[inner]!.key}/`))
            ? []
            : [...new Set([...offered.values()].flatMap((names) => [...names.keys()]))],
        ),
        (name) => name,
      )
      const found = singleChoice(choice.options, aliases[at]!, new Map(counts), scopes[at]!.stated, offeredBy, apart)
      if (found) {
        // A model the list leaves out carries nothing, so its choices take no piece from a squadmate's.
        const pieces = new Map([...(aliases[at]!.get(found) ?? [])].filter(([name]) => scopes[at]!.stated.has(name)))
        if (!absent.some((prefix) => choice.key.startsWith(prefix))) taken.push({ at, pieces })
        singlePicks.set(choice.key, found)
        statedPicks.add(choice.key)
        continue
      }
      // An optional default whose pieces another choice took is let go, so the group beside it can hold what the list states.
      const spent = spentBesides(at)
      const given = choice.chosen && [...(aliases[at]!.get(choice.chosen)?.keys() ?? [])].some((name) => spent.has(name))
      if (choice.optional && given && !leftFor(at, choice.chosen)) singlePicks.set(choice.key, '')
      else if (choice.chosen) singlePicks.set(choice.key, choice.chosen)
    }
    // Of choices in a group that holds one, the one the list states takes it, so a Battle Sister's heavy bolter puts
    // down the special weapon her other choice would default to.
    for (const choice of choices) {
      if (!choice.optional || statedPicks.has(choice.key) || !singlePicks.get(choice.key)) continue
      const parent = choice.key.slice(0, choice.key.lastIndexOf('/'))
      const group = loaded.index.definitions.get(parent.split('/').at(-1)!)
      const sibling = (other: (typeof choices)[number]) =>
        statedPicks.has(other.key) && other.key.startsWith(`${parent}/`) && !other.key.slice(parent.length + 1).includes('/')
      if (group && resolve(group, loaded.index).type === undefined && maximumCount(group, loaded.index) === 1 && choices.some(sibling))
        singlePicks.set(choice.key, '')
    }
    const pick = {
      entryId,
      catalogueId,
      models: keptSize ? statedSize! : (built?.size.models ?? 1),
      choices: Object.fromEntries(
        choices.flatMap((choice) =>
          singlePicks.has(choice.key) && !absent.some((prefix) => choice.key.startsWith(prefix))
            ? [[choice.key, singlePicks.get(choice.key)!]]
            : [],
        ),
      ),
      spreads: Object.fromEntries(spreadEntries.filter(([key]) => !absent.some((prefix) => key.startsWith(prefix)))),
      toggles,
      attachedTo: undefined as number | undefined,
      ...(unit.nickname ? { nickname: unit.nickname } : {}),
      ...(unit.note ? { note: unit.note } : {}),
    }
    return { pick, placed, fieldedKinds }
  }
  const first = pickFrom(built?.selection ?? { id: entryId, count: 1 })
  // Read again from the unit as first picked: a choice can open another, as a Trygon's
  // Character upgrade opens its enhancements, and a default the list swaps away no longer
  // accounts for what it states, as a Lord Commissar's power weapon taken for a power fist.
  // Building is most of an import's time, so a read or build that would repeat the last one is skipped.
  const opened = buildUnit(entryId, loaded.index, first.pick.models, first.pick.choices, { ...context, spreads: first.pick.spreads })
  const reopened = opened && JSON.stringify(opened.selection) !== JSON.stringify(built?.selection)
  const { pick, placed, fieldedKinds } = opened && reopened ? pickFrom(opened.selection, first.pick.spreads) : first
  const toggles = pick.toggles

  // Only the unit the pick builds says what was kept: an option the datasheet offers can
  // still be left off it, as a heavy weapon is when its model is not in the squad.
  const imported =
    pick === first.pick || JSON.stringify(pick) === JSON.stringify(first.pick)
      ? opened
      : buildUnit(entryId, loaded.index, pick.models, pick.choices, { ...context, spreads: pick.spreads })
  const carried = imported ? carriedNames(imported.selection, loaded.index) : new Set<string>()
  // What VS Data's unit carries that no option takes away is carried where the catalogue names it nowhere, as a
  // Solitaire's flip belt; a piece the catalogue does name was placed or lost with its option.
  const vsUnit = vsUnitIdOf(loaded, catalogueId, entryId)
  const definitions = vsDefinitionsOf(loaded)
  const startsWith = vsUnit && definitions ? vsFixedWargearNames(definitions, vsUnit) : []
  for (const option of startsWith) if (!respelled.has(spellingKey(normalized(option)))) carried.add(withoutArticle(option))
  const unplaced = [...stated.keys()]
    .filter(
      (name) =>
        !isCarried(name, carried) &&
        !warlordNames.has(name) &&
        !namedForUnit(name) &&
        !fieldedKinds.has(name) &&
        name !== normalized(unit.name),
    )
    .map((name) => {
      const label = labels.get(name) ?? name
      const reason = placed.has(name)
        ? DROPPED_REASON
        : unplacedChoiceReason(label, { reach: importReachOf(loaded), catalogueId, detachmentIds, names: appNames, removed })
      return { name: label, reason }
    })
  // A lone line nothing in the catalogue answers to is the player's note, not wargear the unit lost.
  const noteAt = unplaced.findIndex(
    (choice) => normalized(choice.name) === normalized(unit.noteOrWargear ?? '') && choice.reason.startsWith('nothing in'),
  )
  if (noteAt >= 0) {
    unplaced.splice(noteAt, 1)
    pick.note = textNote([unit.noteOrWargear!, ...(pick.note ? [pick.note] : [])])
  }
  for (const line of unit.unread ?? []) unplaced.push({ name: line, reason: 'this line is not understood by the text importer' })
  // A crown this datasheet cannot wear, and a squad size it does not field, are both
  // choices the list states and this build could not take.
  if (warlord && !Object.keys(toggles).length) unplaced.push({ name: 'Warlord', reason: WARLORD_REASON })
  if (statedSize !== undefined && built && built.size.models !== statedSize) {
    unplaced.push({ name: `${statedSize} models`, reason: squadSizeReason(built.size) })
  }
  return { pick, unplaced, keptSize }
}

/**
 * A group's options brought to the bodies the list states for it: those its wargear marks
 * keep their count, and the defaults it does not mark give way to them or make up the rest.
 * An option the group fields none of by default is not a default, so a group that fills
 * itself with a model outside its options, as Tempestus Aquilons do, keeps the rest there.
 */
function kindCounts(options: readonly { id: string; count: number }[], marked: ReadonlyMap<string, number>, bodies: number) {
  const counts = new Map(options.map((option) => [option.id, marked.get(option.id) ?? option.count]))
  const defaults = options
    .filter((option) => !marked.has(option.id) && option.count > 0)
    .toSorted((left, right) => right.count - left.count)
  let rest = bodies - [...counts.values()].reduce((total, count) => total + count, 0)
  for (const option of defaults) {
    const change = Math.max(rest, -counts.get(option.id)!)
    counts.set(option.id, counts.get(option.id)! + change)
    rest -= change
  }
  return counts
}

const isModel = (id: string, index: LoadedCatalogue['index']) => {
  const definition = index.definitions.get(id)
  return definition !== undefined && resolve(definition, index).type === 'model'
}

/** Every name a built unit holds something under, leaving out what it holds none of. */
function carriedNames(selection: Selection, index: LoadedCatalogue['index']) {
  const found = new Set<string>()
  const walk = (node: Selection) => {
    const definition = index.definitions.get(node.id)
    if (!definition || (node.count ?? 1) <= 0) return
    const target = resolve(definition, index)
    const profile = target.type === 'model' ? modelProfileOf(definition, index) : undefined
    // A datacard can name the weapons an entry's profiles hold, as Lady Malys's "Melee Weapons" holds a blade and a fan.
    // A model's own weapons and abilities can be wargear another builder lists, as Azrael's Lion Helm.
    const weapons =
      target.type === 'model'
        ? (target.profiles ?? []).flatMap((held) => (held.typeName !== 'Unit' && held.name) || [])
        : (target.profiles ?? []).flatMap((held) => held.name?.replace(/^➤\s*/, '').replace(/\s+-\s+.+$/, '') ?? [])
    // A group holds nothing itself, though it is often named after its default, as a Lord Commissar's "Power Weapon" holds a power fist.
    // It does field the kind of model it counts, as "9 Traitor Guardsmen" fields Traitor Guardsmen.
    const kind = target.type === undefined ? groupKind(nameOf(definition, index.definitions)) : undefined
    if (kind && node.selections?.some((child) => (child.count ?? 1) > 0)) found.add(kind)
    const names =
      target.type === undefined
        ? []
        : [nameOf(definition, index.definitions), target.name, profile, ...weapons, ...grantedKeywords(definition, target, index)]
    for (const name of names) {
      if (!name) continue
      found.add(withoutArticle(name))
      found.add(withoutArticle(upgradeName(name.replace(modelLoadout, ''))))
      // A model named for what it carries, as a "Wulfen w/Death Totem", carries it.
      const loadout = target.type === 'model' ? name.match(modelLoadout)?.[1] : undefined
      if (loadout) found.add(withoutArticle(loadout))
      if (target.type === 'model') for (const alias of modelAliases(name)) found.add(withoutArticle(alias))
      else for (const alias of nameVariants(name)) found.add(withoutArticle(alias))
      // A piece the catalogue names for two weapons carries each, as a Techmarine's "Omnissian Power Axe and Servo-arm"
      // or a Captain in Gravis Armour's "Boltstorm Gauntlet, Powerfist, and Relic weapon".
      const parts = name.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
      if (target.type !== 'model' && parts.length > 1) for (const part of parts) found.add(withoutArticle(part))
    }
    node.selections?.forEach(walk)
  }
  walk(selection)
  return found
}

/** The one melee weapon every model of a datasheet starts with, or null where they start with several or none. */
function soleDefaultMelee(
  entryId: string,
  index: LoadedCatalogue['index'],
  context: { primaryCatalogueId: string; roster: readonly Selection[] },
) {
  const names = new Set<string>()
  const walk = (node: Selection) => {
    const definition = index.definitions.get(node.id)
    const target = definition && resolve(definition, index)
    const linked = (target?.infoLinks ?? []).flatMap((link) => (link.type === 'profile' ? [index.shared.get(link.targetId)] : []))
    if (
      definition &&
      target?.type === 'upgrade' &&
      [...(target.profiles ?? []), ...linked].some((held) => held && 'typeName' in held && held.typeName === 'Melee Weapons')
    )
      names.add(normalized(nameOf(definition, index.definitions)))
    node.selections?.forEach(walk)
  }
  const built = buildUnit(entryId, index, undefined, {}, context)
  if (built) walk(built.selection)
  return names.size === 1 ? [...names][0]! : null
}

/** The keywords an upgrade gives its unit, which the official app prints in place of the upgrade, as Steel Hammer's "Keywords: Character". */
function grantedKeywords(definition: Definition, target: Definition, index: LoadedCatalogue['index']) {
  // A Trygon's Character upgrade grants it in a group that also makes it the primary keyword.
  const modifiers = [definition, target].flatMap((source) => [
    ...(source.modifiers ?? []),
    ...(source.modifierGroups ?? []).flatMap((group) => group.modifiers ?? []),
  ])
  return modifiers.flatMap((modifier) => {
    if (modifier.field !== 'category' || modifier.type !== 'add' || typeof modifier.value !== 'string') return []
    const keyword = index.categories.get(modifier.value)?.name
    return keyword ? [normalized(keyword)] : []
  })
}

const withoutArticle = (name: string) => normalized(name).replace(/^the /, '')

/** Whether a built unit holds a stated name, however spelled, including Warmind's "Splinter Pistol and 1 Razorflail" for a loadout that holds both. */
function isCarried(name: string, carried: ReadonlySet<string>) {
  const keys = new Set([...carried].map(spellingKey))
  const has = (piece: string) => keys.has(spellingKey(withoutArticle(piece)))
  const parts = name.split(/\s+and\s+(?:\d+\s+)?/)
  return has(name) || (parts.length > 1 && parts.every(has))
}

/**
 * Every kind of model a datasheet can field, by entry and stat-line name, so stated model lines size the squad.
 * Exporters can name a "Recon Trooper w/ Long-las" by the model alone.
 */
function modelNames(entryId: string, index: LoadedCatalogue['index']) {
  const names = new Set<string>()
  eachDefinition([entryId], index, (definition, target) => {
    const kind = groupKind(nameOf(definition, index.definitions))
    if (kind && childrenOf(definition, index).some((child) => resolve(child.definition, index).type === 'model')) names.add(kind)
    if (target.type !== 'model') return
    for (const name of [nameOf(definition, index.definitions), modelProfileOf(definition, index)]) {
      if (!name) continue
      for (const alias of modelAliases(name)) names.add(alias)
    }
  })
  return names
}

/** Each model a datasheet fields, by its name, stat line and kinds, and the wargear it can carry keyed by spellingKey. */
function modelLoadouts(entryId: string, index: LoadedCatalogue['index']) {
  const found: { name: string; profile: string; kinds: string[]; pieces: Set<string> }[] = []
  eachDefinition([entryId], index, (definition, target) => {
    if (target.type !== 'model') return
    const pieces = new Set<string>()
    eachDefinition([definition.id], index, (held, heldTarget) => {
      if (heldTarget.type === 'upgrade') for (const name of nameVariants(nameOf(held, index.definitions))) pieces.add(spellingKey(name))
    })
    const name = normalized(nameOf(definition, index.definitions))
    found.push({ name, profile: normalized(modelProfileOf(definition, index) ?? ''), kinds: modelAliases(name), pieces })
  })
  return found
}

function recordSpelling(names: Map<string, string | null>, key: string, name: string) {
  names.set(key, names.has(key) && names.get(key) !== name ? null : name)
}

/** A datasheet's names keyed by spellingKey, as BSData's "Relic Great Axe" is the app's "Relic Greataxe"; null where two collide. */
function respelledNames(entryId: string, index: LoadedCatalogue['index']) {
  const names = new Map<string, string | null>()
  const prefixed: [string, string][] = []
  const root = index.definitions.get(entryId)
  const unitWords = new Set(root ? normalized(nameOf(root, index.definitions)).split(' ').flatMap(nameVariants) : [])
  eachDefinition([entryId], index, (definition, target) => {
    // A model also goes by its stat line's name, as a Talonstrike Kill Team's "Kill Team Intercessor w/ Jump Pack".
    const profile = target.type === 'model' ? modelProfileOf(definition, index) : null
    for (const name of new Set([nameOf(definition, index.definitions), target.name ?? '', profile ?? ''].filter(Boolean).map(normalized))) {
      const key = spellingKey(name)
      recordSpelling(names, key, name)
      // The catalogue can name a piece after its unit where a list does not, as a Gladiator Lancer's "Lancer laser destroyer".
      const words = name.split(' ')
      const at = words.findIndex((word, position) => !unitWords.has(word) || position === words.length - 1)
      if (at > 0) prefixed.push([spellingKey(words.slice(at).join(' ')), name])
      // The official app can name a model without its unit's last words, as a Paragon Warsuit is a "Paragon".
      if (target.type === 'model')
        for (let end = words.length - 1; end > 0 && unitWords.has(words[end]!); end--)
          prefixed.push([spellingKey(words.slice(0, end).join(' ')), name])
      // And by its kind without the unit's first words, as a Terminator Assault Squad's "Assault Terminator w/ Twin Lightning Claws" is a "Terminator".
      const kind = name.replace(modelLoadout, '').split(' ')
      const from = kind.findIndex((word, position) => !unitWords.has(word) || position === kind.length - 1)
      if (target.type === 'model' && from > 0 && kind.length < words.length)
        prefixed.push([spellingKey(kind.slice(from).join(' ')), kind.join(' ')])
    }
    if (target.type !== 'model') return
    // BSData can rename a model's stat line and keep an older spelling on its entry, as Hellions' "Heliarch" prints as "Helliarch".
    const statLines = [
      ...(target.profiles ?? []).filter((held) => held.typeName === 'Unit'),
      ...(target.infoLinks ?? []).filter((link) => {
        const linked = link.type === 'profile' ? index.shared.get(link.targetId) : undefined
        return linked && 'typeName' in linked && linked.typeName === 'Unit'
      }),
    ]
    for (const renamed of statLines.flatMap((line) => line.modifiers ?? []).flatMap(nameSetBy))
      prefixed.push([spellingKey(normalized(renamed)), normalized(nameOf(definition, index.definitions))])
  })
  // Only where the catalogue's own names leave the key free; two such names for one key mean neither.
  const unprefixed = new Map<string, string | null>()
  for (const [key, name] of prefixed) recordSpelling(unprefixed, key, name)
  for (const [key, name] of unprefixed) if (!names.has(key)) names.set(key, name)
  return names
}

/** Models the catalogue names for wargear only they carry, keyed by whose it is, as Gaunt's Ghosts' "Colm Corbec" is a "Tanith Ghost w/ Corbec's hot-shot lascarbine". */
function bearerNames(entryId: string, index: LoadedCatalogue['index']) {
  const names = new Map<string, string | null>()
  eachDefinition([entryId], index, (definition, target) => {
    if (target.type !== 'model') return
    const name = normalized(nameOf(definition, index.definitions))
    const owner = name.match(/\s(?:w\/|with)\s*(.+?)'s\s/)?.[1]
    if (!owner) return
    const key = spellingKey(owner)
    recordSpelling(names, key, name)
  })
  return names
}

/** The name a modifier always gives what it modifies. */
const nameSetBy = (modifier: Modifier) =>
  modifier.field === 'name' &&
  modifier.type === 'set' &&
  !modifier.conditions?.length &&
  !modifier.conditionGroups?.length &&
  typeof modifier.value === 'string'
    ? [modifier.value]
    : []

/** What a datasheet's Warlord entries are renamed to, such as "Militarum Tempestus Warlord", which exporters list as wargear. */
function warlordAliases(entryId: string, index: LoadedCatalogue['index']) {
  const names = new Set<string>()
  const seen = new Set<string>()
  const walk = (definition: Definition, inWarlord: boolean) => {
    if (seen.has(definition.id)) return
    seen.add(definition.id)
    const target = resolve(definition, index)
    const warlord = inWarlord || isRosterToggle(target.name ?? definition.name)
    if (warlord) {
      for (const name of (definition.modifiers ?? []).flatMap(nameSetBy)) names.add(normalized(name))
    }
    for (const child of childrenOf(definition, index)) walk(child.definition, warlord)
  }
  const root = index.definitions.get(entryId)
  if (root) walk(root, false)
  return names
}

/** Each option under every name a list could call it by, its own and the wargear taking it brings, with how many one option holds. */
function optionAliases(
  options: readonly { id: string; name: string }[],
  loaded: LoadedCatalogue,
  context: { primaryCatalogueId: string; roster: readonly Selection[] },
) {
  return new Map(
    options.map((option) => {
      const selection = defaultSelection(option.id, loaded.index, context)
      // A model named for what it carries answers to it, as a "Battle Sister w/ Simulacrum Imperialis" is a "Simulacrum Imperialis".
      const loadout = isModel(option.id, loaded.index) ? option.name.match(modelLoadout)?.[1] : undefined
      const names = new Map([option.name, upgradeName(option.name), ...(loadout ? [loadout] : [])].map((name) => [normalized(name), 1]))
      for (const [name, count] of selection ? wargearCounts(selection, loaded.index) : []) names.set(name, count)
      // A loadout also answers to the swaps it holds, as a Watchmaster's plasma pistol is taken through "Laspistol and chainsword".
      if (!isModel(option.id, loaded.index)) {
        eachDefinition([option.id], loaded.index, (definition, target) => {
          if (target.type === undefined) return
          for (const name of nameVariants(nameOf(definition, loaded.index.definitions))) if (!names.has(name)) names.set(name, 1)
          for (const keyword of grantedKeywords(definition, target, loaded.index)) if (!names.has(keyword)) names.set(keyword, 1)
          // And to the weapons its profiles print, as "Particle caster and voidblade" holds a particle caster and a voidblade.
          for (const profile of target.profiles ?? []) {
            if (!/weapon/i.test(profile.typeName ?? '') || !profile.name) continue
            const name = normalized(profile.name.replace(/^➤\s*/, '').replace(/\s+-\s+.+$/, ''))
            if (!names.has(name)) names.set(name, 1)
          }
        })
      }
      return [option.id, names]
    }),
  )
}

/**
 * Every name this unit can answer to: the models and equipment it holds, and every
 * option it is still offered.
 *
 * A stated name outside this set is one the import cannot place anywhere, which is
 * worth saying rather than quietly leaving the datasheet's default in its place.
 */
function placeableNames(
  selection: Selection,
  aliases: readonly ReadonlyMap<string, ReadonlyMap<string, number>>[],
  models: ReadonlySet<string>,
  unitName: string,
  loaded: LoadedCatalogue,
) {
  const names = new Set([normalized(unitName), ...models])
  for (const choice of aliases) for (const option of choice.values()) for (const name of option.keys()) names.add(name)
  for (const piece of wargearOf(selection, loaded.index)) names.add(normalized(piece.name))
  const walk = (node: Selection) => {
    const definition = loaded.index.definitions.get(node.id)
    if (definition) names.add(normalized(nameOf(definition, loaded.index.definitions)))
    for (const child of node.selections ?? []) walk(child)
  }
  walk(selection)
  return names
}

/**
 * The option a one-pick choice takes. A name no other choice offers decides it, so a
 * hull lascannon is not read as one of the heavy bolters the sponsons account for;
 * failing that, a name only the choices enclosing or nested in this one also offer.
 */
function singleChoice(
  options: readonly { id: string }[],
  aliases: ReadonlyMap<string, ReadonlyMap<string, number>>,
  counts: ReadonlyMap<string, number>,
  stated: ReadonlyMap<string, number>,
  offeredBy: ReadonlyMap<string, number>,
  offeredApart: ReadonlyMap<string, number>,
) {
  // A zero says the rest of the unit accounts for every one stated, as the squad's
  // splinter pistols do when only the leader's blast pistol is hers.
  const candidates = options.filter((option) => (counts.get(option.id) ?? 0) > 0)
  const exclusive = (offers: ReadonlyMap<string, number>) =>
    candidates.find((option) => [...(aliases.get(option.id)?.keys() ?? [])].some((name) => offers.get(name) === 1 && stated.has(name)))
  return (exclusive(offeredBy) ?? exclusive(offeredApart) ?? candidates[0])?.id
}

function countsForChoice(
  {
    options,
    room,
  }: { options: readonly { id: string; name: string; count: number; min: number; max: number; default?: boolean }[]; room: number },
  aliases: ReadonlyMap<string, ReadonlyMap<string, number>>,
  stated: ReadonlyMap<string, number>,
  held: ReadonlyMap<string, number>,
  models: ReadonlySet<string>,
  offeredBy: ReadonlyMap<string, number>,
  wargearOfOption: (id: string) => ReadonlyMap<string, number>,
  besides: (name: string) => number,
) {
  const owners = countBy(
    [...aliases.values()].flatMap((names) => [...names.keys()]),
    (name) => name,
  )

  // The fewest any distinctive name allows: a lasgun the sergeant also carries is
  // stated for more models than took the option that brings one. What the rest of the
  // unit already carries is not this choice's to claim, so troopers' lasguns are not
  // vox-casters; a name nobody else carries says it best.
  const inChoice = (name: string) => options.reduce((total, option) => total + option.count * (aliases.get(option.id)?.get(name) ?? 0), 0)
  const distinctiveCounts = new Map<string, number>()
  // A model replacing a squadmate keeps what that squadmate carried, so a bolt pistol the
  // rest of the unit also holds cannot rule out the Berzerker who swapped his chainblade.
  // Such a model takes only what no other choice could hold instead: a plasma pistol may
  // be the Champion's, an eviscerator only a Berzerker's.
  const undecided = new Set<string>()
  for (const option of options) {
    const owned = [...(aliases.get(option.id) ?? [])]
      .filter(([name]) => owners.get(name) === 1 && stated.has(name))
      .map(([name, each]) => ({ name, elsewhere: Math.max(0, (held.get(name) ?? 0) - inChoice(name)), stated: stated.get(name)!, each }))
    // What the option is and holds says how many took it better than a swap it merely allows, as a cyclone
    // Terminator's launchers count him where the thunder hammer he could take instead does not.
    const pieces = wargearOfOption(option.id)
    const labels = new Set([option.name, upgradeName(option.name), option.name.match(modelLoadout)?.[1] ?? ''].map(normalized))
    const holds = owned.filter((name) => pieces.has(name.name) || labels.has(name.name))
    const marks = holds.length ? holds : owned
    const alone = marks.filter((name) => name.elsewhere === 0)
    const distinctive = (alone.length ? alone : marks).map(({ elsewhere, stated: count, each }) =>
      Math.ceil(Math.max(0, count - elsewhere) / Math.max(1, each)),
    )
    if (!distinctive.length) continue
    distinctiveCounts.set(option.id, Math.min(...distinctive))
    if (!alone.length && !distinctiveCounts.get(option.id) && models.has(normalized(option.name))) undecided.add(option.id)
  }
  // Wargear a choice of several has no room for is left to another, as a Crisis Shas'vre takes the drones its Shas'ui
  // cannot, and a Rhino's second combi-bolter is its own rather than one its wargear adds. What no other choice offers
  // goes first, as a Talos's liquifier guns before the macro-scalpels its other arm can take, then the fewest, so a
  // squad's one axe stays beside the spears that overflow it.
  if (room > 1) {
    const wargear = options.filter((option) => distinctiveCounts.has(option.id) && !models.has(normalized(option.name)))
    const shared = (option: { id: string }) =>
      Math.min(...[...(aliases.get(option.id)?.keys() ?? [])].filter((name) => stated.has(name)).map((name) => offeredBy.get(name) ?? 1))
    let free =
      room - [...distinctiveCounts].reduce((total, [id, count]) => total + (wargear.some((option) => option.id === id) ? 0 : count), 0)
    const placing = wargear.toSorted(
      (left, right) => shared(left) - shared(right) || distinctiveCounts.get(left.id)! - distinctiveCounts.get(right.id)!,
    )
    // What no other choice has room for is placed here first, when the others can hold the rest; a list stating more
    // than the unit holds keeps the order above.
    const elsewhere = (option: (typeof options)[number]) =>
      Math.min(
        distinctiveCounts.get(option.id)!,
        Math.max(0, ...[...(aliases.get(option.id) ?? [])].filter(([name]) => stated.has(name)).map(([name]) => besides(name))),
      )
    const forced = (option: (typeof options)[number]) => distinctiveCounts.get(option.id)! - elsewhere(option)
    const placed = new Map<string, number>()
    const fitting = placing.reduce((total, option) => total + distinctiveCounts.get(option.id)! - elsewhere(option), 0) <= free
    // Where the rest could go either way, the datasheet's default stays here, as a cyclone Terminator's power fist.
    const settling = fitting ? placing.toSorted((left, right) => Number(!left.default) - Number(!right.default)) : placing
    for (const [share, order] of [
      [fitting ? forced : () => 0, placing],
      [(option: (typeof options)[number]) => distinctiveCounts.get(option.id)!, settling],
    ] as const)
      for (const option of order) {
        const before = placed.get(option.id) ?? 0
        const fits = Math.max(0, Math.min(share(option), option.max, before + free) - before)
        placed.set(option.id, before + fits)
        free -= fits
      }
    for (const [id, count] of placed) distinctiveCounts.set(id, count)
  }
  if (!distinctiveCounts.size) {
    const named = new Map(
      options.flatMap((option) => {
        const count = stated.get(normalized(option.name))
        return count === undefined ? [] : [[option.id, count]]
      }),
    )
    return named.size ? named : (combinedCounts(options, room, models, wargearOfOption, stated, held) ?? named)
  }

  // A name several options share can be left over once the distinctive ones are counted,
  // as a Raider list's meltaguns are when both loadouts holding one also hold a power fist.
  // The option holding most of what is left takes it, if the list states all it holds
  // and the choice has room left for it.
  const isStated = (name: string) => nameVariants(name).some((variant) => stated.has(variant))
  const leftOver = (name: string) =>
    (stated.get(name) ?? 0) -
    Math.max(0, (held.get(name) ?? 0) - inChoice(name)) -
    [...distinctiveCounts].reduce((total, [id, count]) => total + count * (aliases.get(id)?.get(name) ?? 0), 0)
  for (;;) {
    const [best] = options
      .filter((option) => !distinctiveCounts.has(option.id) || undecided.has(option.id))
      .filter((option) => [...(aliases.get(option.id)?.keys() ?? [])].every((name) => owners.get(name) === 1 || isStated(name)))
      .map((option) => ({
        option,
        names: [...(aliases.get(option.id) ?? [])].filter(
          ([name]) => owners.get(name)! > 1 && leftOver(name) > 0 && (!undecided.has(option.id) || offeredBy.get(name) === 1),
        ),
      }))
      .filter(({ names }) => names.length)
      .sort((left, right) => right.names.length - left.names.length)
    const free = room - [...distinctiveCounts.values()].reduce((total, count) => total + count, 0)
    if (!best || free <= 0) return distinctiveCounts
    undecided.delete(best.option.id)
    distinctiveCounts.set(best.option.id, Math.min(free, ...best.names.map(([name, each]) => Math.floor(leftOver(name) / each))))
  }
}

/** The wargear an option brings, each piece under its one catalogue name. */
function optionWargear(id: string, loaded: LoadedCatalogue, context: { primaryCatalogueId: string; roster: readonly Selection[] }) {
  const counts = new Map<string, number>()
  const selection = defaultSelection(id, loaded.index, context)
  for (const piece of selection ? wargearOf(selection, loaded.index) : [])
    counts.set(normalized(piece.name), (counts.get(normalized(piece.name)) ?? 0) + piece.count)
  return counts
}

/**
 * How many of each option add up to the wargear a list states, where every piece comes in
 * more than one option, as a Kataphron Breacher's arms do in "Heavy arc rifle & hydraulic
 * claw" and "Torsion cannon & hydraulic claw". Null unless it accounts for some of what
 * the list states; a choice that is full stays full.
 */
function combinedCounts(
  options: readonly { id: string; count: number; min: number; max: number }[],
  room: number,
  models: ReadonlySet<string>,
  wargearOfOption: (id: string) => ReadonlyMap<string, number>,
  stated: ReadonlyMap<string, number>,
  held: ReadonlyMap<string, number>,
) {
  const wargear = options.map((option) => wargearOfOption(option.id))
  const names = [...new Set(wargear.flatMap((pieces) => [...pieces.keys()]))]
  const spelled = (counts: ReadonlyMap<string, number>, name: string) =>
    nameVariants(name)
      .map((variant) => counts.get(variant))
      .find((count) => count !== undefined) ?? 0
  // A piece the unit neither carries nor these options start with, as a heavy weapon
  // Terminator's cyclone, comes through another choice these counts cannot weigh.
  const known = new Set([...names, ...held.keys(), ...models].flatMap(nameVariants))
  if ([...stated.keys()].some((name) => !known.has(name))) return null
  const inChoice = (name: string) => options.reduce((total, option, at) => total + option.count * (wargear[at]!.get(name) ?? 0), 0)
  // What the rest of the unit carries is not this choice's to account for, and a piece the list prints none of, as the
  // autopistols the official app leaves off Jakhals, says nothing about which loadout was taken.
  const weighed = names.filter((name) => spelled(stated, name) > 0)
  const target = weighed.map((name) => Math.max(0, spelled(stated, name) - Math.max(0, spelled(held, name) - inChoice(name))))
  const unexplained = target.reduce((total, count) => total + count, 0)
  if (!unexplained) return null
  const full = options.reduce((total, option) => total + option.count, 0) >= room
  // A loadout the list prints nothing of its own for, marked by a piece it prints none of that nothing else in the unit
  // carries, is taken no more often than it already was: a Boyz list's 19th Boy, past the 18 the datasheet fields, leaves
  // a choppa and slugga that a Boy w/ Burna also holds, yet he is no Burna Boy. A Meganob's printed killsaw still marks
  // the loadout whose kustom shoota the official app leaves off, a piece some loadouts hold more of marks them too, and
  // a piece every loadout holds alike tells none apart.
  const tellsApart = (name: string) => new Set(wargear.map((pieces) => spelled(pieces, name))).size > 1
  const outside = (name: string) =>
    spelled(held, name) - options.reduce((total, option, at) => total + option.count * spelled(wargear[at]!, name), 0)
  const unprinted = (name: string) => spelled(stated, name) === 0 && outside(name) <= 0 && tellsApart(name)
  const printedOwn = (name: string) => spelled(stated, name) > 0 && tellsApart(name)
  const most = options.map((option, at) => {
    const pieces = [...wargear[at]!.keys()]
    return pieces.some(unprinted) && !pieces.some(printedOwn) ? Math.max(option.min, option.count) : option.max
  })
  const cost = (counts: readonly number[]) =>
    weighed.reduce(
      (total, name, at) =>
        total + Math.abs(counts.reduce((sum, count, option) => sum + count * (wargear[option]!.get(name) ?? 0), 0) - target[at]!),
      0,
    )
  const current = options.map((option) => option.count)
  let best = { cost: cost(current), counts: current }
  let budget = 100_000
  const counts = options.map(() => 0)
  const visit = (at: number, left: number) => {
    if (--budget < 0) return
    if (at === options.length) {
      if (full && left > 0) return
      const total = cost(counts)
      if (total < best.cost) best = { cost: total, counts: [...counts] }
      return
    }
    const option = options[at]!
    for (let count = option.min; count <= Math.min(most[at]!, left); count++) {
      counts[at] = count
      visit(at + 1, left - count)
    }
    counts[at] = 0
  }
  visit(0, room)
  return best.cost < unexplained ? new Map(options.map((option, at) => [option.id, best.counts[at]!])) : null
}

type ExportPrice = {
  points: number
  disposition: string | null
  borrowedDetachment?: string | null
  borrowedError?: string | null
  detachments: { id: string; name: string; points: number | null }[]
  units: {
    key: number
    entryId: string
    size: { models: number }
    name: string
    choices: readonly { kind?: 'enhancement' | 'upgrade'; options: readonly { name: string; count: number; vsDataId?: string }[] }[]
    points: number
    group: UnitGroup
    attachment: Attachment | null
    /** The place it takes in the unit it joins (`roleOn`), where it joins one. */
    joinRole?: HostRole
    enhancements: string[]
    upgrades: string[]
    wargear: { name: string; count: number }[]
    toggles: readonly UnitToggle[]
    nonMatchedPlay?: NonMatchedPlayKind
    /** Its models by kind, as the readable export writes them (`calculateRosterExportPrice`). */
    kindLines?: readonly { name: string; models: number; wargear: readonly { name: string; count: number }[] }[]
  }[]
}

/** The disposition names a priced list fields: its chosen one, or every one its detachments allow. */
export const pricedDispositionNames = (
  priced: { disposition?: string | null; dispositions: readonly string[] },
  rules: Pick<LoadedRules, 'dispositions'> | null,
) => (priced.disposition ? [priced.disposition] : priced.dispositions).map((id) => rules?.dispositions.get(id) ?? id)

/**
 * A list priced and written as its export, or null where its army data is unavailable. Only the readable text prices each
 * unit's models by kind (`calculateRosterExportPrice`), which a Tabletop Simulator file has no use for.
 */
export function pricedRosterExport(data: ExportRosterInput, loaded: LoadedCatalogue, rules: LoadedRules | null) {
  const priced = (data.format === 'ros' ? calculateRosterPrice : calculateRosterExportPrice)(data, loaded, rules)
  if (!priced) return null
  const disposition = priced.disposition ?? null
  return {
    points: priced.points,
    file: exportRosterFile(data, loaded, { ...priced, disposition }, pricedDispositionNames(priced, rules), rules),
  }
}

export function exportRosterFile(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  priced: ExportPrice,
  dispositionNames: string[],
  rules: LoadedRules | null = null,
) {
  const file = data.format === 'ros' ? battleScribeRosterFile(data, loaded, rules, priced) : null
  return {
    text: file ? file.xml : toListText(listTextRoster(data, loaded, priced, dispositionNames, rules?.importNames?.datasheetNames), version),
    name: data.name,
    omittedUnitCount: data.units.length - priced.units.length,
    // The Tabletop Simulator file writes a unit from VS Data, else from the catalogue tree while one is served; a unit
    // neither builds is named as left out of it. Its descriptions are tokens, each with the record the browser swaps it
    // for (`RosterFileDescription`), in file order.
    ...(file
      ? {
          leftOutOfFile: priced.units.filter((unit) => file.leftOut.includes(unit.key)).map((unit) => unit.name),
          descriptions: file.descriptions,
        }
      : {}),
    /** Saved detachments and options of printed units the current data no longer offers, which the text leaves out. */
    omittedSelectionCount:
      data.detachmentIds.filter((id) => !loaded.detachments.get(data.catalogueId)?.options.some((option) => option.id === id)).length +
      unavailablePriceSelections(data, loaded).filter((problem) => problem.kind !== 'datasheet').length,
  }
}

/**
 * A priced list as its readable text writes it (`toListText`), in VS Data's English names: each unit's models
 * by kind with what they carry, what the unit holds beyond them, and what it joins, rides in and swears to apart.
 */
function listTextRoster(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  price: ExportPrice,
  dispositionNames: readonly string[],
  frozen: FrozenDatasheetNames | undefined,
): ListTextRoster {
  const places = new Map(price.units.map((unit, at) => [unit.key, at]))
  const placeOf = (key: number | undefined) => (key === undefined ? undefined : places.get(key))
  const units = price.units.map((priced) => {
    const pick = data.units[priced.key]
    const unit = vsNamedUnit(priced, loaded, data.catalogueId, frozen)
    const shownAs = vsWargearNames(loaded, data.catalogueId, priced.entryId)
    const shown = (pieces: readonly { name: string; count: number }[]) => pieces.map((piece) => ({ ...piece, name: shownAs(piece.name) }))
    const { joinRole, alliedFaction, allegiance, modelLines, wargear } = readableUnitFacts(loaded, data.catalogueId, priced, pick)
    return {
      name: unit.name,
      ...(pick?.nickname ? { nickname: pick.nickname } : {}),
      models: priced.size.models,
      points: priced.points,
      group: priced.group,
      warlord: hasWarlordToggle(priced.toggles),
      attachedTo: placeOf(pick?.attachedTo),
      ...(joinRole ? { joinRole } : {}),
      embarkedIn: placeOf(pick?.embarkedIn),
      ...(alliedFaction ? { alliedFaction } : {}),
      ...(priced.nonMatchedPlay ? { nonMatchedPlay: priced.nonMatchedPlay } : {}),
      enhancements: unit.enhancements,
      upgrades: unit.upgrades,
      ...(allegiance ? { allegiance } : {}),
      ...(modelLines ? { modelLines: modelLines.map((line) => ({ ...line, wargear: shown(line.wargear) })) } : {}),
      wargear: shown(wargear),
    }
  })
  const borrowedFrom = borrowedDetachmentName(loaded, data, price)
  return {
    name: data.name,
    faction: vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId),
    size: battleSizeTitle(data.limit),
    limit: data.limit,
    ...(data.pointsBudget ? { pointsBudget: data.pointsBudget } : {}),
    points: price.points,
    detachments: price.detachments.map((detachment) => ({
      name: vsDetachmentName(loaded, detachment.id) ?? detachment.name,
      points: detachment.points,
    })),
    disposition: dispositionNames.length
      ? {
          chosen: price.disposition ? dispositionNames[0]! : null,
          offered: dispositionNames,
          ...(borrowedFrom ? { borrowedFrom } : {}),
        }
      : null,
    units,
  }
}

type ReadablePrice = {
  borrowedDetachment?: string | null
  borrowedError?: string | null
  units: readonly Pick<ExportPrice['units'][number], 'key' | 'entryId' | 'attachment' | 'joinRole' | 'wargear' | 'kindLines'>[]
}

/** The book an allied datasheet is borrowed from (`alliedSource`), as players name it, or null for one of the army's own. */
const alliedBookOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) => {
  const source = alliedSource(loaded, catalogueId, entryId)
  return source ? factionDisplayName(source) : null
}

/**
 * What a readable list writes of a priced unit beyond its card, under the names its price holds each piece by: how it
 * joins, the book an import looks it up in, which it reads back from alone, the allegiance a VS pick swears, and its
 * models by kind apart from what the unit holds (`readableWargear`).
 */
function readableUnitFacts(
  loaded: LoadedCatalogue,
  catalogueId: string,
  priced: ReadablePrice['units'][number],
  pick: { vs?: { allegiance?: string } } | undefined,
) {
  // A VS pick's allegiance is priced beside its wargear, last; the list writes it on its own.
  const allegiance = pick?.vs?.allegiance ? (vsDefinitionsOf(loaded)?.get('allegiance', pick.vs.allegiance)?.name ?? undefined) : undefined
  return {
    // The place it takes in the unit it joins (`roleOn`), else the one it takes in none.
    joinRole: priced.joinRole ?? (priced.attachment?.joins?.length ? ('joins' as const) : priced.attachment?.kind),
    alliedFaction: alliedBookOf(loaded, catalogueId, priced.entryId),
    allegiance,
    ...readableWargear(priced.wargear, allegiance, priced.kindLines),
  }
}

/** The Detachment a borrow takes its Force Disposition from; only one pricing accepts gives one, so only that one is named. */
const borrowedDetachmentName = (loaded: LoadedCatalogue, data: { borrowedDetachmentId?: string | null }, price: ReadablePrice) =>
  price.borrowedDetachment && !price.borrowedError
    ? (data.borrowedDetachmentId && vsDetachmentName(loaded, data.borrowedDetachmentId)) || price.borrowedDetachment
    : undefined

/**
 * What a list frozen for sealing (`frozenRoster`) keeps for its readable copy (`sealedRosterText`), as the readable export
 * writes it: each unit's join role, book, allegiance and models by kind, and the Detachment a valid borrow takes its Force
 * Disposition from. Every unit names its book, its army's own as null, which tells it from a list sealed before
 * (`withAlliedBooks`).
 */
export function sealedTextFacts(
  saved: { catalogueId: string; picks: readonly { vs?: { allegiance?: string } }[]; borrowedDetachmentId?: string | null },
  price: ReadablePrice,
  loaded: LoadedCatalogue,
): SealedTextFacts {
  const borrowed = borrowedDetachmentName(loaded, saved, price)
  const units = price.units.map((priced) => {
    const facts = readableUnitFacts(loaded, saved.catalogueId, priced, saved.picks[priced.key])
    // Lines a battle command can't hold leave the unit's copy to write its wargear whole.
    const kindLines = kindLinesSchema.safeParse(facts.modelLines)
    return [
      priced.key,
      {
        ...(facts.joinRole ? { joinRole: facts.joinRole } : {}),
        alliedFaction: facts.alliedFaction,
        ...(facts.allegiance ? { allegiance: facts.allegiance } : {}),
        ...(kindLines.success ? { kindLines: kindLines.data } : {}),
      },
    ] as const
  })
  return { ...(borrowed ? { borrowedDetachment: borrowed } : {}), units: new Map(units) }
}

/** Whether a sealed list's units name no book, as a list sealed before books were frozen; one with no units names none either. */
export const sealedWithoutBooks = (roster: Roster) => roster.built?.units.some((unit) => unit.alliedFaction === undefined) ?? false

/**
 * A list sealed before books were frozen, with each unit's book as these rules name it, so its readable copy writes an
 * allied unit under its book, the one book an import then reads it from, as it did when the copy named none.
 */
export function withAlliedBooks(roster: Roster, loaded: LoadedCatalogue): Roster {
  const built = roster.built
  if (!built || !sealedWithoutBooks(roster)) return roster
  const units = built.units.map((unit) =>
    unit.alliedFaction !== undefined || !unit.entryId
      ? unit
      : { ...unit, alliedFaction: alliedBookOf(loaded, built.catalogueId, unit.entryId) },
  )
  return { ...roster, built: { ...built, units } }
}

/** A priced unit by the English names VS Data gives its datasheet, Enhancements and wargear, the catalogue's where it gives none. */
function vsNamedUnit<T extends ExportPrice['units'][number]>(
  unit: T,
  loaded: LoadedCatalogue,
  catalogueId: string,
  frozen: FrozenDatasheetNames | undefined,
): T {
  const enhancements = new Map(
    unit.choices
      .filter((choice) => choice.kind)
      .flatMap((choice) =>
        choice.options.flatMap((option) => {
          const name = option.count > 0 && option.vsDataId ? vsEnhancementName(loaded, option.vsDataId) : undefined
          // The list names an upgrade under its own heading, as the catalogue's upgrade names are written.
          return name ? [[option.name, choice.kind === 'upgrade' ? withoutUpgrade(name) : name] as const] : []
        }),
      ),
  )
  const enhancement = (name: string) => enhancements.get(name) ?? name
  const wargear = vsWargearNames(loaded, catalogueId, unit.entryId)
  return {
    ...unit,
    name: vsDatasheetName(loaded, catalogueId, unit.entryId, frozen) ?? unit.name,
    enhancements: unit.enhancements.map(enhancement),
    upgrades: unit.upgrades.map(enhancement),
    wargear: unit.wargear.map((piece) => ({ ...piece, name: wargear(piece.name) })),
  }
}

/** A priced list by name, points, loadout and attachment, as the readable export prints it, in VS Data's English names. */
export function readableRoster(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  price: ExportPrice,
  dispositionNames: string[],
  frozen?: FrozenDatasheetNames,
) {
  const priced = {
    ...price,
    detachments: price.detachments.map((detachment) => ({
      ...detachment,
      name: vsDetachmentName(loaded, detachment.id) ?? detachment.name,
    })),
    units: price.units.map((unit) => vsNamedUnit(unit, loaded, data.catalogueId, frozen)),
  }
  const keyedPicks = data.units.map((pick, key) => ({ ...pick, key }))
  const unitsByPick = data.units.map((pick, index) => {
    const unit = priced.units.find((candidate) => candidate.key === index)
    return unit && { ...unit, name: nicknamedUnit(unit.name, textNickname(pick.nickname ?? '')) }
  })
  return {
    name: data.name,
    faction: vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId),
    detachments: priced.detachments.map(({ name, points }) => ({ name, points })),
    dispositions: dispositionNames,
    size: battleSizeTitle(data.limit),
    limit: data.limit,
    ...(data.pointsBudget ? { pointsBudget: data.pointsBudget } : {}),
    points: priced.points,
    units: priced.units.map((unit) => ({
      name: unit.name,
      nickname: textNickname(data.units[unit.key]?.nickname ?? ''),
      models: unit.size.models,
      entry: unit.key + 1,
      attachedToEntry: data.units[unit.key]?.attachedTo !== undefined ? data.units[unit.key]!.attachedTo! + 1 : undefined,
      points: unit.points,
      group: sectionOf(unit.group),
      warlord: hasWarlordToggle(unit.toggles),
      joined: attachmentRows(keyedPicks, unitsByPick, unit.key).map(({ label, name }) => ({ label, name })),
      enhancements: unit.enhancements,
      upgrades: unit.upgrades,
      wargear: unit.wargear.map(({ name, count }) => ({ name, count })),
    })),
  }
}

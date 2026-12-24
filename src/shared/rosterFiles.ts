import { groupBy, remember } from '../core/collections'
import { version } from '../../package.json'
import { type Attachment, type HostRole } from '../core/attach'
import { vsDecidesUnitHost } from './vsAttachmentView'
import { attachmentRows } from '../core/attachmentRows'
import { fromBattleBaseText, isPraetoriumFamilyText } from '../core/battlebase'
import { detachmentNameVariants } from '../core/detachmentName'
import { fromNewRecruitText } from '../core/newRecruit'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind, normalizedNameVariants } from '../core/name'
import { DETACHMENTS_MAX, type OptionalRuleId } from '../core/battleFormat'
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
import { builtPickSelections } from '../core/rosterSelections'
import { hasWarlordToggle, type UnitToggle } from '../core/unitChoices'
import { textNickname, textNote, type TextRoster, type TextRosterUnit } from '../core/textRoster'
import { nicknamedUnit } from '../core/unitNotes'
import { battleScribeRosterFile } from './battleScribeRoster'
import { customTextParts, type ListTextRoster, readableWargear, sectionOf, toListText } from '../core/listText'
import type { UnitGroup } from '../core/unitGroups'
import { type CombatPatrol, fromPatrolListText, isPatrolList, PATROL_LIMIT, patrolListText, patrolPick } from '../core/combatPatrol'
import { combatPatrolsFor, listPatrol } from './combatPatrols'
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
  factionOfDatasheets,
  chapterOfDatasheets,
  enhancementDetachment,
  type ImportReach,
} from './importMismatch'
import { DISPOSITIONS, type LoadedCatalogue } from './catalogueIndex'
import { type ImportFallback, type ImportVsMaps, withImportedVsPicks } from './importedVsPicks'
import {
  bracketed,
  type BsDataNames,
  COUNTED,
  countOf,
  printedWargearNote,
  upgradeName,
  vsArmyWargearNamed,
  vsCharacterOf,
  vsNamesOf,
  vsPrintReading,
  vsTextPick,
  vsTextPickLeavingOut,
  withLoadoutModels,
} from './importedVsText'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { SAVED_CHOICE_UNAVAILABLE } from './vsDataLegality'
import { withoutUpgrade } from './mfm'
import { importRosterSchema, type ExportRosterInput, type ImportRosterInput } from '../contracts/schemas'
import {
  calculateRosterExportPrice,
  calculateRosterPrice,
  rosterAttachmentErrors,
  SAVED_DATASHEET_UNAVAILABLE,
  unavailablePriceSelections,
} from './pricing'
import { alliedSource, frozenBookDatasheets, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { vsArmyOf } from './vsDataPicks'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsUnderMinimum } from '../core/vsDataRoster'
import type { LoadedRules } from './rules'
import type { RosterExchange } from '../core/rosterExchange'
import type { RosterPick, VsPick } from '../core/roster'

type DetachmentOption = LoadedCatalogue['detachments'] extends ReadonlyMap<string, { options: readonly (infer Option)[] }> ? Option : never
const reaches = new WeakMap<LoadedCatalogue, ImportReach<DetachmentOption>>()

/**
 * What import reasons and faction inference read of a loaded rules version: the datasheets each book reaches, every entry
 * beneath them, and names for where the rules carry no frozen names: a unit's from VS Data, a book's from the loaded books
 * (`bookNameIn`).
 */
export const importReachOf = (loaded: LoadedCatalogue): ImportReach<DetachmentOption> =>
  remember(reaches, loaded, () => {
    const vs = vsReach(loaded)
    return {
      ...(loaded.edition ? { edition: loaded.edition } : {}),
      factions: loaded.factions,
      detachments: loaded.detachments,
      ...(loaded.vsRoster ? { vsRoster: loaded.vsRoster } : {}),
      datasheets: vs.datasheets,
      entriesOf: (catalogueId) => [...(vs.datasheets.get(catalogueId) ?? [])],
      catalogueName: (id) => vs.names.get(id) ?? bookNameIn(loaded, id),
    }
  })

/**
 * Each book reaches the units VS Data offers in it, allies included, as a chapter's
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
  const patrol = fromPatrolListText(file)
  if (patrol) return { parsed: patrol, format: 'praetorium' }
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

const MAX_ENTRIES = 100
const TOO_MANY_ENTRIES = `An imported roster can contain at most ${MAX_ENTRIES} entries.`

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
  if (parsed.units.length > MAX_ENTRIES) throw new Error(TOO_MANY_ENTRIES)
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
  const translating = priced && vsMaps && loaded && result.catalogueId && !parsed.patrol
  if (!translating)
    built.forEach((pick, key) => {
      if (!(pick as { vs?: VsPick }).vs) heard(key, priced ? 'no-vs-data' : 'unbuilt')
    })
  const units: ((typeof built)[number] & { vs?: VsPick })[] = translating
    ? withImportedVsPicks(
        built,
        { catalogueId: result.catalogueId, detachmentIds: result.detachmentIds },
        loaded,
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
      print.read ? printedWargearNote(loaded, list, print.unit, pick, print.read.bsData, true) : undefined,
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
  const offered = isPatrolList(exchange)
    ? new Set(combatPatrolsFor(loaded, exchange.catalogueId).map((patrol) => patrol.id))
    : new Set((loaded.detachments.get(exchange.catalogueId)?.options ?? []).map((option) => option.id))
  const detachmentIds = exchange.detachmentIds.filter((id) => {
    if (offered.has(id)) return true
    unknown.push({ name: `Detachment ${id}`, reason: 'this rules version no longer offers it' })
    return false
  })
  const roster = { ...exchange, detachmentIds, units: exchange.picks }
  const name = (at: number) => `Entry ${at + 1}`
  // Every entry is kept, as one the rules version cannot build too: the list reports it as unavailable, by its saved name
  // and at its VS Data price, rather than the import quietly dropping it and what it pays for.
  const unplaced: UnplacedChoices[] = []
  const units = exchange.picks.map((pick, at) => {
    const { attachedTo, ...rest } = pick
    if (attachedTo === undefined || exchange.picks[attachedTo]) return pick
    unplaced.push({
      unit: name(at),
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
      sourceUnitCount: parsed.units.length,
    }
  }

  if (parsed.patrol) return importedPatrol(parsed.patrol, { title, faction, catalogueName: bookNames(faction).at(-1) ?? null }, loaded)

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
  const matched = whole.length
    ? whole
    : detachmentName
      ? parts.flatMap((part) => detachmentsNamed(part, offered, translations, appNames, loaded))
      : enhancementDetachments()
  // A list naming none can hold enhancements from more detachments than a saved list takes.
  const detachments = matched.slice(0, DETACHMENTS_MAX)
  const unknown: UnmatchedName[] = parts
    .filter((part) => !known(part))
    .map((part) => ({ name: part, reason: unmatchedDetachmentReason(part, faction.id, importReachOf(loaded), appNames, removed) }))
  for (const { id, name } of matched.slice(DETACHMENTS_MAX))
    unknown.push({ name: vsDetachmentName(loaded, id) ?? name, reason: `a list takes at most ${DETACHMENTS_MAX} detachments` })
  for (const line of unread)
    if (line !== namedDetachment) unknown.push({ name: line, reason: 'this line is not understood by the text importer' })
  const detachmentIds = detachments.map((detachment) => detachment.id)
  const sourceToImported = new Map<number, number>()
  const keptSizes = new Set<number>()
  const unplaced = new Map<number, Map<string, string>>()
  const prints: PrintedUnit[] = []
  const label = (unit: TextRosterUnit, at: number) =>
    parsed.units.filter((other) => normalized(other.name) === normalized(unit.name)).length > 1
      ? `${unit.name} (entry ${at + 1})`
      : unit.name
  // A datasheet answers to every name BSData gave it, which New Recruit prints, as frozen; the official app's names are read
  // through VS Data below. Every unit is one no BSData datasheet stands for, read by its VS Data name.
  const vsOnlyNames = new Map(vsOnlyUnitsIn(loaded, faction.id).map(({ entryId, unit }) => [entryId, vsUnitName(unit)]))
  // A datasheet the book offered that VS Data no longer builds at all, as one it retires, is still the book's: it answers
  // only to its frozen names, after every unit the picker offers, and comes in unbuilt by its saved entry ID, so the list
  // reports it as a datasheet no longer available rather than dropping it. So does one the book held but no longer
  // offered, as the retired Tactical Squad (`frozenBookDatasheets`). One VS Data still defines but the picker leaves out,
  // as one it leaves unpriced, stays out: a VS read would build it at no points.
  const unbuildable = new Set(frozenBookDatasheets(faction.id).filter((id) => !vsOnlyNames.has(id) && !vsUnitIdOf(loaded, faction.id, id)))
  /** An allegiance as VS Data names it, as a note says it. */
  const godOf = (allegiance: string | undefined) =>
    (allegiance && vsDefinitionsOf(loaded)?.get('allegiance', allegiance)?.name) ?? allegiance ?? 'its god'
  /** A datasheet's name as a note says it: as BSData last named it, else VS Data's. */
  const datasheetNameOf = (id: string) => frozenNames(appNames.datasheetNames, loaded, id, () => []).at(-1) ?? vsOnlyNames.get(id) ?? id
  const datasheets = [...vsOnlyNames.keys(), ...unbuildable].flatMap((id) => {
    const own = () => (vsOnlyNames.has(id) ? [vsOnlyNames.get(id)!] : [])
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
  const datasheetNamed = (name: string, ally?: string | null): string | undefined => {
    const pool = poolOf(ally)
    const exact =
      pool.find((datasheet) => spelled(datasheet.name) === spelled(name)) ??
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
  // A number typed before a unit's name counts units, as "2 Exocrine", where its datasheet fields one model or never so
  // few, else its models, as "20 Termagants", so a squad over its size is reported. Beside a stated size it counts units.
  const counted = parsed.units.map((unit) => {
    const { count, ...rest } = unit
    if (!count) return { unit, copies: 1 }
    const entryId = namedInAnyLanguage(normalized(unit.name)) ?? allegiancesOf(unit.name)[0]
    const sizes = entryId ? vsSizesOf(loaded, faction.id, entryId) : []
    // A squad of one fixed size reads any other as its own, so a line of more models keeps its number, to be reported.
    if (!unit.models && sizes.length === 1 && sizes[0]! > 1 && count > sizes[0]!)
      return { unit: { ...rest, name: `${count} ${unit.name}` }, copies: 1 }
    const isSize = unit.models ? unit.models === count : !sizes.length || (sizes.at(-1)! > 1 && count >= sizes[0]!)
    return isSize ? { unit: { ...rest, models: count }, copies: 1 } : { unit: rest, copies: count }
  })
  if (counted.reduce((sum, { copies }) => sum + copies, 0) > MAX_ENTRIES) throw new Error(TOO_MANY_ENTRIES)
  parsed = { ...parsed, units: counted.flatMap(({ unit, copies }) => copiesOf(unit, copies)) }
  // A unit's lines as its datasheet names them: in English, and one a piece.
  const upgradeNames = new Set(
    (vsDefinitionsOf(loaded)?.all('enhancement') ?? []).map((enhancement) => normalized(upgradeName(enhancement.name))),
  )
  const asVsNames = (unit: TextRosterUnit, entryId: string) => {
    const named = vsNamesOf(loaded, faction.id, entryId)
    const english = named ? inEnglish(unit, named, upgradeNames, translations) : unit
    return joinedSplit(withLoadoutModels(loaded, faction.id, entryId, english), named)
  }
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
    // A unit reads straight into VS Data: a list spelled in the app's names by them, any other through the frozen
    // per-choice map first where the server holds it, as BSData's names are read before the app's; a device, which holds
    // no map, reads one spelled in BSData's names by VS Data's names and the reviewed spellings.
    const app = parsed.spelling === 'app'
    const bsData = !app && spellings.vsMaps ? { maps: spellings.vsMaps, entryNames: spellings.names.entryNames } : undefined
    const list = { catalogueId: faction.id, detachmentIds, officialApp: spellings.officialApp }
    // A unit whose god the list doesn't name is read as each god's datasheet; the one god under which its printed wargear
    // reads in full is the god it is. Where none or several do, it comes in as the first god's.
    const readGods =
      gods.length > 1
        ? gods.flatMap((godEntry) => {
            const godSplit = asVsNames(listed, godEntry)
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
        : { entryId: readGod?.entryId ?? guessed ?? null, unit: listed }
    if (!entryId) {
      unknown.push({
        name: label(unit, sourceIndex),
        reason: unmatchedDatasheetReason(unit.name, faction.id, importReachOf(loaded), appNames, removed),
      })
      return []
    }
    sourceToImported.set(sourceIndex, sourceToImported.size)
    const split = asVsNames(unit, entryId)
    // A unit whose god the list doesn't name is read by VS Data too, as the god its frozen datasheet stands for.
    const vs = readGod?.vs ?? vsTextPick(loaded, list, entryId, split, bsData, true)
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
    // A size or loadout the datasheet no longer takes comes in as the list prints it, noted, for the list check to refuse;
    // a size it no longer fields has no price of its own to check.
    const asPrinted = (pick: VsPick) => {
      const size = vsSizeRefused(loaded, faction.id, entryId, pick)
      if (size.length) keptSizes.add(sourceToImported.get(sourceIndex)!)
      return {
        refused: [...size, ...vsLoadoutRefused(loaded, faction.id, entryId, pick)],
        models: size.length ? { models: Object.values(pick.models).reduce((total, n) => total + n, 0) } : {},
      }
    }
    if (vs) {
      const { refused, models } = asPrinted(vs)
      if (allegiance.length || refused.length) note(unplaced, sourceIndex, [...allegiance, ...refused])
      return [{ entryId, catalogueId: faction.id, vs, ...models, ...kept }]
    }
    // A unit with lines VS Data does not name still reads by the rest, and says what it left out.
    const partly = unbuildable.has(entryId) ? undefined : vsTextPickLeavingOut(loaded, list, entryId, split, bsData)
    if (partly) {
      const where = { reach: importReachOf(loaded), catalogueId: faction.id, detachmentIds, names: appNames, removed }
      // VS Data's reach names its datasheets, not their wargear, so a weapon another of the army's datasheets takes is one
      // this datasheet doesn't offer, as the tree says, not a name nothing answers to.
      const left = partly.leftOut.map((name) => {
        const reason = unplacedChoiceReason(name, where)
        const offeredElsewhere = reason.startsWith('nothing in') && vsArmyWargearNamed(loaded, faction.id, name)
        return { name, reason: offeredElsewhere ? 'this datasheet does not offer it' : reason }
      })
      // A lone line nothing in the catalogue answers to is the player's note.
      const noteAt = left.findIndex(
        (choice) => normalized(choice.name) === normalized(unit.noteOrWargear ?? '') && choice.reason.startsWith('nothing in'),
      )
      const noted = noteAt < 0 ? kept : { ...kept, note: textNote([unit.noteOrWargear!, ...(kept.note ? [kept.note] : [])]) }
      if (noteAt >= 0) left.splice(noteAt, 1)
      const { refused, models } = asPrinted(partly.vs)
      if (allegiance.length || left.length || refused.length) note(unplaced, sourceIndex, [...allegiance, ...left, ...refused])
      return [{ entryId, catalogueId: faction.id, vs: partly.vs, ...models, ...noted }]
    }
    // A unit VS Data can't read has nothing else to read it: it comes in unbuilt, for the player to add again, and says so.
    const reason = unbuildable.has(entryId)
      ? 'this datasheet is no longer available; choose a current unit'
      : 'its loadout could not be read, so add it again'
    note(unplaced, sourceIndex, [...allegiance, { name: unit.name, reason }])
    return [{ entryId, catalogueId: faction.id, ...kept }]
  })

  assumeWarlord(units, undefined, (pick) => (pick.vs && !pick.toggles ? vsCharacterOf(loaded, faction.id, pick.entryId) : undefined))
  attachTextUnits(parsed.units, units, sourceToImported)
  // VS Data decides a joiner's hosts where it records them, as the builder does, by its own units read from the list's
  // IDs; a unit it records no hosts for joins none.
  const joins = (member: { entryId: string }, host: { entryId: string }) => {
    const joiner = loaded.vs?.saved.unit(faction.id, member.entryId)
    const bodyguardUnit = loaded.vs?.saved.unit(faction.id, host.entryId)
    return Boolean(loaded.vs && joiner && bodyguardUnit && vsDecidesUnitHost(loaded.vs.definitions, joiner, bodyguardUnit))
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
    sourceUnitCount: parsed.units.length,
  }
}

/** A Combat Patrol named in text, matched whole: a patrol the book doesn't offer leaves nothing to import but its name. */
function importedPatrol(
  stated: NonNullable<TextRoster['patrol']>,
  list: { title: string; faction: LoadedCatalogue['factions'][number]; catalogueName: string | null },
  loaded: LoadedCatalogue,
) {
  const unknown: UnmatchedName[] = []
  const patrol = combatPatrolsFor(loaded, list.faction.id).find((candidate) => slug(candidate.name) === slug(stated.name))
  if (!patrol) unknown.push({ name: stated.name, reason: `${list.catalogueName ?? 'this faction'} has no Combat Patrol called that` })
  const enhancement = patrol?.enhancements.find((candidate) => slug(candidate.name) === slug(stated.enhancement ?? ''))
  if (patrol && stated.enhancement && !enhancement)
    unknown.push({ name: stated.enhancement, reason: `${patrol.name} has no Enhancement called that, so it starts with its usual one` })
  return {
    name: list.title,
    catalogueId: list.faction.id,
    catalogueName: list.catalogueName,
    detachmentIds: patrol ? [patrol.id] : [],
    disposition: null,
    limit: PATROL_LIMIT,
    pointsBudget: null,
    units: patrol ? [patrolPick(patrol.id, enhancement?.id)] : [],
    unknown,
    unplaced: [],
    olderData: null,
    prints: [],
    keptSizes: new Set<number>(),
    sourceUnitCount: 1,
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

/**
 * The units one line lists together, as "2 Exocrine (280 points)", sharing its points and any wargear count that divides
 * between them; another count is each unit's. Its Warlord and Enhancement, which a list takes once, go to the first.
 */
function copiesOf(unit: TextRosterUnit, copies: number): TextRosterUnit[] {
  if (copies === 1) return [unit]
  const share = (total: number) => (total % copies ? undefined : total / copies)
  const { points, ...unpriced } = unit
  const each = points === undefined ? undefined : share(points)
  return Array.from({ length: copies }, (_, at) => ({
    ...unpriced,
    ...(each === undefined ? {} : { points: each }),
    warlord: unit.warlord && at === 0,
    selections: unit.selections
      .filter((selection) => at === 0 || !/^(?:Enhancements?:|Warlord$)/i.test(selection.name))
      .map((selection) => ({ ...selection, count: share(selection.count) ?? selection.count })),
  }))
}

/** The model counts VS Data fields a datasheet at, smallest first; none where it defines none. */
function vsSizesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  return [...new Set(unit ? (vsDefinitionsOf(loaded)?.get('unit', unit)?.data.sizes ?? []) : [])].toSorted((a, b) => a - b)
}

/** A size a VS pick fields that its VS Data datasheet does not, as four Custodian Wardens from older app data, for the list check to refuse. */
function vsSizeRefused(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsPick): UnplacedChoice[] {
  const sizes = vsSizesOf(loaded, catalogueId, entryId)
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

/**
 * A unit's lines in English where its list prints them in another language, as a Spanish list's "Bólter tormenta": each
 * line the datasheet doesn't know by the one translation it does, or the Enhancement or upgrade one names.
 */
function inEnglish(
  unit: TextRosterUnit,
  named: (name: string) => boolean,
  upgrades: ReadonlySet<string>,
  translations: CatalogueTranslations,
): TextRosterUnit {
  const english = (name: string) => {
    if (named(name)) return name
    const [, label = '', printed = name] = name.match(/^((?:Enhancements?|Upgrade):\s*)(.+)$/i) ?? []
    // The app marks an upgrade in the list's own language, as "(Talento)" or "(Aufwertung)".
    const bare = bracketed(printed) === undefined ? printed : printed.slice(0, printed.indexOf('(')).trimEnd()
    const isUpgrade = (candidate: string) => upgrades.has(normalized(upgradeName(candidate)))
    if (isUpgrade(printed)) return name
    const found = [printed, bare]
      .flatMap((spelling) => englishNames(spelling, translations))
      .find((candidate) => (!label && named(candidate)) || isUpgrade(candidate))
    return found === undefined ? name : `${label}${found}`
  }
  return {
    ...unit,
    selections: unit.selections.map((selection) => ({
      ...selection,
      name: english(selection.name),
      ...(selection.model ? { model: english(selection.model) } : {}),
    })),
  }
}

/** The pieces a line's name joins, each with the count it starts with, as "2 Hades autocannons" or "Chainfist and combi-bolter". */
const joinedPieces = (name: string) =>
  // Spaces are read as one each first, so a line of them can't make the split backtrack.
  name
    .replace(/\s+/g, ' ')
    .split(/, | (?:and|&) /i)
    .map((piece) => {
      const [, count, rest = piece] = piece.match(COUNTED) ?? []
      return { name: rest, count: count === undefined ? undefined : countOf(count) }
    })

/**
 * Whether the line at `at` only heads the lines after it, which print each piece its name joins or counts again, as
 * ListForge prints a Forgefiend's "2 Hades autocannons" over its "2x Hades autocannon".
 */
function headsPieces(selections: TextRosterUnit['selections'], at: number) {
  const line = selections[at]!
  const pieces = joinedPieces(line.name)
  if (pieces.length < 2 && pieces[0]!.count === undefined) return false
  const key = (name: string) => normalized(name).replace(/s$/, '')
  const after = selections
    .slice(at + 1, at + 1 + pieces.length)
    .filter((other) => other.model === line.model)
    .map(({ name, count }) => ({ name: key(name), count }))
  // Each line below stands for one piece, named in full before it can stand for one named by its last words.
  const printedBelow = (piece: (typeof pieces)[number], whole: boolean) => {
    const found = after.findIndex(
      ({ name, count }) =>
        count === line.count * (piece.count ?? 1) && (whole ? name === key(piece.name) : name.endsWith(` ${key(piece.name)}`)),
    )
    if (found >= 0) after.splice(found, 1)
    return found >= 0
  }
  return pieces.filter((piece) => !printedBelow(piece, true)).every((piece) => printedBelow(piece, false))
}

/**
 * A unit whose lines join several pieces with commas and "and", as an "Agent Firearm and Mystic Stave", read as each piece,
 * only where every piece is a name the datasheet knows, since "and" also falls inside a name, as a "Lacerator and daemonic claw".
 * A comma falls inside a name too, as a Jakhals' "1 mauler chainblade, 7 chainblades", which a layout listing items with
 * commas cuts in two, so neighbouring lines that join into a name the datasheet knows are read as that one. ListForge's
 * short text likewise reads a bracketed qualifier as what a counted model carries, as "4x Drakolithe (Once per battle, per token)".
 */
function joinedSplit(unit: TextRosterUnit, vsNamed: ((name: string) => boolean) | undefined): TextRosterUnit {
  // The names a datasheet knows are VS Data's.
  const known = (name: string) => spellingKey(normalized(name)) === GENERIC_MELEE || !!vsNamed?.(name)
  // A name in another script leaves no letters to match on, so it would join any known piece and vanish into it.
  const spelled = (name: string) => /[a-z0-9]/.test(name.normalize('NFKD').toLowerCase())
  // A line holding lines of its own is a model printed by its loadout, as a Chaos Terminator's "Chainfist and combi-bolter".
  const holders = new Set(vsNamed ? unit.selections.flatMap((selection) => (selection.model ? [selection.model] : [])) : [])
  const printed = vsNamed ? unit.selections.filter((_, at) => !headsPieces(unit.selections, at)) : unit.selections
  const selections = printed.flatMap((selection) => {
    // A piece can carry its own count, as "Dual Caestus Fists and 2x Twin Neutronium Cascade Projectors".
    // A loadout can be named for what it starts as, with what it is in brackets, as a Boss Nob's "Kustom Choppa and
    // Kombi-skorcha (Kustom Shoota, Power Klaw)".
    const inside = vsNamed && / and /i.test(selection.name) && !holders.has(selection.name) && !known(selection.name)
    const instead = inside ? (bracketed(selection.name)?.split(/,\s*/) ?? []) : []
    if (instead.length > 1 && instead.every((piece) => known(piece))) return instead.map((name) => ({ ...selection, name }))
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
      before?.count === selection.count && spelled(selection.name) && !known(selection.name)
        ? [qualified, listed, paired, anded].find((candidate) => candidate && known(candidate))
        : undefined
    if (before && name) before.name = name
    else joined.push({ ...selection })
  }
  return { ...unit, selections: joined }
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
  const patrol = listPatrol(loaded, data)
  if (patrol) return exportedPatrol(data, patrol, loaded)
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

/** A Combat Patrol as readable text, the only export it has (`exportRosterSchema`). */
function exportedPatrol(
  data: ExportRosterInput,
  patrol: CombatPatrol,
  loaded: LoadedCatalogue,
): {
  text: string
  name: string
  omittedUnitCount: number
  omittedSelectionCount: number
  leftOutOfFile?: undefined
  descriptions?: undefined
} {
  const faction = vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId)
  return {
    text: patrolListText({ name: data.name, faction, picks: data.units }, patrol, version),
    name: data.name,
    omittedUnitCount: 0,
    omittedSelectionCount: 0,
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
      ...(customTextParts(pick).length ? { custom: customTextParts(pick) } : {}),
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

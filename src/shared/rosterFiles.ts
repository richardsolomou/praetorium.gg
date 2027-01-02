import { fromBattleBaseText, isPraetoriumFamilyText } from '../core/battlebase'
import { fromNewRecruitText } from '../core/newRecruit'
import type { OptionalRuleId } from '../core/battleFormat'
import { fromListForgeText, fromListForgeShortText, fromListForgeSimpleText, fromListForgeWtcText } from '../core/listForge'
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
import type { TextRoster } from '../core/textRoster'
import { fromPatrolListText, isPatrolList } from '../core/combatPatrol'
import { combatPatrolsFor } from './combatPatrols'
import { NO_TRANSLATIONS, type CatalogueTranslations } from './catalogueTranslations'
import { NO_IMPORT_NAMES, type ImportNames } from './importNames'
import { pointsAppBuild } from './vsDataPoints'
import { type UnmatchedName, NO_REMOVALS, type RemovedNames } from './importMismatch'
import type { LoadedCatalogue } from './catalogueIndex'
import { type ImportFallback, type ImportVsMaps, withImportedVsPicks } from './importedVsPicks'
import { printedWargearNote } from './importedVsText'
import { SAVED_CHOICE_UNAVAILABLE } from './vsDataLegality'
import { importRosterSchema, type ImportRosterInput } from '../contracts/schemas'
import { calculateRosterPrice } from './pricing'
import { SAVED_DATASHEET_UNAVAILABLE } from './retiredDatasheet'
import type { LoadedRules } from './rules'
import type { RosterExchange } from '../core/rosterExchange'
import type { RosterPick, VsPick } from '../core/roster'
import { unitFaction } from './importFactions'
import { matchParsedRoster, type PrintedUnit, type UnplacedChoices } from './importedTextRoster'

/** As `roster_imported` and `roster_import_failed` report it. */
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

// One import reads its text for its format, its faction, its units' faction, and to match it.
let lastRead: { file: string; found: ReturnType<typeof readImport> } | undefined

function parsedImport(file: string) {
  if (lastRead?.file !== file) lastRead = { file, found: spelledBy(readImport(file)) }
  return lastRead.found
}

/**
 * The official app's and Warscribe's footers give the app's data version, so those lists and
 * Praetorium's own spell names as the app does; NewRecruit's as BSData does.
 */
function spelledBy(found: ReturnType<typeof readImport>) {
  if (found && (found.parsed.dataVersion !== undefined || found.format === 'praetorium'))
    return { ...found, parsed: { ...found.parsed, spelling: 'app' as const } }
  if (found?.format === 'newrecruit') return { ...found, parsed: { ...found.parsed, spelling: 'newrecruit' as const } }
  return found
}

/**
 * Matching a name takes time that grows with the square of its length, and the longest line among
 * five thousand published lists is 1,112 characters.
 */
const MAX_LIST_LINE = 2_000

function readImport(file: string): { parsed: TextRoster; format: RosterTextFormat } | null {
  if (file.split('\n').some((line) => line.length > MAX_LIST_LINE)) return null
  const patrol = fromPatrolListText(file)
  if (patrol) return { parsed: patrol, format: 'praetorium' }
  // New Recruit's reader would take its army block and find no units under it.
  if (isPraetoriumFamilyText(file)) {
    const own = fromBattleBaseText(file)
    return own && { parsed: own, format: 'praetorium' }
  }
  const praetorium = /Exported with Praetorium\.gg/i.test(file)
  const newRecruit = fromNewRecruitText(file)
  if (newRecruit && (newRecruit.units.length || praetorium)) return { parsed: newRecruit, format: praetorium ? 'praetorium' : 'newrecruit' }
  const markdown = fromNewRecruitMarkdown(file)
  if (markdown) return { parsed: markdown, format: 'newrecruit' }
  // Warscribe writes the WTC and official-app layouts too, so its footer is checked first.
  const warscribe = fromWarscribeText(file)
  if (warscribe) return { parsed: warscribe, format: 'warscribe' }
  // New Recruit also writes the WTC header over the official app's unit layout.
  const wtc = fromWtcText(file)
  if (wtc) return { parsed: wtc, format: newRecruit ? 'newrecruit' : 'wtc' }
  if (newRecruit) return { parsed: newRecruit, format: 'newrecruit' }
  const warmind = fromWarmindText(file)
  if (warmind) return { parsed: warmind, format: 'warmind' }
  // Short text has no bullets, so the detailed export's reader would take its lines for unit names.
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
  // Last, as it reads only what every export reader left.
  const plain = fromPlainListText(file)
  if (plain) return { parsed: plain, format: 'plain-list' }
  return null
}

const savedSource = (format: RosterTextFormat): RosterSource =>
  format === 'praetorium' || format === 'newrecruit' || format === 'battlebase' ? format : 'roster-file'

/** Null too where the printed total is too long to read as a number. */
export const importedReportedPoints = ({ reportedPoints }: { reportedPoints: number | null }) =>
  reportedPoints !== null && Number.isFinite(reportedPoints) ? reportedPoints : null

export function importPointsMismatch(imported: { reportedPoints: number | null; currentPoints: number | null }) {
  const reported = importedReportedPoints(imported)
  return reported !== null && imported.currentPoints !== null && reported !== imported.currentPoints
}

export function importRosterFormat(file: string): RosterTextFormat | 'unrecognized' {
  return parsedImport(file)?.format ?? 'unrecognized'
}

export function importRosterFaction(file: string) {
  return parsedImport(file)?.parsed.faction ?? null
}

/** For a text whose stated faction no book answers to, as one translated by the official app. */
export function importRosterUnitFaction(
  file: string,
  loaded: LoadedCatalogue,
  names: ImportNames = NO_IMPORT_NAMES,
  translations: CatalogueTranslations = NO_TRANSLATIONS,
) {
  const parsed = parsedImport(file)?.parsed
  return parsed ? unitFaction(parsed, loaded, { ...NO_IMPORT_NAMES, ...names }, translations) : null
}

/** A line earlier Praetorium exports wrote. */
export function importRosterCatalogueId(file: string) {
  return /^Ruleset: ((?:[a-z0-9-]{1,20}~)?[^\s~]{1,40})$/m.exec(file.replaceAll('\r', ''))?.[1] ?? null
}

export const UNSUPPORTED_ARMY_TEXT = 'it is not a supported army-text export'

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

/**
 * With `vsMaps`, which only the server holds, a unit the builder adds by VS Data comes in as a VS
 * pick.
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
  // A borrow the list can no longer pay for, or whose battle size offers none, is left out, so the
  // list fields its own.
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
  // A listener that fails can't change what is read.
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
  // An app export's points are checked only when from the build the rules version's prices were
  // copied from unchanged, which a field manual amending that build's points, as MFM 1.7 did build
  // 995's, rules out.
  const appBuild = pointsAppBuild(loaded?.vsRoster?.construction)
  const pointsCurrent = Boolean(parsed.dataVersion && appBuild && parsed.dataVersion === appBuild)
  // A BattleBase export's version is a date, so it never compares as older.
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

/** A size the datasheet no longer fields (`keptSizes`) has no price of its own to check. */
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
  // The app need not order copies as it counted their costs, so a datasheet's copies are checked by
  // their total, and not at all where one prints or prices no points.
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
 * Picks are saved as they build so the list check never reads a size the matcher settled
 * differently as a data change; a printed size (`keptSizes`) stays for the check to refuse.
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
  // An entry the rules version cannot build is kept too, so the list reports it as unavailable, by
  // its saved name and price, rather than quietly dropping what it pays for.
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
  // Only unbuilt entries are named in the review, since pricing errors also name picks that still
  // build.
  const built = new Set(priced?.units.map((unit) => unit.key) ?? [])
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

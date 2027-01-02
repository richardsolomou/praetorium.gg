import { remember } from '../core/collections'
import { detachmentNameVariants } from '../core/detachmentName'
import { matchedPlayName, nonMatchedPlayKind, normalizedNameVariants } from '../core/name'
import {
  DETACHMENTS_MAX,
  type OptionalRuleId,
  allowsPointsBudget,
  customPointsBudget,
  GAME_SIZES,
  isGameSize,
  pointsBudgetError,
  ROSTER_NAME_MAX_LENGTH,
} from '../core/battleFormat'
import { listForgeSimpleBaseNames } from '../core/listForge'
import { textNote, type TextRoster, type TextRosterUnit } from '../core/textRoster'
import { PATROL_LIMIT, patrolPick } from '../core/combatPatrol'
import { combatPatrolsFor } from './combatPatrols'
import { factionDisplayName, vsFactionOf } from './factionNames'
import { englishNames, NO_TRANSLATIONS, translationsOf, type CatalogueTranslations } from './catalogueTranslations'
import { frozenBookNames, frozenNames, NO_IMPORT_NAMES, type ImportNames } from './importNames'
import { inBook, isVsOnlyEntry } from './vsDataPoints'
import { nonMatchedPlayKindIn } from './catalogueUnit'
import { vsDetachmentName } from './vsDataNames'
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
  chapterOfDatasheets,
  enhancementDetachment,
} from './importMismatch'
import { DISPOSITIONS, type LoadedCatalogue } from './catalogueIndex'
import type { ImportVsMaps } from './importedVsPicks'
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
  withLoadoutModels,
} from './importedVsText'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { alliedSource, frozenBookDatasheets, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { vsArmyOf } from './vsDataPicks'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsUnderMinimum } from '../core/vsDataRoster'
import type { RosterPick, VsPick } from '../core/roster'
import { importReachOf, unitCandidates, unitFaction, matchesImportFaction } from './importFactions'
import { attachGroups, note, attachTextUnits } from './importedAttachments'
import { inEnglish, joinedSplit } from './importedWargearLines'

const MAX_ENTRIES = 100
const TOO_MANY_ENTRIES = `An imported roster can contain at most ${MAX_ENTRIES} entries.`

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
 * `read` where the wargear is checked against the print: every piece in the app's names, and in
 * BSData's (`bsData`) only those beyond what a model always carries.
 */
export type PrintedUnit = { label: string; unit: TextRosterUnit; read?: { bsData?: BsDataNames } }

export type UnplacedChoices = { unit: string; choices: UnplacedChoice[] }

const slug = (value: string) =>
  normalized(value)
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

type Spellings = {
  translations: CatalogueTranslations
  removed: RemovedNames
  names: ImportNames
  dataBuild?: number
  /**
   * Only the server holds these; they read a list spelled in BSData's names straight into VS Data.
   */
  vsMaps?: ImportVsMaps
  /** The official app names the models of any unit of more than one. */
  officialApp?: boolean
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
      unknown: [{ name: parsed.faction || 'Unnamed faction', reason: unmatchedFactionReason(parsed.faction, factionNames) }],
      unplaced: [],
      prints: [],
      keptSizes: new Set<number>(),
      sourceUnitCount: parsed.units.length,
    }
  }

  if (parsed.patrol) return importedPatrol(parsed.patrol, { title, faction, catalogueName: bookNames(faction).at(-1) ?? null }, loaded)

  const { detachments, named: detachmentsCalled, unknown } = importedDetachments(parsed, faction.id, loaded, spellings)
  const detachmentIds = detachments.map((detachment) => detachment.id)
  const sourceToImported = new Map<number, number>()
  const keptSizes = new Set<number>()
  const unplaced = new Map<number, Map<string, string>>()
  const prints: PrintedUnit[] = []
  const label = (unit: TextRosterUnit, at: number) =>
    parsed.units.filter((other) => normalized(other.name) === normalized(unit.name)).length > 1
      ? `${unit.name} (entry ${at + 1})`
      : unit.name
  const { namedInAnyLanguage, variantNamed, allegiancesOf, datasheetNameOf, unbuildable } = datasheetsNamedIn(
    faction,
    bookNames(faction),
    loaded,
    spellings,
  )
  // A number before a name counts units where the datasheet fields one model or never so few, or
  // beside a stated size; else it counts models, so a squad over its size is reported.
  const counted = parsed.units.map((unit) => {
    const { count, ...rest } = unit
    if (!count) return { unit, copies: 1 }
    const entryId = namedInAnyLanguage(normalized(unit.name)) ?? allegiancesOf(unit.name)[0]
    const sizes = entryId ? vsSizesOf(loaded, faction.id, entryId) : []
    // A squad of one fixed size reads any other as its own, so a line of more models keeps its
    // number, to be reported.
    if (!unit.models && sizes.length === 1 && sizes[0]! > 1 && count > sizes[0]!)
      return { unit: { ...rest, name: `${count} ${unit.name}` }, copies: 1 }
    const isSize = unit.models ? unit.models === count : !sizes.length || (sizes.at(-1)! > 1 && count >= sizes[0]!)
    return isSize ? { unit: { ...rest, models: count }, copies: 1 } : { unit: rest, copies: count }
  })
  if (counted.reduce((sum, { copies }) => sum + copies, 0) > MAX_ENTRIES) throw new Error(TOO_MANY_ENTRIES)
  parsed = { ...parsed, units: counted.flatMap(({ unit, copies }) => copiesOf(unit, copies)) }
  const upgradeNames = new Set(
    (vsDefinitionsOf(loaded)?.all('enhancement') ?? []).map((enhancement) => normalized(upgradeName(enhancement.name))),
  )
  const asVsNames = (unit: TextRosterUnit, entryId: string) => {
    const named = vsNamesOf(loaded, faction.id, entryId)
    const english = named ? inEnglish(unit, named, upgradeNames, translations) : unit
    return joinedSplit(withLoadoutModels(loaded, faction.id, entryId, english), named)
  }
  const godOf = (allegiance: string | undefined) =>
    (allegiance && vsDefinitionsOf(loaded)?.get('allegiance', allegiance)?.name) ?? allegiance ?? 'its god'
  const native = parsed.native === true
  // The catalogue can name a Legends or Crucible unit without the mark Praetorium's text prints, so
  // the datasheet's own record has to carry it.
  const markedBare = (name: string, ally?: string | null) => {
    const kind = nonMatchedPlayKind(name)
    const bare = kind ? namedInAnyLanguage(normalized(matchedPlayName(name)), ally) : undefined
    return bare && nonMatchedPlayKindIn(loaded, faction.id, bare) === kind ? bare : undefined
  }
  const units = parsed.units.flatMap((written, sourceIndex): RosterPick[] => {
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
    // A device holds no per-choice map, so it reads BSData's names by VS Data's names and the
    // reviewed spellings.
    const app = parsed.spelling === 'app'
    const bsData = !app && spellings.vsMaps ? { maps: spellings.vsMaps, entryNames: spellings.names.entryNames } : undefined
    const list = { catalogueId: faction.id, detachmentIds, officialApp: spellings.officialApp }
    // A unit whose god the list doesn't name is the one god under which its printed wargear reads
    // in full, else the first.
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
    // The list check refuses a size or loadout the datasheet no longer takes, and such a size has
    // no price of its own to check.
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
    const partly = unbuildable.has(entryId) ? undefined : vsTextPickLeavingOut(loaded, list, entryId, split, bsData)
    if (partly) {
      const where = { reach: importReachOf(loaded), catalogueId: faction.id, detachmentIds, names: appNames, removed }
      // A weapon another of the army's datasheets takes is one this datasheet doesn't offer, not a
      // name nothing answers to.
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
    // Nothing else can read it, so it comes in unbuilt for the player to add again.
    const reason = unbuildable.has(entryId)
      ? 'this datasheet is no longer available; choose a current unit'
      : 'its loadout could not be read, so add it again'
    note(unplaced, sourceIndex, [...allegiance, { name: unit.name, reason }])
    return [{ entryId, catalogueId: faction.id, ...kept }]
  })

  assumeWarlord(units, undefined, (pick) => (pick.vs && !pick.toggles ? vsCharacterOf(loaded, faction.id, pick.entryId) : undefined))
  attachTextUnits(parsed.units, units, sourceToImported)
  attachGroups(parsed.units, units, sourceToImported, { catalogueId: faction.id, detachmentIds }, loaded, datasheetNameOf, unplaced)
  // Omitted units shift saved positions, so attachments are resolved after matching.
  const importedNames = new Set([...sourceToImported.keys()].map((source) => normalized(parsed.units[source]!.name)))
  const sourceOf = (entry: number) => parsed.units.findIndex((unit) => unit.entry === entry)
  for (const [source, imported] of sourceToImported) {
    const unit = parsed.units[source]!
    if (units[imported]?.attachedTo !== undefined) continue
    if (unit.attachedToEntry !== undefined) {
      // Praetorium's text writes each joiner under its host, so the note can name that host.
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

  for (const [source, imported] of sourceToImported) {
    const unit = parsed.units[source]!
    if (unit.startsIn && units[imported] && units[imported].attachedTo === undefined) {
      units[imported].startsIn = unit.startsIn
      if (unit.redeploys) units[imported].redeploys = true
    }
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
  const borrowed = parsed.borrowedDetachment ? detachmentsCalled(parsed.borrowedDetachment) : []
  if (parsed.borrowedDetachment && borrowed.length !== 1)
    unknown.push({
      name: `Force Disposition borrowed from ${parsed.borrowedDetachment}`,
      reason: unmatchedDetachmentReason(parsed.borrowedDetachment, faction.id, importReachOf(loaded), appNames, removed),
    })
  // An export from older app data can name what a later update renamed or removed.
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

function importedDetachments(
  parsed: TextRoster,
  catalogueId: string,
  loaded: LoadedCatalogue,
  { translations, removed, names: appNames }: Spellings,
) {
  const offered = loaded.detachments.get(catalogueId)?.options ?? []
  const named = (name: string) => detachmentsNamed(name, offered, translations, appNames, loaded)
  // A list cut down to its units can keep its detachment's name on a line of its own above them.
  const unread = parsed.unread ?? []
  const namedDetachment = parsed.detachment ? undefined : unread.find((line) => named(line).length)
  const detachmentName = parsed.detachment ?? namedDetachment
  const whole = detachmentName ? named(detachmentName) : []
  // The word joining the last two, "and" or its translation, can also fall inside a detachment's
  // name, so a part splits there only where one side is a known detachment.
  const known = (name: string) => named(name).length > 0
  const joined = (part: string) => {
    const words = part.split(' ')
    for (let at = 1; at < words.length - 1; at++) {
      const sides = [words.slice(0, at).join(' '), words.slice(at + 1).join(' ')]
      if (sides.some(known)) return sides
    }
    return [part]
  }
  const parts = whole.length || !detachmentName ? [] : detachmentName.split(/,\s+/).flatMap((part) => (known(part) ? [part] : joined(part)))
  // A New Recruit export without its header still took the detachments its enhancements belong to.
  const enhancementDetachments = () => [
    ...new Set(
      parsed.units.flatMap((unit) =>
        unit.selections.flatMap((selection) => {
          const [, name] = selection.name.match(/^Enhancements?:\s*(.+)$/i) ?? []
          return enhancementDetachment(upgradeName(name ?? '').trim(), importReachOf(loaded), catalogueId, appNames) ?? []
        }),
      ),
    ),
  ]
  const matched = whole.length ? whole : detachmentName ? parts.flatMap((part) => named(part)) : enhancementDetachments()
  // A list naming none can hold enhancements from more detachments than a saved list takes.
  const detachments = matched.slice(0, DETACHMENTS_MAX)
  const unknown: UnmatchedName[] = parts
    .filter((part) => !known(part))
    .map((part) => ({ name: part, reason: unmatchedDetachmentReason(part, catalogueId, importReachOf(loaded), appNames, removed) }))
  for (const { id, name } of matched.slice(DETACHMENTS_MAX))
    unknown.push({ name: vsDetachmentName(loaded, id) ?? name, reason: `a list takes at most ${DETACHMENTS_MAX} detachments` })
  for (const line of unread)
    if (line !== namedDetachment) unknown.push({ name: line, reason: 'this line is not understood by the text importer' })
  return { detachments, named, unknown }
}

/** How a list's unit names find the datasheets of its book, `ally` being the book an allied unit names. */
function datasheetsNamedIn(
  faction: LoadedCatalogue['factions'][number],
  bookNames: readonly string[],
  loaded: LoadedCatalogue,
  { translations, names: appNames }: Spellings,
) {
  // New Recruit prints BSData's names, which are frozen; the official app's are read through VS
  // Data below.
  const vsOnlyNames = new Map(vsOnlyUnitsIn(loaded, faction.id).map(({ entryId, unit }) => [entryId, vsUnitName(unit)]))
  // A datasheet the book once offered that VS Data no longer builds answers to its frozen names,
  // after every offered unit, and comes in unbuilt so the list reports it; one VS Data defines but
  // the picker leaves out stays out, as it would build at no points.
  const unbuildable = new Set(frozenBookDatasheets(faction.id).filter((id) => !vsOnlyNames.has(id) && !vsUnitIdOf(loaded, faction.id, id)))
  const datasheetNameOf = (id: string) => frozenNames(appNames.datasheetNames, loaded, id, () => []).at(-1) ?? vsOnlyNames.get(id) ?? id
  const datasheets = [...vsOnlyNames.keys(), ...unbuildable].flatMap((id) => {
    const own = () => (vsOnlyNames.has(id) ? [vsOnlyNames.get(id)!] : [])
    const frozen = frozenNames(appNames.datasheetNames, loaded, id, own)
    // A unit only VS Data defines has no name BSData froze.
    return (frozen.length || !isVsOnlyEntry(id) ? frozen : own()).map((name) => ({ id, name: normalized(name) }))
  })
  // Other apps name a datasheet in the plural ("Myphitic Blight-haulers"), without its "[Legends]"
  // mark ("Whirlwind"), or after its faction ("Chaos Warhound Titan").
  const factionWords = new Set(bookNames.flatMap((name) => normalized(name).split(/[\s-]+/)))
  const spelled = (name: string) => name.replaceAll('defence', 'defense')
  // Praetorium's own text names each allied unit's book (`ally` null for the list's own), and only
  // that book is searched; any other list's (`ally` undefined) reads every book.
  const alliedBooks = new Map<string, string[]>()
  const alliedAs = (id: string) =>
    remember(alliedBooks, id, () => {
      const source = alliedSource(loaded, faction.id, id)
      return source ? [normalized(source), normalized(factionDisplayName(source))] : []
    })
  // Older text can name the list's own book, as Aeldari's Legends units once read as allies.
  const ownBook = new Set([normalized(faction.name), normalized(factionDisplayName(faction.name))])
  const inBookOf = (ally: string | null | undefined) => (id: string) =>
    ally === undefined || (ally === null || ownBook.has(normalized(ally)) ? !alliedAs(id).length : alliedAs(id).includes(normalized(ally)))
  const pools = new Map<string | null | undefined, typeof datasheets>()
  const poolOf = (ally: string | null | undefined) =>
    remember(pools, ally, () => (ally === undefined ? datasheets : datasheets.filter((datasheet) => inBookOf(ally)(datasheet.id))))
  const datasheetNamed = (name: string, ally?: string | null): string | undefined => {
    const pool = poolOf(ally)
    const exact =
      pool.find((datasheet) => spelled(datasheet.name) === spelled(name)) ??
      pool.find((datasheet) => spelled(datasheet.name) === `${spelled(name)} [legends]`)
    const plural = pool.filter((datasheet) => nameVariants(datasheet.name).includes(name))
    // Older official-app data names a squad by its models, as "Witchseekers" for "Witchseeker
    // Squad".
    const squad = pool.filter((datasheet) => nameVariants(datasheet.name.replace(/ (?:squad|sodality)$/, '')).includes(name))
    const found = exact?.id ?? [plural, squad].find((matches) => matches.length === 1)?.[0]!.id
    const [first, ...rest] = name.split(' ')
    return found ?? (rest.length && factionWords.has(first!) ? datasheetNamed(rest.join(' '), ally) : undefined)
  }
  // Matches the official app's or the community's translations, as the French "Mékadakka de Gros
  // Mek", with entries sharing a catalogue name resolving as that name does.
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
  // BSData splits a datasheet the official app offers a choice for, as "Soul Grinder" with
  // "Daemonic Allegiance: Tzeentch" is the "Tzeentch Soul Grinder", so the choosing line is no
  // wargear.
  const variantNamed = (unit: TextRosterUnit, ally?: string | null) =>
    unit.selections.flatMap((selection) => {
      const entryId = datasheetNamed(normalized(`${selection.name.replace(/^(?:Enhancements?|Upgrade):\s*/i, '')} ${unit.name}`), ally)
      return entryId ? [{ entryId, unit: { ...unit, selections: unit.selections.filter((other) => other !== selection) } }] : []
    })
  // Some apps print a "Soul Grinder" with no allegiance, so it comes in as the first god's for the
  // player to check.
  const allegiancesOf = (name: string, ally?: string | null) =>
    CHAOS_GODS.flatMap((god) => datasheetNamed(`${god} ${normalized(name)}`, ally) ?? [])
  return { namedInAnyLanguage, variantNamed, allegiancesOf, datasheetNameOf, unbuildable }
}

/** A patrol the book doesn't offer leaves nothing to import but its name. */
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
 * A text that lists several is stating what its detachments offer, which the list keeps open for
 * each battle to choose from.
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
 * Points alone only choose a size whose total they equal, so an unnamed number is never guessed
 * into a format.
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
 * A wargear count that doesn't divide between the units is each unit's, and the Warlord and
 * Enhancement, which a list takes once, go to the first.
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

function vsSizesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  return [...new Set(unit ? (vsDefinitionsOf(loaded)?.get('unit', unit)?.data.sizes ?? []) : [])].toSorted((a, b) => a - b)
}

/** As four Custodian Wardens from older app data. */
function vsSizeRefused(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsPick): UnplacedChoice[] {
  const sizes = vsSizesOf(loaded, catalogueId, entryId)
  const models = Object.values(vs.models).reduce((total, n) => total + n, 0)
  if (!sizes.length || sizes.includes(models)) return []
  const [min = 0, max = 0] = [sizes[0], sizes.at(-1)]
  const stepped = sizes.length === 2 || sizes.length !== max - min + 1
  return [{ name: `${models} models`, reason: squadSizeReason({ min, max, models, path: [], ...(stepped ? { options: sizes } : {}) }) }]
}

/** As more power fists than a squad may now take. */
function vsLoadoutRefused(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsPick): UnplacedChoice[] {
  const definitions = vsDefinitionsOf(loaded)
  const unit = vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !unit) return []
  const problems = vsUnitProblems(definitions, { unit, models: vs.models, options: vs.options }, vsArmyOf(loaded, catalogueId) ?? '')
  return problems.some((problem) => problem.code.startsWith('option-') && !vsUnderMinimum(problem))
    ? [{ name: 'Loadout', reason: 'the current rules refuse it as read; it came in as the list prints it, to check in the builder' }]
    : []
}

type Crowned = { toggles?: Record<string, number>; vs?: VsPick }

/**
 * A list that placed at a tournament had a Warlord even where its published text leaves it out, so
 * take the one unit that can be or, given `errors`, the one leaving the list fewest.
 */
export function assumeWarlord<T extends Crowned>(picks: readonly T[], errors?: () => number, vsWarlord?: (pick: T) => string | undefined) {
  if (picks.some((pick) => pick.vs?.warlord || Object.values(pick.toggles ?? {}).some((count) => count > 0))) return
  // A VS pick has no Warlord toggle; `vsWarlord` names the model that holds it.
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
    if (!fewest) break
  }
  crown(best, 1)
}

function detachmentsNamed<T extends { id: string; name: string }>(
  combined: string,
  options: readonly T[],
  translations: CatalogueTranslations,
  appNames: ImportNames,
  loaded: LoadedCatalogue,
): T[] {
  const english = new Map(options.map((option) => [option, frozenNames(appNames.detachmentNames, loaded, option.id, () => [option.name])]))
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

const BORROWED_DISPOSITION: OptionalRuleId = 'kotc-borrowed-disposition'
const CHAOS_GODS = ['khorne', 'nurgle', 'slaanesh', 'tzeentch']

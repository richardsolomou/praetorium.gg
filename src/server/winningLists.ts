import fs from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { listUnitCount } from '../core/attachedUnits'
import { fieldedUnits } from '../core/fieldedUnits'
import { editionFamilyId, listFamilyId } from '../core/catalogueEdition'
import { countBy, groupBy } from '../core/collections'
import { COMPARED_LISTS_MIN, listSpreads } from '../core/listComparison'
import { takenBy } from '../core/listPopularity'
import { withCurrentFamily } from '../core/retiredCatalogueIds'
import { historyList } from '../core/historyIds'
import { rosterUseProblem } from '../core/rosterLegality'
import {
  TOP_FOUR_MIN_PLAYERS,
  TOP_TOURNAMENT_PLACING,
  TOURNAMENT_LIST_WINDOW_DAYS,
  tournamentPlacingLimit,
} from '../core/tournamentDiscovery'
import { saveRosterSchema } from '../contracts/schemas'
import { version as release } from '../../package.json'
import { calculateRosterPrice } from '../shared/pricing'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { fetchWithRetry } from './fetch'
import { replaceFile } from './replaceFile'
import { completeSteps, type Steps } from '../shared/steps'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { miniHeadquartersEvents } from './miniHeadquartersLists'
import { importListhammerSnapshot, LISTHAMMER_INPUT_PREFIX, listhammerSnapshot } from './listhammerLists'
import { importedRosterDraft, importRosterInput } from './rosterImport'
import type { RosterPick } from '../core/roster'
import { vsWarlordOf } from '../shared/importedVsPicks'
import { assumeWarlord } from '../shared/rosterFiles'
import { vsFrozenDatasheetName } from '../shared/vsDataNames'
import { listedAsIn, vsOnlyUnitOf, vsUnitName } from '../shared/vsDataOffers'
import { legacyImportIds } from './legacyNames'
import { listMeasurer, measureList } from './listFigures'
import { pullWinningListsSource, publishWinningListsSource } from './winningListsSource'
import type { WinningListsObjects } from './winningListsR2'

const SOURCE = 'https://40kstats.tabletopbattles.com'
const HEADERS = { 'user-agent': 'praetorium.gg (+https://praetorium.gg)' }
/**
 * An import holds the event loop (half a second on the production server), so the pause after each is this many times
 * as long as it took, waits included, leaving requests the rest of the time while a new catalogue revision checks every list again.
 */
const PAUSE_PER_IMPORT = 4
const MEASURE_PAUSE_MAX_MS = 1000
/** How many placings are named between two turns of the event loop: a few milliseconds' work. */
const NAMED_PER_STEP = 20
/** A first fill downloads a few hundred lists, so they are spaced out rather than requested back to back. */
const FETCH_PAUSE_MS = 250

const LIST_ID = /^[0-9a-f]{32}$/
export const WINNING_LIST_GONE = 'That list is no longer available.'
const events = z.array(
  z.object({
    eventId: z.string(),
    name: z.string(),
    url: z
      .url({ protocol: /^https?$/ })
      .nullish()
      .catch(null),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    rounds: z.number().int().nullish(),
    player_count: z.number().int().nullish(),
    players: z.array(
      z.object({
        ranking: z.number().int(),
        record: z.string(),
        list: z.string().regex(LIST_ID),
        duplicateOf: z.string().regex(LIST_ID).optional(),
      }),
    ),
    /** The site that published the placing; 40k Stats' own index does not say, so it is the default. */
    source: z.enum(['40kstats', 'miniheadquarters', 'listhammer']).catch('40kstats'),
  }),
)
type Events = z.infer<typeof events>
const listhammerCache = z.object({ events, imports: z.array(z.string()) })

/** What importing one list found under one catalogue revision; null for a list with anything to fix. */
const fieldedUnitSchema = z.object({
  entryId: z.string(),
  models: z.number().int().nullable(),
  wargear: z.record(z.string(), z.number()),
  enhancements: z.array(z.string()),
  unit: z.number().int(),
})
const verdictFields = {
  name: z.string(),
  catalogueId: z.string(),
  detachmentIds: z.array(z.string()),
  disposition: z.string().nullable(),
  limit: z.number().int(),
  unitCount: z.number().int(),
  /** Each datasheet once with every copy's model count, so a search can find lists by what they field and a tally can count them. */
  datasheets: z.array(z.object({ id: z.string(), name: z.string(), models: z.array(z.number().int()) })),
  /** Each unit's loadout, which Discover's loadout filters read. */
  fielded: z.array(fieldedUnitSchema),
  points: z.number(),
  reportedPoints: z.number().nullable(),
  /** Why today's points and rules would not field it, usually a points rise since the event; null for a list legal today. */
  problem: z.enum(['over-limit', 'not-legal']).nullable(),
}
const verdictSchema = z.object(verdictFields).nullable()
type Verdict = z.infer<typeof verdictSchema>
const verdicts = z.object({ revision: z.string(), lists: z.record(z.string(), verdictSchema) })
/**
 * Older finished verdicts (for instance before `fielded` was added or reshaped) still satisfy everything the tab,
 * unit counts and non-loadout filters read, so they stand in while the current shape re-imports.
 */
const standInVerdicts = z.object({
  revision: z.string(),
  lists: z.record(z.string(), z.object({ ...verdictFields, fielded: z.array(fieldedUnitSchema).catch([]) }).nullable()),
})
/**
 * One list's import under one revision and app release, with the draft its page and get_winning_list read, so no reader
 * imports it again until either changes: a release can change how lists import while the catalogue stays the same.
 */
const importedSchema = z.object({
  revision: z.string(),
  release: z.string(),
  verdict: verdictSchema,
  draft: saveRosterSchema.nullable(),
  /** What the draft measures under the revision, by the release that measured it: another may count otherwise. */
  measured: z
    .object({
      release: z.string(),
      figures: z.object({ units: z.number(), models: z.number(), wounds: z.number(), objectiveControl: z.number() }).nullable(),
    })
    .optional()
    .catch(undefined),
})
type Imported = z.infer<typeof importedSchema>

export type WinningList = NonNullable<Verdict> & {
  id: string
  /** The family its book groups under (`currentListIds`), beside a frozen book it keeps as stored. */
  familyId?: string
  placing: number
  record: string
  event: { name: string; url: string | null; date: string; rounds: number | null; players: number | null; source: WinningListSource }
}
export type WinningListSource = Events[number]['source']

/**
 * A served list's IDs as the history reader reads them, once per import that serves it: a verdict an earlier catalogue
 * revision imported stands in while the current one re-imports, and can hold an ID a map moves now. Every reader of a
 * served list, tournament rows, counts and filters alike, reads these.
 */
function currentListIds(list: WinningList): WinningList {
  // Datasheets read with the book, through one fold-aware read: a book on a folded rules version is first read as the
  // plain one, under which the maps move its datasheets, where its own qualified ID would skip them.
  const datasheets = list.datasheets.map(({ id }) => ({ entryId: id }))
  const read = historyList({
    catalogueId: list.catalogueId,
    detachmentIds: list.detachmentIds,
    picks: [...datasheets, ...list.fielded.map(({ entryId }) => ({ entryId }))],
  })
  const entryId = (at: number) => read.picks[at]!.entryId
  return {
    ...list,
    catalogueId: read.catalogueId,
    // A frozen book no fold covers keeps its book, which loads its rules and names; its family reads as the current one.
    familyId: editionFamilyId(withCurrentFamily(read.catalogueId)),
    detachmentIds: read.detachmentIds,
    datasheets: list.datasheets.map((datasheet, at) => ({ ...datasheet, id: entryId(at) })),
    fielded: list.fielded.map((unit, at) => ({ ...unit, entryId: entryId(datasheets.length + at) })),
  }
}

/**
 * A list's datasheets with a unit its book lists once (`listedAsIn`) held once, under the entry ID its lists show it by, so a
 * list holding it by two counts once towards it, and its filter finds the list by one choice.
 */
function withUnitsOnce(loaded: LoadedCatalogue, list: WinningList): WinningList {
  const listedAs = listedAsIn(loaded, list.catalogueId)
  if (!list.datasheets.some(({ id }) => listedAs.has(id))) return list
  const units = groupBy(list.datasheets, ({ id }) => listedAs.get(id) ?? id)
  return { ...list, datasheets: [...units].map(([id, held]) => ({ ...held[0]!, id, models: held.flatMap(({ models }) => models) })) }
}

/** Deploys start the new server before stopping the old one on the same volume, so a file is never left half-written. */
const writeWhole = (file: string, text: string) => replaceFile(file, (temporary) => fs.writeFile(temporary, text))

const listFile = (directory: string, id: string) => path.join(directory, 'lists', `${id}.txt`)
const eventsFile = (directory: string) => path.join(directory, 'events.json')
const discoverEventsFile = (directory: string) => path.join(directory, 'discover-events.json')
const listhammerFile = (directory: string) => path.join(directory, 'listhammer.json')
const verdictsFile = (directory: string) => path.join(directory, 'verdicts.json')
const checkingFile = (directory: string) => path.join(directory, 'verdicts-checking.json')
const importedFile = (directory: string, id: string) => path.join(directory, 'imported', `${id}.json`)

/**
 * Refreshes the 40k Stats index and uncached Mini Headquarters lists, and incorporates any supplied Listhammer export.
 */
export async function refreshWinningLists(
  directory: string,
  objects?: WinningListsObjects | null,
  options: { publish?: boolean; listhammer?: string } = {},
) {
  const local = options.listhammer ? listhammerSnapshot.parse(JSON.parse(await fs.readFile(options.listhammer, 'utf8'))) : null
  if (objects) {
    const pulling = pullWinningListsSource(directory, objects)
    if (options.publish) await pulling
    else await pulling.catch(() => undefined)
  }
  const response = await fetchWithRetry(`${SOURCE}/data/reports/topfour.json`, { headers: HEADERS })
  if (!response.ok) throw new Error(`40k Stats placings answered ${response.status}`)
  const placings = events.parse(await response.json())
  await fs.mkdir(path.join(directory, 'lists'), { recursive: true })
  for (const { list } of placings.flatMap((event) => event.players)) {
    if (await fs.stat(listFile(directory, list)).catch(() => null)) continue
    const text = await fetchWithRetry(`${SOURCE}/data/lists/${list}.json`, { headers: HEADERS })
    if (text.ok) {
      const body = await text.text()
      await writeWhole(listFile(directory, list), body)
    }
    await sleep(FETCH_PAUSE_MS)
  }
  const writeList = (id: string, text: string) => writeWhole(listFile(directory, id), text)
  const french = await miniHeadquartersEvents(directory, writeList)
  const cached = (await readJson(listhammerFile(directory), listhammerCache)) ?? { events: [], imports: [] }
  const byId = new Map(cached.events.map((event) => [event.eventId, event]))
  const imports = new Set(cached.imports)
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const since = new Date(now.getTime() - TOURNAMENT_LIST_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)
  const inWindow = ({ date }: { date: string }) => date >= since && date <= today
  const addListhammer = async (input: unknown) => {
    const incoming = await importListhammerSnapshot(listhammerSnapshot.parse(input).filter(inWindow), async (id, text) => {
      if (!(await fs.stat(listFile(directory, id)).catch(() => null))) await writeList(id, text)
    })
    for (const event of incoming) {
      const entries = new Map(byId.get(event.eventId)?.players.map((player) => [player.list, player]))
      for (const player of event.players) entries.set(player.list, player)
      byId.set(event.eventId, { ...event, players: [...entries.values()] })
    }
  }
  if (local) await addListhammer(local)
  if (objects && options.publish) {
    // An interrupted R2 publish can expose the import marker with an older manifest that omits its roster files.
    let replay = false
    for (const { list } of cached.events.filter(inWindow).flatMap((event) => event.players)) {
      if (!(await fs.stat(listFile(directory, list)).catch(() => null))) {
        replay = true
        break
      }
    }
    for (const key of await objects.list(LISTHAMMER_INPUT_PREFIX)) {
      if (!replay && imports.has(key)) continue
      const input = await objects.get(key)
      if (!input) throw new Error('Listhammer snapshot is missing')
      await addListhammer(JSON.parse(new TextDecoder().decode(input)))
      imports.add(key)
    }
  }
  const listhammer = [...byId.values()]
  if (local || imports.size !== cached.imports.length) {
    await writeWhole(listhammerFile(directory), JSON.stringify({ events: listhammer, imports: [...imports] }))
  }
  const miniEvents = events.parse(french.events)
  const supported = [...placings, ...miniEvents]
  const recent = listhammer.filter(inWindow)
  const all = [...supported, ...(await supplementalPlacings(directory, supported, recent))].toSorted((left, right) =>
    right.date.localeCompare(left.date),
  )
  // The old web process can still read the shared cache while its replacement starts.
  const legacy = [
    ...placings,
    ...miniEvents.map((event) => ({ ...event, players: event.players.filter(({ ranking }) => ranking <= TOP_TOURNAMENT_PLACING) })),
  ].toSorted((left, right) => right.date.localeCompare(left.date))
  await writeWhole(eventsFile(directory), JSON.stringify(legacy))
  await writeWhole(discoverEventsFile(directory), JSON.stringify(all))
  if (objects && options.publish) await publishWinningListsSource(directory, objects)
  if (french.failure) throw french.failure
}

/** Keep the existing public ID when a source already supplies a list for the same event and placing. */
async function supplementalPlacings(directory: string, supported: Events, supplemental: Events): Promise<Events> {
  const keyOf = (url: string) => {
    const { hostname, pathname } = new URL(url)
    return hostname.replace(/^www\./, '') + pathname.replace(/\/$/, '')
  }
  const byUrl = new Map(supported.flatMap((event) => (event.url ? [[keyOf(event.url), event] as const] : [])))
  const result: Events = []
  for (const event of supplemental) {
    const existing = event.url ? byUrl.get(keyOf(event.url)) : undefined
    const players = []
    for (const player of event.players) {
      const published = existing?.players.filter(({ ranking }) => ranking === player.ranking)
      const counterpart = published?.length === 1 ? published[0] : undefined
      if (
        counterpart &&
        player.ranking <= tournamentPlacingLimit(existing?.player_count) &&
        event.players.filter(({ ranking }) => ranking === player.ranking).length === 1 &&
        (await fs.stat(listFile(directory, counterpart.list)).catch(() => null))?.size
      ) {
        // The Listhammer URL may already have been shared if the other source filled this slot later.
        players.push({ ...player, duplicateOf: counterpart.list })
      } else {
        players.push(player)
      }
    }
    if (players.length) result.push({ ...event, players })
  }
  return result
}

/** A list's import, kept only when it has nothing to review: its verdict, whether it is legal today, and the draft it was read as. */
async function importWinningList(text: string) {
  const imported = await importRosterInput(text).catch(() => null)
  if (!imported) return null
  const { result } = imported
  if (!result.catalogueId || !result.units.length || result.unknown.length || result.unplaced.length) return null
  const limit = 'limit' in result ? result.limit : null
  if (!limit) return null
  const disposition = 'disposition' in result ? (result.disposition ?? null) : null
  const roster = { catalogueId: result.catalogueId, detachmentIds: result.detachmentIds, disposition, limit, units: result.units }
  const price = () => calculateRosterPrice(roster, imported.loaded, imported.rules)
  assumeWarlord<RosterPick>(
    result.units,
    () => price()?.errors.length ?? Number.POSITIVE_INFINITY,
    (pick) => (imported.loaded ? vsWarlordOf(imported.loaded, roster.catalogueId, pick.entryId) : undefined),
  )
  const priced = price()
  if (!priced) return null
  const verdict: NonNullable<Verdict> = {
    // The importers' stand-in for an unnamed list; left empty, a card names it by faction and detachments instead.
    name: result.name === 'Imported list' ? '' : result.name,
    catalogueId: result.catalogueId,
    detachmentIds: [...result.detachmentIds],
    disposition,
    limit,
    unitCount: listUnitCount(result.units.map((unit) => ({ attachedTo: 'attachedTo' in unit ? unit.attachedTo : undefined }))),
    datasheets: fielded(priced.units),
    fielded: fieldedUnits(result.units, (position) => priced.units.find((unit) => unit.key === position)),
    points: priced.points,
    reportedPoints: result.reportedPoints,
    problem: rosterUseProblem(priced, { limit })?.kind ?? null,
  }
  return { verdict, draft: importedRosterDraft(result) }
}

/** Imports a list and keeps the result under the revision. */
async function importAndKeep(directory: string, id: string, text: string, revision: string): Promise<Imported> {
  const imported = await importWinningList(text)
  const kept = { revision, release, verdict: imported?.verdict ?? null, draft: imported?.draft ?? null }
  await fs.mkdir(path.dirname(importedFile(directory, id)), { recursive: true })
  await writeWhole(importedFile(directory, id), JSON.stringify(kept))
  return kept
}

function fielded(units: readonly { entryId: string; name: string; size: { models: number } }[]) {
  const datasheets = new Map<string, { id: string; name: string; models: number[] }>()
  for (const unit of units) {
    const datasheet = datasheets.get(unit.entryId) ?? { id: unit.entryId, name: unit.name, models: [] }
    datasheet.models.push(unit.size.models)
    datasheets.set(unit.entryId, datasheet)
  }
  return [...datasheets.values()]
}

const placed = (
  verdict: NonNullable<Verdict>,
  id: string,
  event: Events[number],
  player: Events[number]['players'][number],
): WinningList => ({
  ...verdict,
  id,
  placing: player.ranking,
  record: player.record,
  event: {
    name: event.name,
    url: event.url ?? null,
    date: event.date,
    rounds: event.rounds ?? null,
    players: event.player_count ?? null,
    source: event.source,
  },
})

const readJson = async <T>(file: string, schema: z.ZodType<T>) => {
  const text = await fs.readFile(file, 'utf8').catch(() => null)
  try {
    return text === null ? null : schema.safeParse(JSON.parse(text)).data
  } catch {
    return null
  }
}

const readTournamentEvents = async (directory: string) =>
  (await readJson(discoverEventsFile(directory), events)) ?? readJson(eventsFile(directory), events)

/** Each cached placing with a clean verdict, newest first; a list taken to several events is shown once, at its newest placing, as its own page does. */
function placedLists(cached: Events, known: Record<string, Verdict>) {
  const found = new Map<string, WinningList>()
  const topFour = new Map<string, WinningList>()
  for (const event of cached)
    for (const player of event.players) {
      const list = known[player.list]
      if (
        !list ||
        (player.duplicateOf && known[player.duplicateOf]) ||
        player.ranking < 1 ||
        player.ranking > tournamentPlacingLimit(event.player_count)
      )
        continue
      const alreadyShown = found.has(player.list)
      const inTopFour = isTopFour(player.ranking, event.player_count) && !topFour.has(player.list)
      if (alreadyShown && !inTopFour) continue
      const entry = placed(list, player.list, event, player)
      if (!alreadyShown) found.set(player.list, entry)
      // A tenth-place finish of the same roster must not hide an earlier top-four finish from the stats.
      if (inTopFour) topFour.set(player.list, entry)
    }
  const sorted = (entries: Map<string, WinningList>) =>
    [...entries.values()].sort((left, right) => right.event.date.localeCompare(left.event.date) || left.placing - right.placing)
  return { lists: sorted(found), topFour: sorted(topFour) }
}

type PlacedLists = ReturnType<typeof placedLists>

const isTopFour = (placing: number, players: number | null | undefined) =>
  placing >= 1 && placing <= TOP_TOURNAMENT_PLACING && (players == null || players >= TOP_FOUR_MIN_PLAYERS)

/** The lists the last finished import found and the revision it ran under, read without importing anything. */
export async function finishedLists(directory: string) {
  const cached = await readTournamentEvents(directory)
  if (!cached) return null
  const strict = await readJson(verdictsFile(directory), verdicts)
  if (strict) return { revision: strict.revision, ...placedLists(cached, strict.lists), current: true }
  const standIn = await readJson(verdictsFile(directory), standInVerdicts)
  return standIn ? { revision: standIn.revision, ...placedLists(cached, standIn.lists), current: false } : null
}

/**
 * Every cached placing whose list imports with nothing to review under this catalogue revision, which is what keeps a
 * list built for datasheets or options since removed out, whatever its age; one that is no longer legal, such as after
 * a points rise, is kept with its problem. Verdicts are kept on disk per revision, the last finished import's apart
 * from the one in progress, so a restart repeats no import, a day adds only new lists, and the finished lists stay
 * readable until a new revision's import finishes. `progress` gets those found so far as it goes.
 */
export async function importableLists(
  directory: string,
  revision: string,
  progress: (found: PlacedLists) => void = () => undefined,
): Promise<PlacedLists | null> {
  const cached = await readTournamentEvents(directory)
  if (!cached) return null
  // A cache written in an older shape fails the strict schema and is read as empty, so every list is imported again.
  const finished = await readJson(verdictsFile(directory), verdicts)
  const checking = await readJson(checkingFile(directory), verdicts)
  const known: Record<string, Verdict> =
    finished?.revision === revision ? finished.lists : checking?.revision === revision ? checking.lists : {}
  if (finished?.revision !== revision && Object.keys(known).length) progress(placedLists(cached, known))
  let imported = 0
  for (const { list, duplicateOf } of cached.flatMap((event) => event.players)) {
    if ((duplicateOf && known[duplicateOf]) || list in known) continue
    const text = await fs.readFile(listFile(directory, list), 'utf8').catch(() => null)
    if (text === null) continue
    const started = performance.now()
    known[list] = (await importAndKeep(directory, list, text, revision)).verdict
    const took = performance.now() - started
    // Saved as it goes, so a restart part way through carries on rather than starting again.
    if (++imported % 25 === 0) {
      await writeWhole(checkingFile(directory), JSON.stringify({ revision, lists: known }))
      progress(placedLists(cached, known))
    }
    await sleep(PAUSE_PER_IMPORT * took)
  }
  if (imported > 0 || finished?.revision !== revision) {
    await writeWhole(verdictsFile(directory), JSON.stringify({ revision, lists: known }))
  }
  await fs.rm(checkingFile(directory), { force: true })
  return placedLists(cached, known)
}

/**
 * A faction's lists legal today, or every one when asked. A faction is its family, so a list imported under one rules
 * version counts towards a roster built under another. Both books are current ones: served lists read through the
 * history reader (`currentListIds`), and a requested book through the stored-roster reader at ingress.
 */
const factionLists = (lists: readonly WinningList[], catalogueId: string, includeNoLongerLegal = false) => {
  const family = editionFamilyId(catalogueId)
  return lists.filter(
    (list) => isTopFour(list.placing, list.event.players) && (includeNoLongerLegal || !list.problem) && listFamilyId(list) === family,
  )
}

/** How many of a faction's lists legal today field each datasheet, counting a list once however many copies it takes. */
export function unitCounts(lists: readonly WinningList[], catalogueId: string, battleSize?: number) {
  return countedUnits(factionLists(lists, catalogueId).filter((list) => !battleSize || list.limit === battleSize))
}

function countedUnits(lists: readonly WinningList[]) {
  return { lists: lists.length, units: Object.fromEntries(takenBy(lists, (list) => list.datasheets).map((unit) => [unit.id, unit.lists])) }
}

/** A faction's lists, counted by family as unitCounts counts them, narrowed to one detachment and one battle size when given. */
export function matchingLists(
  lists: readonly WinningList[],
  catalogueId: string,
  { detachmentId, battleSize, includeNoLongerLegal }: { detachmentId?: string; battleSize?: number; includeNoLongerLegal?: boolean } = {},
) {
  return factionLists(lists, catalogueId, includeNoLongerLegal).filter(
    (list) => (!detachmentId || list.detachmentIds.includes(detachmentId)) && (!battleSize || list.limit === battleSize),
  )
}

/**
 * The published lists a roster is compared with: every place the Tournament lists page shows of the faction at that battle
 * size, as its own counts are, but only those legal today, since a list over its points holds more than a roster can.
 */
const comparedLists = (lists: readonly WinningList[], catalogueId: string, battleSize: number) => {
  const family = editionFamilyId(catalogueId)
  return lists.filter((list) => !list.problem && list.limit === battleSize && listFamilyId(list) === family)
}

/** Every datasheet the lists field with how many lists field it, most first, and the unit sizes taken, most common first. */
export function fieldedDatasheets(lists: readonly WinningList[]) {
  return takenBy(lists, (list) => list.datasheets).map(({ id, taken, lists: count, by }) => {
    const sizes = countBy(
      by.flatMap((list) => list.datasheets.flatMap((datasheet) => (datasheet.id === id ? datasheet.models : []))),
      (size) => size,
    )
    return {
      entryId: id,
      name: taken.name,
      lists: count,
      models: [...sizes].toSorted(([leftSize, left], [rightSize, right]) => right - left || leftSize - rightSize).map(([size]) => size),
    }
  })
}

/** The faction's lists legal today that field one datasheet, newest first, each with its copies' model counts, out of how many. */
export function unitLists(lists: readonly WinningList[], catalogueId: string, entryId: string) {
  const faction = factionLists(lists, catalogueId)
  return {
    of: faction.length,
    lists: faction.flatMap(({ datasheets, ...list }) => {
      const datasheet = datasheets.find((candidate) => candidate.id === entryId)
      return datasheet
        ? [{ id: list.id, name: list.name, placing: list.placing, record: list.record, event: list.event, models: datasheet.models }]
        : []
    }),
  }
}

/**
 * The importable lists, read again in the background whenever the cache or the catalogue changes. A reader gets the
 * last finished answer, even one from an earlier revision, or the lists found so far before any import has finished.
 */
export function winningListsStore(
  directory: string,
  catalogue: () => LoadedCatalogue | null,
  onError: (error: unknown) => void,
  objects: WinningListsObjects | null = null,
) {
  let shown: (PlacedLists & { revision: string; version: number; complete: boolean; current: boolean }) | null = null
  let version = 0
  let running: Promise<void> | null = null
  let active: { revision: string; version: number } | null = null
  let pendingRead = false
  let loadingFinished: Promise<void> | null = null
  const readEvents = () => readTournamentEvents(directory)
  // Only a refresh rewrites the events, so they are read once per refresh rather than per list read.
  let placings: { version: number; events: ReturnType<typeof readEvents> } | null = null
  const cachedEvents = () => {
    placings = placings?.version === version ? placings : { version, events: readEvents() }
    return placings.events
  }
  // Datasheets are named on read, as VS Data names them, with no BSData tree read (`vsFrozenDatasheetName`): the frozen
  // names tell a name two datasheets share, which would read back as the other. One VS Data has no record for, or
  // shares, keeps the name its verdict stored.
  const named = (stored: WinningList): WinningList => {
    const current = currentListIds(stored)
    const loaded = catalogue()
    if (!loaded) return current
    const list = withUnitsOnce(loaded, current)
    const shared = new Set(listedAsIn(loaded, list.catalogueId).values())
    // A unit several datasheets stand for is named as the unit, as its row is, not as the one of them the list held.
    const unitName = (id: string) => {
      const unit = shared.has(id) ? vsOnlyUnitOf(loaded, list.catalogueId, id) : undefined
      return unit && vsUnitName(unit)
    }
    return {
      ...list,
      datasheets: list.datasheets.map((datasheet) => ({
        ...datasheet,
        name:
          unitName(datasheet.id) ??
          vsFrozenDatasheetName(loaded, list.catalogueId, datasheet.id, legacyImportIds.datasheetNames) ??
          datasheet.name,
      })),
    }
  }
  function* namePlacingsSteps({ lists, topFour }: PlacedLists): Steps<PlacedLists> {
    const names = new Map<WinningList, WinningList>()
    for (const list of lists) {
      if (names.size && names.size % NAMED_PER_STEP === 0) yield
      names.set(list, named(list))
    }
    yield
    return { lists: [...names.values()], topFour: topFour.map((list) => names.get(list) ?? named(list)) }
  }
  const namePlacings = (found: PlacedLists) => completeStepsCooperatively(namePlacingsSteps(found))
  const loadFinished = () => {
    if (shown) return Promise.resolve()
    const reading = version
    return (loadingFinished ??= (async () => {
      let finished = await finishedLists(directory)
      if (!finished && objects) {
        await pullWinningListsSource(directory, objects).catch(onError)
        finished = await finishedLists(directory)
      }
      if (!finished || shown) return
      const current = await namePlacings(finished)
      if (!shown) shown = { ...finished, ...current, version: reading, complete: true }
    })()
      .catch(onError)
      .finally(() => {
        loadingFinished = null
      }))
  }
  const read = () => {
    const revision = catalogue()?.revision
    if (!revision) return
    if (running) {
      if (active && (active.revision !== revision || active.version !== version)) pendingRead = true
      return
    }
    if (shown?.complete && shown.current && shown.revision === revision && shown.version === version) return
    const reading = version
    active = { revision, version: reading }
    // Lists found so far stand in only for none or for an earlier partial read, never for a finished one.
    const partial = (found: PlacedLists) => {
      if (!shown?.complete)
        shown = { ...completeSteps(namePlacingsSteps(found)), revision, version: reading, complete: false, current: true }
    }
    running = (async () => {
      // After a restart, the last finished lists stand in while a new revision or schema is checked, rather than a partial set.
      await loadFinished()
      const found = await importableLists(directory, revision, partial)
      if (found) shown = { ...(await namePlacings(found)), revision, version: reading, complete: true, current: true }
    })()
      .catch(onError)
      .finally(() => {
        running = null
        active = null
        if (pendingRead) {
          pendingRead = false
          read()
        }
      })
  }
  const importOf = (id: string) => readJson(importedFile(directory, id), importedSchema)
  // The draft its verdict was read with, whichever release imported it, since that verdict is what counts the list.
  const measured = listMeasurer({
    revision: () => catalogue()?.revision,
    kept: async (id, revision) => {
      const held = await importOf(id)
      return held?.revision === revision && held.measured
        ? { figures: held.measured.figures, current: held.measured.release === release }
        : undefined
    },
    measure: async (id, revision) => {
      let held = await importOf(id)
      if (held?.revision !== revision)
        held = await importAndKeep(directory, id, await fs.readFile(listFile(directory, id), 'utf8'), revision)
      const figures = held.draft && held.verdict && !held.verdict.problem ? await measureList(held.draft) : null
      await writeWhole(importedFile(directory, id), JSON.stringify({ ...held, measured: { release, figures } }))
      return figures
    },
    // Somebody is waiting for these, so a list that ran into a one-off load doesn't hold the rest back for as long again.
    pause: (took) => sleep(Math.min(PAUSE_PER_IMPORT * took, MEASURE_PAUSE_MAX_MS)),
    onError,
  })
  return {
    /** Loads the last finished import from disk without importing, so startup reads see cached lists straight away. */
    prepare: loadFinished,
    /** The lists found so far, null before any, and whether the first import is still checking more. */
    lists: (topFour = false) => {
      read()
      return { lists: (topFour ? shown?.topFour : shown?.lists) ?? null, checking: !shown?.complete }
    },
    /** Null until the first import finishes, since a count out of part of the lists would mark the wrong units. */
    unitCounts: (catalogueId: string, battleSize?: number) => {
      read()
      return shown?.complete ? unitCounts(shown.topFour, catalogueId, battleSize) : null
    },
    /**
     * How the faction's published lists at a battle size spread in each of `ROSTER_FIGURES`, null where too few can be
     * compared. `waiting` counts the lists still to be measured, none of which are in the answer until all are; null
     * until the first import finishes.
     */
    comparison: async (catalogueId: string, battleSize: number) => {
      read()
      if (!shown?.complete) return null
      const lists = comparedLists(shown.lists, catalogueId, battleSize)
      if (lists.length < COMPARED_LISTS_MIN) return { lists: lists.length, waiting: 0, spreads: null }
      const known = await measured(lists.map(({ id }) => id))
      const waiting = lists.filter(({ id }) => !known.has(id)).length
      if (waiting) return { lists: lists.length, waiting, spreads: null }
      const figures = lists.flatMap(({ id }) => known.get(id) ?? [])
      return { lists: figures.length, waiting: 0, spreads: listSpreads(figures) }
    },
    unitLists: (catalogueId: string, entryId: string) => {
      read()
      const loaded = catalogue()
      const listed = (loaded && listedAsIn(loaded, catalogueId).get(entryId)) ?? entryId
      return shown?.complete ? unitLists(shown.topFour, catalogueId, listed) : null
    },
    refresh: async () => {
      await refreshWinningLists(directory, objects)
      version++
      read()
    },
    /**
     * One placing with the units it imports as, the draft save_roster takes and its army text, as imported under the
     * current revision and release; null for a list that is not shown. Only a list not yet imported under both is imported now.
     */
    list: async (id: string) => {
      const revision = catalogue()?.revision
      if (!LIST_ID.test(id) || !revision) return null
      const event = (await cachedEvents())?.find((candidate) => candidate.players.some((player) => player.list === id))
      const player = event?.players.find((candidate) => candidate.list === id)
      const text = await fs.readFile(listFile(directory, id), 'utf8').catch(() => null)
      if (!event || !player || !text) return null
      const kept = await importOf(id)
      const { verdict, draft } =
        kept?.revision === revision && kept.release === release ? kept : await importAndKeep(directory, id, text, revision)
      return verdict && draft ? { list: named(placed(verdict, id, event, player)), units: draft.picks, draft, text } : null
    },
  }
}

export type WinningListsStore = ReturnType<typeof winningListsStore>

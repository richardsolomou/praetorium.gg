import { uniqueBy, remember } from './collections'
import {
  type AbilitySearchFields,
  type DatasheetSearchFields,
  type DatasheetSearchReason,
  fuzzyNameScore,
  matchDatasheet,
  strongestMatches,
  matchSearchText,
  prepareDatasheetSearch,
  prepareSearchText,
  queryWords,
} from './datasheetSearch'
import type { CatalogueEdition } from './catalogueEdition'
import type { NonMatchedPlayKind } from './name'
import { rosterLabel } from './rosterLabel'
import { escapeRegExp } from './text'
import { pointsLabel } from './battleFormat'

export type GlobalSearchResult = {
  id: string
  group: 'Pages' | 'Factions' | 'Datasheets' | 'Detachments' | 'Missions' | 'Rules' | 'Your rosters' | 'Your battles'
  label: string
  detail: string
  href: string
  faction?: {
    slug: string
    displayName: string
    icon: string | null
    edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status' | 'description'> | null
  }
  matchReasons?: DatasheetSearchReason[]
  /** A typo-tolerant fallback, shown separately from direct matches. */
  fuzzy?: boolean
  nonMatchedPlay?: NonMatchedPlayKind
}

export type IndexedResult = { search: string; result: GlobalSearchResult }
export type IndexedDetachment = IndexedResult & {
  cards?: { kind: 'detachment rule' | 'enhancement' | 'upgrade' | 'stratagem'; name: string; description: string | null }[]
}
/** Only the server searches `summary`. */
export type IndexedRule = IndexedResult & { summary?: string | null }
export type IndexedDatasheet = {
  targetId: string
  allied: boolean
  name: string
  fields: DatasheetSearchFields
  result: GlobalSearchResult
}
export type GlobalSearchIndex = {
  factions: IndexedResult[]
  detachments: IndexedDetachment[]
  datasheets: IndexedDatasheet[]
  missions: IndexedResult[]
  rules: IndexedRule[]
}

export const datasheetResultId = (catalogueId: string, entryId: string) => `datasheet:${catalogueId}:${entryId}`

/**
 * By entry ID, for a book's own search to find what the site's does, less the rules most of the book carries: its army
 * rule narrows nothing there, and Synapse would bury the units with the Synapse keyword.
 */
export function abilityFieldsIn(index: GlobalSearchIndex, catalogueId: string): Record<string, AbilitySearchFields> {
  const prefix = datasheetResultId(catalogueId, '')
  const book = index.datasheets.filter(({ result }) => result.id.startsWith(prefix))
  const own = book.filter(({ allied }) => !allied)
  const carried = new Map<string, number>()
  for (const { fields } of own) for (const name of fields.abilities) carried.set(name, (carried.get(name) ?? 0) + 1)
  return Object.fromEntries(
    book.map(({ result, fields: { abilities, abilityDescriptions } }) => [
      result.id.slice(prefix.length),
      { abilities: abilities.filter((name) => (carried.get(name) ?? 0) * 2 <= own.length), abilityDescriptions },
    ]),
  )
}

export function searchReference(query: string, index: GlobalSearchIndex): GlobalSearchResult[] {
  const wanted = query.toLowerCase()
  const words = queryWords(query)
  return [
    ...catalogueResults(wanted, words, index),
    ...namedFirst(
      wanted,
      index.missions.filter((entry) => entry.search.includes(wanted)).map((entry) => entry.result),
    ),
    ...ruleResults(wanted, words, index.rules),
  ]
}

/**
 * A keyword is often named only in the rules that treat it differently, so rules whose summary mentions the query follow
 * those it names, as "towering" finds Plunging Fire.
 */
function ruleResults(wanted: string, words: readonly string[], rules: readonly IndexedRule[]) {
  const named = rules.filter((entry) => entry.search.includes(wanted))
  const mentioned = rules.filter(
    (entry) => !entry.search.includes(wanted) && entry.summary && matchSearchText(words, entry.summary) !== null,
  )
  return [
    ...namedFirst(
      wanted,
      named.map((entry) => entry.result),
    ),
    ...mentioned.map((entry) => entry.result),
  ]
}

/**
 * Lower first: the whole name, whole words, the start of a word, inside one ("cover" in "Recovery"), then a match
 * elsewhere, such as a rule number.
 */
function nameRank(query: string, result: GlobalSearchResult) {
  const name = result.label.toLowerCase()
  const wanted = query.trim().toLowerCase()
  if (!wanted || !name.includes(wanted)) return 5
  if (name === wanted) return 0
  const escaped = escapeRegExp(wanted)
  if (new RegExp(String.raw`(^|\W)${escaped}(\W|$)`).test(name)) return name.startsWith(wanted) ? 1 : 2
  return new RegExp(String.raw`(^|\W)${escaped}`).test(name) ? 3 : 4
}

const namedFirst = (query: string, results: readonly GlobalSearchResult[]) =>
  results.toSorted((left, right) => nameRank(query, left) - nameRank(query, right))

function catalogueResults(wanted: string, words: readonly string[], index: GlobalSearchIndex): GlobalSearchResult[] {
  const results: GlobalSearchResult[] = [
    ...index.factions.filter((entry) => entry.search.includes(wanted)).map((entry) => entry.result),
    ...detachmentResults(words, index.detachments),
  ]
  const datasheets = new Map<string, { primary: RankedResult[]; allied?: RankedResult }>()
  const matches = index.datasheets.flatMap((entry) => {
    const match = matchDatasheet(words, entry.fields)
    return match ? [{ entry, match }] : []
  })
  for (const { entry, match } of strongestMatches(matches)) {
    const result = match.reasons.length ? { ...entry.result, matchReasons: match.reasons } : entry.result
    const found = datasheets.get(entry.targetId) ?? { primary: [] }
    const ranked = { result, score: match.score }
    if (entry.allied) found.allied ??= ranked
    else found.primary.push(ranked)
    datasheets.set(entry.targetId, found)
  }
  const direct = datasheetResults(datasheets)
  results.push(...(direct.length ? direct : fuzzyDatasheetResults(index.datasheets, words)))
  return results
}

function detachmentResults(words: readonly string[], entries: IndexedDetachment[]): GlobalSearchResult[] {
  return bestFirst(
    entries.flatMap((entry) => {
      const titleScore = matchSearchText(words, entry.search)
      if (titleScore !== null) return [{ result: entry.result, score: titleScore }]
      const matches = (entry.cards ?? [])
        .flatMap((card) => {
          const nameScore = matchSearchText(words, card.name)
          const effectScore = card.description ? matchSearchText(words, cardText(card)) : null
          const score = nameScore ?? (effectScore === null ? null : 100 + effectScore)
          return score === null ? [] : [{ score, reason: { kind: card.kind, value: card.name } }]
        })
        .toSorted((left, right) => left.score - right.score)
      return matches.length
        ? [{ result: { ...entry.result, matchReasons: matches.slice(0, 3).map(({ reason }) => reason) }, score: 10 + matches[0]!.score }]
        : []
    }),
  )
}

const cardTexts = new WeakMap<NonNullable<IndexedDetachment['cards']>[number], string>()

/** Built once so its normalization is looked up rather than redone. */
const cardText = (card: NonNullable<IndexedDetachment['cards']>[number]) =>
  remember(cardTexts, card, () => `${card.name} ${card.description}`)

/** Yields between slices so it can run while idle. */
export function* prepareReferenceSearch(index: GlobalSearchIndex) {
  for (const [at, entry] of index.datasheets.entries()) {
    prepareDatasheetSearch(entry.fields)
    if (at % 200 === 199) yield
  }
  for (const [at, entry] of index.detachments.entries()) {
    prepareSearchText(entry.search)
    for (const card of entry.cards ?? []) {
      prepareSearchText(card.name)
      if (card.description) prepareSearchText(cardText(card))
    }
    if (at % 40 === 39) yield
  }
}

type RankedResult = { result: GlobalSearchResult; score: number }

const bestFirst = (ranked: readonly RankedResult[]) =>
  ranked
    .toSorted((left, right) => left.score - right.score || left.result.label.localeCompare(right.result.label))
    .map(({ result }) => result)

const datasheetResults = (datasheets: ReadonlyMap<string, { primary: RankedResult[]; allied?: RankedResult }>) =>
  bestFirst([...datasheets.values()].flatMap((found) => (found.primary.length ? found.primary : found.allied ? [found.allied] : [])))

function fuzzyDatasheetResults(datasheets: readonly IndexedDatasheet[], words: readonly string[]) {
  const found = new Map<string, RankedResult>()
  for (const entry of datasheets) {
    const score = fuzzyNameScore(words, entry.name)
    if (score === null) continue
    const existing = found.get(entry.targetId)
    if (existing && existing.score <= score) continue
    found.set(entry.targetId, { score, result: { ...entry.result, fuzzy: true } })
  }
  return bestFirst([...found.values()])
}

export const SEARCH_MIN_LENGTH = 2

export const OWN_SEARCH_BATTLES = 50

/**
 * For groups whose results are named alike: rules lead, as a word nothing is named for ("towering") is usually a keyword
 * many datasheets carry and a few rules explain.
 */
const SEARCH_GROUPS: GlobalSearchResult['group'][] = [
  'Pages',
  'Factions',
  'Rules',
  'Datasheets',
  'Detachments',
  'Missions',
  'Your rosters',
  'Your battles',
]

type SearchedRoster = { id: string; name: string; limit: number; catalogueId: string; detachmentIds: readonly string[] }
type SearchedFaction = { id: string; displayName: string; detachments: readonly { id: string; name: string }[] }

export function ownSearchLists<B extends OwnSearchData['battles'][number]>(
  rosters: readonly SearchedRoster[],
  battles: readonly B[],
  factions: readonly SearchedFaction[],
): OwnSearchData {
  return {
    rosters: rosters.map((roster) => {
      const faction = factions.find((entry) => entry.id === roster.catalogueId)
      return {
        ...roster,
        label: faction
          ? rosterLabel({
              factionName: faction.displayName,
              detachmentNames: roster.detachmentIds.flatMap((id) =>
                faction.detachments.filter((entry) => entry.id === id).map((entry) => entry.name),
              ),
              limit: roster.limit,
            })
          : '',
      }
    }),
    battles: uniqueBy(battles, (battle) => battle.token).slice(0, OWN_SEARCH_BATTLES),
  }
}

export function searchAll(query: string, index: GlobalSearchIndex, own: OwnSearchData | null) {
  return inSearchOrder(query, [...searchReference(query, index), ...searchOwn(query, own)])
}

/**
 * A group with a result named like the query leads one that only mentions it, so "cover" opens on the Cover rules rather
 * than every datasheet with a cover ability.
 */
export function searchGroupsFor(query: string, results: readonly GlobalSearchResult[]) {
  const best = (group: GlobalSearchResult['group']) =>
    Math.min(...results.filter((result) => result.group === group).map((result) => nameRank(query, result)))
  return SEARCH_GROUPS.map((group) => ({ group, score: best(group) }))
    .filter(({ score }) => score !== Infinity)
    .toSorted((left, right) => left.score - right.score)
    .map(({ group }) => group)
}

export const inSearchOrder = (query: string, results: readonly GlobalSearchResult[]) =>
  searchGroupsFor(query, results).flatMap((group) => results.filter((result) => result.group === group))

export type OwnSearchData = {
  rosters: { id: string; name: string; limit: number; label: string }[]
  battles: { token: string; status: string; players: string[]; armies: (string | null)[]; mission: { name: string } | null }[]
}

function searchOwn(query: string, mine: OwnSearchData | null): GlobalSearchResult[] {
  const wanted = query.toLowerCase()
  const matches = (...text: (string | null | undefined)[]) => text.filter(Boolean).join(' ').toLowerCase().includes(wanted)
  if (!mine) return []

  const results: GlobalSearchResult[] = []
  for (const roster of mine.rosters) {
    // An unnamed list is found by its setup label alone, as pricing every list per keystroke to reach its units would cost
    // every search.
    const name = roster.name || roster.label
    if (!matches(name)) continue
    results.push({
      id: `roster:${roster.id}`,
      group: 'Your rosters',
      label: name,
      detail: pointsLabel(roster.limit),
      href: `/rosters/${roster.id}`,
    })
  }
  for (const battle of mine.battles) {
    const label = battle.armies.filter(Boolean).join(' vs ') || battle.players.join(' vs ')
    if (!matches(label, ...battle.players, battle.mission?.name)) continue
    results.push({
      id: `battle:${battle.token}`,
      group: 'Your battles',
      label,
      detail: battle.mission?.name ?? battle.status,
      href: `/battles/${battle.token}`,
    })
  }
  return ['Your rosters', 'Your battles'].flatMap((group) => results.filter((result) => result.group === group).slice(0, 12))
}

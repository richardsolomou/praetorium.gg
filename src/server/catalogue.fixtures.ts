/**
 * Catalogue tests describe books in the shape BSData wrote them, but the shelf reads only their revision, books,
 * Detachments and one VS Data unit per datasheet, never their costs, profiles or rules.
 */

import { hash } from 'node:crypto'
import { compareText } from '../core/text'
import { nonMatchedPlayKind } from '../core/name'
import { textToken } from '../core/sourceText'
import type { Definition, DefinitionKind, VsDataConstruction, VsDataDefinitions } from '../core/vsDataConstruction'
import { DISPOSITIONS, type LoadedCatalogue } from '../shared/catalogueIndex'
import { routeSlug } from '../core/slug'
import { type VsCurrent, vsCurrentOf } from '../shared/vsCurrent'
import { type VsRosterData, vsRosterData } from '../shared/vsDataLegality'
import type { VsDataIds } from '../shared/vsDataPoints'

export const PTS = 'cost-pts'
const ENHANCEMENTS = 'cost-enhancements'

export type FixtureEntry = {
  id: string
  name?: string
  type?: string
  targetId?: string
  hidden?: boolean
  categoryLinks?: { name?: string; [key: string]: unknown }[]
  selectionEntries?: FixtureEntry[]
  selectionEntryGroups?: FixtureEntry[]
  entryLinks?: FixtureEntry[]
  [key: string]: unknown
}

export type FixtureBook = {
  id?: string
  name?: string
  library?: boolean
  selectionEntries?: FixtureEntry[]
  sharedSelectionEntries?: FixtureEntry[]
  sharedSelectionEntryGroups?: FixtureEntry[]
  entryLinks?: FixtureEntry[]
  [key: string]: unknown
}

/** What an enhancement costs an army, beside its points. */
export const enhancement = () => [{ name: 'Enhancements', typeId: ENHANCEMENTS, value: 1 }]

export const points = (value: number) => [{ name: 'pts', typeId: PTS, value }]

function entriesOf(books: readonly FixtureBook[]) {
  const found = new Map<string, FixtureEntry>()
  const visit = (entry: FixtureEntry) => {
    if (!entry.targetId) found.set(entry.id, entry)
    for (const child of [...(entry.selectionEntries ?? []), ...(entry.selectionEntryGroups ?? []), ...(entry.entryLinks ?? [])])
      visit(child)
  }
  for (const book of books)
    for (const entry of [
      ...(book.selectionEntries ?? []),
      ...(book.sharedSelectionEntries ?? []),
      ...(book.sharedSelectionEntryGroups ?? []),
    ])
      visit(entry)
  return found
}

/** A book's datasheets: its root entries that are not upgrades, each by its own ID. */
function datasheetsOf(book: FixtureBook, entries: ReadonlyMap<string, FixtureEntry>) {
  return [...(book.selectionEntries ?? []), ...(book.entryLinks ?? [])].filter(
    (entry) => !entry.hidden && (entries.get(entry.targetId ?? entry.id) ?? entry).type !== 'upgrade',
  )
}

const nameOfEntry = (entry: FixtureEntry, entries: ReadonlyMap<string, FixtureEntry>) =>
  entry.name ?? (entry.targetId ? entries.get(entry.targetId)?.name : undefined) ?? entry.id

type DetachmentOptions = LoadedCatalogue['detachments'] extends Map<string, infer T> ? T : never

/**
 * The options of its upgrade wrapper whose name starts with "Detachment", inline or in a linked group, without hidden
 * ones.
 */
function detachmentsOf(book: FixtureBook, entries: ReadonlyMap<string, FixtureEntry>): DetachmentOptions | undefined {
  const target = (entry: FixtureEntry) => (entry.targetId ? (entries.get(entry.targetId) ?? entry) : entry)
  for (const wrapper of [...(book.selectionEntries ?? []), ...(book.sharedSelectionEntries ?? []), ...(book.entryLinks ?? [])]) {
    const held = target(wrapper)
    if (held.type !== 'upgrade' || !nameOfEntry(wrapper, entries).toLowerCase().startsWith('detachment')) continue
    for (const group of [
      ...(held.selectionEntryGroups ?? []),
      ...(held.entryLinks ?? []).filter((link) => link.type === 'selectionEntryGroup'),
    ]) {
      const inside = target(group)
      const options = [...(inside.selectionEntries ?? []), ...(inside.entryLinks ?? [])].filter((option) => !option.hidden)
      if (!options.length) continue
      return {
        wrapperId: wrapper.id,
        groupId: group.id,
        options: options
          .map((option) => ({
            id: option.id,
            name: nameOfEntry(option, entries),
            disposition:
              [...(option.categoryLinks ?? []), ...(target(option).categoryLinks ?? [])]
                .map((link) => routeSlug(link.name ?? ''))
                .find((slug) => DISPOSITIONS.has(slug)) ?? null,
          }))
          .toSorted((left, right) => compareText(left.name, right.name)),
      }
    }
  }
  return undefined
}

/** The first is the one being picked from. */
export function shelfOf(...catalogues: FixtureBook[]): LoadedCatalogue {
  const books = catalogues.map((catalogue, at) => ({
    id: at ? `cat-${at}` : 'cat',
    name: at ? `Book ${at}` : 'Test catalogue',
    ...catalogue,
  }))
  const entries = entriesOf(books)
  const detachments = new Map<string, DetachmentOptions>()
  for (const book of books) {
    const found = book.library ? undefined : detachmentsOf(book, entries)
    if (found) detachments.set(book.id, found)
  }
  const factions = books
    .filter((book) => !book.library && datasheetsOf(book, entries).length)
    .map((book) => ({
      id: book.id,
      name: book.name,
      references: [
        {
          id: book.id,
          name: book.name,
          datasheets: datasheetsOf(book, entries).length,
          detachments: detachments.get(book.id)?.options.length ?? 0,
        },
      ],
    }))
    .toSorted((left, right) => compareText(left.name, right.name))
  return { revision: 'test-revision', factions, detachments, vs: catalogueVs(books, entries) }
}

export const bookOf = (catalogue: FixtureBook) => shelfOf(catalogue)

/** The upgrade a book files its Detachments under. */
export const detachmentWrapper = (options: FixtureEntry[]): FixtureEntry => ({
  id: 'wrapper',
  name: 'Detachment',
  type: 'upgrade',
  selectionEntryGroups: [{ id: 'choices', name: 'Detachment', selectionEntries: options }],
})

/** `vs` is the roster's own (`vsCurrentOf`), so only the datasheets it maps are offered. */
export const onRoster = <T extends object, R extends VsRosterData>(loaded: T, vsRoster: R) => ({
  ...loaded,
  vsRoster,
  vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion ?? 'test'),
})

/** A test release that reads the books, Detachments, units and Enhancements `ids` maps by their VS Data IDs. */
export const testVsRoster = (
  construction: Pick<VsDataConstruction, 'definitions'> & Partial<VsDataConstruction>,
  ids: Partial<VsDataIds> = {},
  datasheetName: (id: string) => string | undefined = () => undefined,
) =>
  vsRosterData(
    { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], ...construction },
    { books: {}, detachments: {}, units: {}, enhancements: {}, ...ids },
    null,
    datasheetName,
  )

const FIXTURE_FACTION = 'fixture'
const FACTION_PREFIX = 'Faction: '

/**
 * A unit for each datasheet, with its category links' keywords, marked Legends or Crucible as its name is, and none for
 * a mission asset Unaligned Forces holds, as a release has none; a test of VS Data's own records gives `vs` itself
 * (`onRoster`).
 */
function catalogueVs(books: readonly (FixtureBook & { name: string })[], entries: ReadonlyMap<string, FixtureEntry>): VsCurrent {
  const units = new Map<string, Definition<'unit'> | null>()
  const models = new Map<string, Definition<'model'>[]>()
  const roots = new Map(
    books.flatMap((book) =>
      [...(book.selectionEntries ?? []), ...(book.entryLinks ?? [])].map((entry) => [entry.id, { entry, book }] as const),
    ),
  )
  const recordOf = (entryId: string, id: string): Definition<'unit'> | null => {
    const root = roots.get(entryId)
    if (!root) return null
    const target = entries.get(root.entry.targetId ?? root.entry.id) ?? root.entry
    if (target.type === 'upgrade') return null
    const name = nameOfEntry(root.entry, entries)
    const kind = nonMatchedPlayKind(name)
    if (!kind && root.book.name === 'Unaligned Forces') return null
    const printed = [
      ...new Set(
        [...(root.entry.categoryLinks ?? []), ...(root.entry === target ? [] : (target.categoryLinks ?? []))].map(
          (link) => link.name ?? '',
        ),
      ),
    ].filter(Boolean)
    const bare = (keyword: string) => (keyword.startsWith(FACTION_PREFIX) ? keyword.slice(FACTION_PREFIX.length) : keyword)
    models.set(id, [{ id: `${id}.model-0`, name, data: { unit: id, keywords: [] } } as unknown as Definition<'model'>])
    const data = {
      faction: FIXTURE_FACTION,
      keywords: printed.map(bare),
      factionKeywords: printed.filter((keyword) => keyword.startsWith(FACTION_PREFIX)).map(bare),
      sizes: [1],
      ...(kind === 'legends' ? { legends: true } : kind === 'crucible' ? { crucible: true } : {}),
    }
    return { id, name, data } as Definition<'unit'>
  }
  const unitOf = (_catalogueId: string, entryId: string) => {
    const root = roots.get(entryId)
    if (!root) return undefined
    const id = `${FIXTURE_FACTION}.${root.entry.targetId ?? root.entry.id}`
    if (!units.has(id)) units.set(id, recordOf(entryId, id))
    return units.get(id) ? id : undefined
  }
  const definitions: VsDataDefinitions = {
    release: 'fixture',
    get: <K extends DefinitionKind>(kind: K, id: string) =>
      (kind === 'unit'
        ? (units.get(id) ?? undefined)
        : kind === 'model'
          ? [...models.values()].flat().find((model) => model.id === id)
          : undefined) as Definition<K> | undefined,
    all: <K extends DefinitionKind>(kind: K) =>
      (kind === 'unit' ? [...units.values()].filter((unit) => unit !== null) : []) as Definition<K>[],
    modelsOf: (unit) => models.get(unit) ?? [],
    optionsOf: () => [],
    unitProfilesOf: () => [],
    weaponProfilesOf: () => [],
    unavailable: new Set(),
    current: (unit) => unit,
    points: [],
    keywordChangesOf: () => undefined,
    changesKeywords: false,
  }
  return {
    release: 'fixture',
    rulesVersion: 'fixture',
    definitions,
    attachment: () => undefined,
    saved: {
      unit: unitOf,
      faction: () => undefined,
      detachment: () => undefined,
      detachmentOptions: () => [],
      detachmentOption: () => undefined,
      enhancement: () => undefined,
    },
  }
}

export const fixtureToken = (text: string) => textToken({ file: '0000f17e', transform: 'plain', hash: hash('sha256', text).slice(0, 16) })

export const categories = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${at}`, targetId: `cat-${at}`, name, primary: at === 0 }))

export const ability = (id: string, name: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: `${name} text` }],
})

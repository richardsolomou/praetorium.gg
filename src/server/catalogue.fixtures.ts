/**
 * The books a catalogue test describes, read the way the catalogue reads a rules version now: from VS Data alone.
 *
 * A test describes its books in the shape BSData wrote them, which keeps each test's body about the thing it is testing.
 * The shelf reads only what a treeless catalogue holds from them: its revision, its books and their Detachments, and a VS
 * Data unit for each datasheet. No tree is built, so nothing reads the books' costs, profiles or rules. Imported only by
 * tests, so nothing here ships.
 */

import { createHash } from 'node:crypto'
import { compareText } from '../core/text'
import { nonMatchedPlayKind } from '../core/name'
import { textToken } from '../core/sourceText'
import type { Definition, DefinitionKind, VsDataConstruction, VsDataDefinitions } from '../core/vsDataConstruction'
import { DISPOSITIONS, type LoadedCatalogue } from '../shared/catalogueIndex'
import { routeSlug } from '../core/slug'
import { unitsIn } from '../shared/cataloguePicker'
import { type VsCurrent, vsCurrentOf } from '../shared/vsCurrent'
import { type VsRosterData, vsRosterData } from '../shared/vsDataLegality'
import type { VsDataIds } from '../shared/vsDataPoints'

export const PTS = 'cost-pts'
const ENHANCEMENTS = 'cost-enhancements'

/** An entry of a book as BSData wrote it; the shelf reads its ID, name, type, target and category links. */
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

/** A book as BSData wrote it. */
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

/** Every entry a book defines, by ID, which a link's `targetId` names. */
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
 * A book's Detachments: the options of its upgrade wrapper whose name starts with "Detachment", inline or in a linked
 * group, leaving out hidden ones, as the archive's loader read them.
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

/** A shelf of books, as the picker sees them. The first is the one being picked from. */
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

/** A book of datasheets, as the picker sees one. */
export const bookOf = (catalogue: FixtureBook) => shelfOf(catalogue)

/**
 * A shelf that reads a VS Data roster, as the service loads one: `vs` is the roster's own (`vsCurrentOf`), so only the
 * datasheets it maps are offered, and its attachment, Detachment and faction records decide.
 */
export const onRoster = <T extends object, R extends VsRosterData>(loaded: T, vsRoster: R) => ({
  ...loaded,
  vsRoster,
  vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion ?? 'test'),
})

/** A VS Data record as a release's definitions file it. */
export const vsRecord = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })

/**
 * A test release of VS Data holding the `definitions` of `construction`, which reads the books, Detachments, units and
 * Enhancements `ids` maps by their VS Data IDs, and names each mapped datasheet by `datasheetName`.
 */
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
 * The VS Data a shelf's books read by, as every rules version has its release: a unit for each datasheet, named as its
 * entry is, holding the keywords its category links name and marked Legends or Crucible as its name is, and none for a
 * mission asset Unaligned Forces holds, as a release has none. It holds no attachment, profile, point or Detachment
 * record, and names no faction for a book. A test of VS Data's own records gives `vs` itself (`onRoster`).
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

/** The token a fixture publishes a rules text as, as a snapshot publishes the catalogue's and the cards' texts. */
export const fixtureToken = (text: string) =>
  textToken({ file: '0000f17e', transform: 'plain', hash: createHash('sha256').update(text).digest('hex').slice(0, 16) })

export const offered = (loaded: LoadedCatalogue) => unitsIn(loaded, 'cat', '').map((unit) => unit.name)

export const categories = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${at}`, targetId: `cat-${at}`, name, primary: at === 0 }))

export const ability = (id: string, name: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: `${name} text` }],
})

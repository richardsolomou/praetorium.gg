/**
 * The books every catalogue test is read out of.
 *
 * A game system with one cost type, a shelf builder, and the small constructors that
 * keep each test's body about the thing it is testing. Imported only by tests, so
 * nothing here ships.
 */

import { createHash } from 'node:crypto'
import {
  buildIndex,
  type Catalogue,
  type CatalogueFile,
  type CatalogueIndex,
  type Definition as TreeDefinition,
  importsOf,
  type Modifier,
  nameOf,
  targetOf,
} from '../core/catalogue'
import { hiddenByRules } from '../core/evaluate'
import { routeSlug } from '../core/slug'
import { compareText } from '../core/text'
import { nonMatchedPlayKind } from '../core/name'
import { textToken } from '../core/sourceText'
import { factsKey, holderFactsKey, type TextFacts } from '../core/textFacts'
import type { Definition, DefinitionKind, VsDataConstruction, VsDataDefinitions } from '../core/vsDataConstruction'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { datasheetIn } from '../shared/catalogue'
import { DISPOSITIONS, type LoadedCatalogue } from '../shared/catalogueIndex'
import { unitsIn } from '../shared/cataloguePicker'
import { type VsCurrent, vsCurrentOf } from '../shared/vsCurrent'
import { type VsRosterData, vsRosterData } from '../shared/vsDataLegality'
import type { VsDataIds } from '../shared/vsDataPoints'

export const PTS = 'cost-pts'

/** The configuration entry the game system names its battle sizes in, as the real data writes it. */
const battleSizes = {
  id: 'battle-size',
  name: 'Battle Size',
  type: 'upgrade' as const,
  selectionEntryGroups: [
    {
      id: 'battle-size-choices',
      name: 'Battle Size',
      selectionEntries: [
        { id: 'incursion', name: '1. Incursion (1000 Point limit)', type: 'upgrade' as const },
        { id: 'strike-force', name: '2. Strike Force (2000 Point limit)', type: 'upgrade' as const },
      ],
    },
  ],
}

const ENHANCEMENTS = 'cost-enhancements'

/** The army-wide enhancement limit, written on the force the way the game system writes it. */
const armyRoster = {
  id: 'army-roster',
  name: 'Army Roster',
  constraints: [
    { id: 'army-enhancements', type: 'max' as const, value: 2, field: ENHANCEMENTS, scope: 'force', includeChildSelections: true },
  ],
  modifiers: [
    {
      type: 'set' as const,
      field: 'army-enhancements',
      value: 4,
      conditions: [
        {
          type: 'equalTo' as const,
          value: 0,
          field: 'selections',
          scope: 'force',
          childId: 'incursion',
          shared: true,
          includeChildSelections: true,
        },
      ],
    },
  ],
}

export const system: CatalogueFile = {
  gameSystem: {
    id: 'gs',
    name: 'Test',
    costTypes: [
      { id: PTS, name: 'pts' },
      { id: ENHANCEMENTS, name: 'Enhancements' },
    ],
    forceEntries: [armyRoster],
    sharedSelectionEntries: [battleSizes],
  },
}

/** What an enhancement costs an army, beside its points. */
export const enhancement = () => [{ name: 'Enhancements', typeId: ENHANCEMENTS, value: 1 }]

export const points = (value: number) => [{ name: 'pts', typeId: PTS, value }]

/** A shelf of books, as the picker sees them. The first is the one being picked from. */
export function shelfOf(...catalogues: Partial<Catalogue>[]): LoadedCatalogue {
  return shelfWithFacts(new Map(), ...catalogues)
}

function shelfWithFacts(facts: ReadonlyMap<string, TextFacts>, ...catalogues: Partial<Catalogue>[]): LoadedCatalogue {
  const files = catalogues.map((catalogue, at): CatalogueFile => ({
    catalogue: { id: at ? `cat-${at}` : 'cat', name: at ? `Book ${at}` : 'Test catalogue', ...catalogue },
  }))
  const index = buildIndex([system, ...files], 'test-revision', facts.size ? facts : undefined)
  const detachments = detachmentsOf(files, index)
  const loaded: LoadedCatalogue = {
    index,
    characteristicNames: characteristicNamesOf([system, ...files]),
    factions: factionsIn(index, detachments),
    detachments,
  }
  return { ...loaded, vs: catalogueVs(loaded) }
}

/** Characteristic type IDs, as the books define them inline. */
function characteristicNamesOf(files: readonly CatalogueFile[]) {
  const names = new Map<string, string>()
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    if (typeof record.typeId === 'string' && typeof record.name === 'string' && typeof record.$text === 'string') {
      names.set(record.typeId, record.name)
    }
    Object.values(record).forEach(visit)
  }
  files.forEach(visit)
  return names
}

type DetachmentOptions = LoadedCatalogue['detachments'] extends Map<string, infer T> ? T : never
const datasheetCount = (index: CatalogueIndex, catalogueId: string) => index.datasheets.get(catalogueId)?.size ?? 0

/** Each book that holds a datasheet, as the picker lists it. */
function factionsIn(index: CatalogueIndex, detachments: ReadonlyMap<string, DetachmentOptions>): LoadedCatalogue['factions'] {
  return [...index.catalogues.values()]
    .filter((catalogue) => datasheetCount(index, catalogue.id) > 0)
    .map((catalogue) => ({
      id: catalogue.id,
      name: catalogue.name,
      references: [
        {
          id: catalogue.id,
          name: catalogue.name,
          datasheets: datasheetCount(index, catalogue.id),
          detachments: detachments.get(catalogue.id)?.options.length ?? 0,
        },
      ],
    }))
    .toSorted((left, right) => compareText(left.name, right.name))
}

/** Each book's Detachments, in the wrapper a list selects them through: its own, else those of the first book it imports. */
function detachmentsOf(files: readonly CatalogueFile[], index: CatalogueIndex): Map<string, DetachmentOptions> {
  const books = new Map<string, Catalogue>()
  for (const file of files) if (file.catalogue) books.set(file.catalogue.id, file.catalogue)
  const found = new Map<string, DetachmentOptions>()
  for (const book of books.values()) {
    if (book.library) continue
    for (const source of [book, ...importsOf(book, books, index.definitions)]) {
      const wrapper = wrapperIn(source, index)
      if (!wrapper) continue
      const options = wrapper.options
        .filter((option) => !option.hidden && !hiddenByRules(option, index, { primaryCatalogueId: book.id }))
        .map((option) => ({ id: option.id, name: nameOf(option, index.definitions), disposition: dispositionOf(option, index) }))
        .toSorted((left, right) => compareText(left.name, right.name))
      if (!options.length) continue
      found.set(book.id, { wrapperId: wrapper.wrapperId, groupId: wrapper.groupId, options })
      break
    }
  }
  return found
}

function wrapperIn(book: Catalogue, index: CatalogueIndex) {
  const roots: TreeDefinition[] = [...(book.selectionEntries ?? []), ...(book.sharedSelectionEntries ?? []), ...(book.entryLinks ?? [])]
  for (const wrapper of roots) {
    const target = targetOf(wrapper, index.definitions)
    if (target.type !== 'upgrade') continue
    if (!nameOf(wrapper, index.definitions).toLowerCase().startsWith('detachment')) continue
    for (const group of [
      ...(target.selectionEntryGroups ?? []),
      ...(target.entryLinks ?? []).filter((link) => link.type === 'selectionEntryGroup'),
    ]) {
      const inside = targetOf(group, index.definitions)
      const options = [...(inside.selectionEntries ?? []), ...(inside.entryLinks ?? [])]
      if (options.length) return { wrapperId: wrapper.id, groupId: group.id, options }
    }
  }
  return null
}

const dispositionOf = (option: TreeDefinition, index: CatalogueIndex) =>
  [...(option.categoryLinks ?? []), ...(targetOf(option, index.definitions).categoryLinks ?? [])]
    .map((link) => routeSlug(link.name ?? ''))
    .find((slug) => DISPOSITIONS.has(slug)) ?? null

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
 * The VS Data a shelf's books read by, as every rules version has its release: a unit for each datasheet, one per
 * datasheet its entries link to, holding the keywords the catalogue prints for it (`datasheetIn`) and marked Legends or
 * Crucible as its name is, and none for a mission asset Unaligned Forces holds, as a release has none. It holds no
 * attachment, profile, point or Detachment record, and names no faction for a book, so every other read stays the
 * catalogue's. A test of VS Data's own records gives `vs` itself.
 */
function catalogueVs(catalogue: LoadedCatalogue): VsCurrent {
  const { index } = catalogue
  const units = new Map<string, Definition<'unit'> | null>()
  const models = new Map<string, Definition<'model'>[]>()
  const recordOf = (catalogueId: string, entryId: string, id: string): Definition<'unit'> | null => {
    const entry = index.definitions.get(entryId)!
    const target = targetOf(entry, index.definitions)
    if (target.type === 'upgrade') return null
    const name = nameOf(entry, index.definitions)
    const kind = nonMatchedPlayKind(name)
    const owner = index.catalogueOf.get(target.id)
    if (!kind && owner && index.catalogues.get(owner)?.name === 'Unaligned Forces') return null
    const sheet = datasheetIn(catalogue, catalogueId, entryId)
    const groups = sheet?.modelKeywords ?? []
    const modelOnly = new Set(groups.flatMap((group) => group.keywords))
    const printed = (sheet?.keywords ?? []).filter((keyword) => !modelOnly.has(keyword))
    const bare = (keyword: string) => (keyword.startsWith(FACTION_PREFIX) ? keyword.slice(FACTION_PREFIX.length) : keyword)
    const model = (modelName: string, keywords: string[], at: number) =>
      ({ id: `${id}.model-${at}`, name: modelName, data: { unit: id, keywords } }) as unknown as Definition<'model'>
    // A model holding none of the others' keywords keeps each group's its own, as the catalogue lists them.
    const grouped = groups.flatMap((group) => group.models.map((modelName) => ({ modelName, keywords: group.keywords })))
    models.set(id, [model(name, [], 0), ...grouped.map((held, at) => model(held.modelName, held.keywords.map(bare), at + 1))])
    const data = {
      faction: FIXTURE_FACTION,
      keywords: printed.map(bare),
      factionKeywords: printed.filter((keyword) => keyword.startsWith(FACTION_PREFIX)).map(bare),
      sizes: [1],
      ...(kind === 'legends' ? { legends: true } : kind === 'crucible' ? { crucible: true } : {}),
    }
    return { id, name, data } as Definition<'unit'>
  }
  const unitOf = (catalogueId: string, entryId: string) => {
    const entry = index.definitions.get(entryId)
    if (!entry) return undefined
    const id = `${FIXTURE_FACTION}.${targetOf(entry, index.definitions).id}`
    if (!units.has(id)) units.set(id, recordOf(catalogueId, entryId, id))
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

/** A book of datasheets, as the picker sees one. */
export const bookOf = (catalogue: Partial<Catalogue>) => shelfOf(catalogue)

/** The token a fixture publishes a rules text as, as a snapshot publishes the catalogue's and the cards' texts. */
export const fixtureToken = (text: string) =>
  textToken({ file: '0000f17e', transform: 'plain', hash: createHash('sha256').update(text).digest('hex').slice(0, 16) })

/**
 * A book whose rules texts named in `blocks` are published as tokens (`fixtureToken`), as a snapshot publishes them,
 * with the facts VS Data's effect blocks give each (`textFactsOfVsData`); every other text keeps its words. The rules
 * and profiles named in `held` have the facts of their own record by their id (`holderFactsKey`), as the loader joins it.
 */
export function bookWithFacts(
  catalogue: Partial<Catalogue>,
  blocks: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  held: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {},
) {
  const facts = new Map([
    ...Object.entries(blocks).map(([text, given]) => [factsKey(fixtureToken(text)), textFactsOfVsData(given)] as const),
    ...Object.entries(held).map(([id, given]) => [holderFactsKey(id), textFactsOfVsData(given)] as const),
  ])
  const published = (value: unknown): unknown =>
    typeof value === 'string'
      ? value in blocks
        ? fixtureToken(value)
        : value
      : Array.isArray(value)
        ? value.map(published)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, published(entry)]))
          : value
  return shelfWithFacts(facts, published(catalogue) as Partial<Catalogue>)
}

export const offered = (loaded: LoadedCatalogue) => unitsIn(loaded, 'cat', '').map((unit) => unit.name)

export const categories = (...names: string[]) =>
  names.map((name, at) => ({ id: `link-${at}`, targetId: `cat-${at}`, name, primary: at === 0 }))

export const ability = (id: string, name: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: `${name} text` }],
})

export type ProfileOperationCase = Pick<Modifier, 'type' | 'value' | 'position' | 'join' | 'arg'> & {
  base: string
  expected: string
  repeated?: boolean
  skipIfPresent?: string
}

export const profileOperationCases: ProfileOperationCase[] = [
  { type: 'set', base: '5', value: '4+', expected: '4+' },
  { type: 'append', base: 'Assault', value: 'Lethal Hits', expected: 'Assault, Lethal Hits', join: ', ' },
  { type: 'prepend', base: 'Lethal Hits', value: 'Assault', expected: 'Assault, Lethal Hits', join: ', ' },
  { type: 'increment', base: 'D6+1', value: 2, expected: 'D6+3', position: -1 },
  { type: 'decrement', base: '6-2', value: 1, expected: '5-3' },
  { type: 'multiply', base: '2', value: 3, expected: '12', repeated: true },
  { type: 'divide', base: '12', value: 3, expected: '2', repeated: true },
  { type: 'modulo', base: '13', value: 5, expected: '3' },
  { type: 'power', base: '2', value: 3, expected: '64', repeated: true },
  { type: 'exponent', base: '2', value: 3, expected: '18', repeated: true },
  { type: 'triangular', base: '2', value: 3, expected: '11', repeated: true },
  { type: 'floor', base: '1', value: 2, expected: '2' },
  { type: 'ceil', base: '12"', value: 9, expected: '9"' },
  { type: 'cumulative-add', base: '2', value: 3, expected: '6.5', repeated: true },
  { type: 'cumulative-power', base: '2', value: 3, expected: '4', repeated: true },
  { type: 'cumulative-multiply', base: '2', value: 3, expected: '24', repeated: true },
  { type: 'replace', base: 'Rapid Fire 1, Assault', value: 'Rapid Fire 2', expected: 'Rapid Fire 2, Assault', arg: 'Rapid Fire 1' },
  { type: 'replace', base: 'Rapid Fire 1, Assault', expected: ', Assault', arg: 'Rapid Fire 1' },
  { type: 'append', base: 'Assault', value: 'Assault', expected: 'Assault', skipIfPresent: 'Assault' },
]

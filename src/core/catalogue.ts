import { countBy } from './collections'
import { datasheetProfileKind } from './datasheetStructure'
import { printedNumber } from './text'
import type { TextFactsByKey } from './textFacts'
import type { VsAttachment } from './attach'
import { type CatalogueEdition, editionCatalogueId } from './catalogueEdition'

/** Model the BattleScribe fields used for pricing, legality, and attachments; display-only fields stay outside core. */

type CostType = { id: string; name: string; defaultCostLimit?: number; hidden?: boolean }

export type Cost = { name: string; typeId: string; value: number }

type ConditionType = 'atLeast' | 'atMost' | 'equalTo' | 'greaterThan' | 'lessThan' | 'instanceOf' | 'notInstanceOf' | 'before' | 'after'

/**
 * `field` is what to measure: `selections`, `forces`, or a cost type id.
 * `scope` is where: a keyword, or an entry id meaning "self or the nearest
 * ancestor with that id". `childId` is what counts: an entry id, or one of the
 * entry-type keywords.
 */
export type Condition = {
  type: ConditionType
  value: number
  field: string
  scope: string
  childId?: string
  shared?: boolean
  includeChildSelections?: boolean
  includeChildForces?: boolean
  queryFromSelf?: boolean
}

type LogicalConditionGroupType = 'and' | 'or' | 'atLeast' | 'atMost' | 'equalTo'
type ConditionGroupType = LogicalConditionGroupType | 'count'

export type ConditionGroup = {
  type: ConditionGroupType
  value?: number
  min?: number
  max?: number
  conditions?: Condition[]
  conditionGroups?: ConditionGroup[]
  localConditionGroups?: LocalConditionGroup[]
}

/**
 * Counts how many selections in a scope satisfy its inner conditions, then
 * compares that count. This is how the data expresses "your second and later
 * copies of this unit cost more" — the inner conditions identify a copy, and the
 * count decides which copy this one is.
 */
export type LocalConditionGroup = {
  type: LogicalConditionGroupType
  value?: number
  field: string
  scope: string
  childId?: string
  includeChildSelections?: boolean
  includeChildForces?: boolean
  repeats?: number
  conditions?: Condition[]
  conditionGroups?: ConditionGroup[]
}

/** Compares a count with a condition's value; undefined for a type that is not a comparison. */
export function compares(type: string, measured: number, value: number): boolean | undefined {
  if (type === 'atLeast') return measured >= value
  if (type === 'atMost') return measured <= value
  if (type === 'equalTo') return measured === value
  if (type === 'greaterThan') return measured > value
  if (type === 'lessThan') return measured < value
  return undefined
}

/** A counting group's verdict on how many members held; without a value it asks for at least one, or for none. */
export const groupCounts = (type: string, met: number, value: number | undefined) =>
  type === 'atLeast' || type === 'atMost' || type === 'equalTo' ? compares(type, met, value ?? (type === 'atLeast' ? 1 : 0)) : undefined

/** Applies a modifier once per `repeats` of whatever it counts — how per-model costs are expressed. */
export type Repeat = {
  value: number
  repeats?: number
  field: string
  scope: string
  childId?: string
  shared?: boolean
  includeChildSelections?: boolean
  roundUp?: boolean
}

type ModifierType =
  | 'set'
  | 'increment'
  | 'decrement'
  | 'multiply'
  | 'divide'
  | 'modulo'
  | 'power'
  | 'exponent'
  | 'triangular'
  | 'cumulative-add'
  | 'cumulative-power'
  | 'cumulative-multiply'
  | 'append'
  | 'prepend'
  | 'floor'
  | 'ceil'
  | 'add'
  | 'remove'
  | 'replace'
  | 'set-primary'
  | 'unset-primary'

/** `field` is a cost type id, a constraint id, or a display field such as `name` or `hidden`. */
export type Modifier = {
  type: ModifierType
  field: string
  value?: unknown
  scope?: string
  /** Profile path targeted by display modifiers, such as every melee weapon under this unit. */
  affects?: string
  arg?: string
  position?: number | string
  join?: string
  skipIfPresent?: string
  conditions?: Condition[]
  conditionGroups?: ConditionGroup[]
  repeats?: Repeat[]
}

export type ModifierGroup = {
  conditions?: Condition[]
  conditionGroups?: ConditionGroup[]
  repeats?: Repeat[]
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
}

export type Constraint = {
  id: string
  type: 'min' | 'max'
  value: number
  field: string
  scope: string
  childId?: string
  childName?: string
  shared?: boolean
  includeChildSelections?: boolean
  percentValue?: boolean
  /** The sentence the catalogue wants said when this is broken, with `{this}` for the entry. */
  message?: string
}

type EntryType = 'model' | 'unit' | 'upgrade' | 'model-or-unit'

/**
 * Membership of a keyword group — CHARACTER, INFANTRY, "Faction: Death Guard".
 *
 * Conditions ask about these constantly: an enhancement is available only inside a
 * model of its own faction, and that is written as a category test rather than a
 * name test.
 */
type CategoryLink = { id: string; targetId: string; name?: string; primary?: boolean }

/**
 * A keyword, and what it limits.
 *
 * Eleventh edition's cap on how many of a datasheet a roster may hold is written
 * here rather than on the datasheet: every unit has a category named after itself,
 * and that category carries the number.
 */
export type CategoryEntry = {
  id: string
  name?: string
  /** Bookkeeping the data keeps for itself — a marker naming weapons with a variable characteristic. */
  hidden?: boolean
  constraints?: Constraint[]
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
}

export type Association = {
  name?: string
  childId?: string
  action?: string
  min?: number
  conditions?: Condition[]
  conditionGroups?: ConditionGroup[]
}

/** `$text` is where the JSON puts a characteristic's words. */
type Characteristic = { name?: string; typeId?: string; $text?: string }

export type Profile = {
  id: string
  name?: string
  typeName?: string
  hidden?: boolean
  characteristics?: Characteristic[]
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
}

/** A named bundle of profiles hanging off an entry — "Leader" is one. */
export type InfoGroup = { id: string; name?: string; hidden?: boolean; profiles?: Profile[]; infoLinks?: InfoLink[] }

/**
 * Display text defined once and referenced by a detachment or datasheet. `alias` holds the keywords a weapon ability's
 * definition is printed as on a profile, as `SUSTAINED HITS`, which only those definitions carry.
 */
type Rule = { id: string; name?: string; description?: string; hidden?: boolean; alias?: string[] }

/** A reference to a profile or info group defined once at the catalogue's top level. */
export type InfoLink = {
  id: string
  targetId: string
  name?: string
  hidden?: boolean
  type?: 'profile' | 'infoGroup' | 'rule'
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
}

type Common = {
  id: string
  name?: string
  comment?: string
  hidden?: boolean
  costs?: Cost[]
  constraints?: Constraint[]
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
  selectionEntries?: SelectionEntry[]
  selectionEntryGroups?: SelectionEntryGroup[]
  entryLinks?: EntryLink[]
  categoryLinks?: CategoryLink[]
  profiles?: Profile[]
  infoGroups?: InfoGroup[]
  infoLinks?: InfoLink[]
  associations?: Association[]
  rules?: Rule[]
  /**
   * The abilities a rules version marks absent from this datasheet, by profile id or `abilityKey`, which its walk leaves
   * out even where they are an entry's another datasheet shares.
   */
  absentAbilities?: { profiles: string[]; keys: string[] }
}

export type SelectionEntry = Common & { type?: EntryType; collective?: boolean }

/** A container around entries. Having no type of its own is what distinguishes it. */
type SelectionEntryGroup = Common & { type?: undefined; defaultSelectionEntryId?: string }

/** A reference to an entry or group defined elsewhere, carrying its own local additions. */
export type EntryLink = Common & { targetId: string; type?: 'selectionEntry' | 'selectionEntryGroup'; import?: boolean }

/**
 * One book borrowing another's roster.
 *
 * `importRootEntries` is what separates the two reasons a book links another:
 * Blood Angels link Space Marines to be able to take their datasheets, and Chaos
 * Daemons link Chaos Space Marines only to reach rules that mention them. Reading
 * every link as the first would offer a Daemons player the whole Traitor Legions
 * range.
 */
type CatalogueLink = { targetId: string; name?: string; importRootEntries?: boolean }

export type Catalogue = {
  id: string
  name: string
  revision?: number
  library?: boolean
  gameSystemId?: string
  costTypes?: CostType[]
  forceEntries?: (Omit<ForceEntry, 'name'> & { name?: string })[]
  selectionEntries?: SelectionEntry[]
  sharedSelectionEntries?: SelectionEntry[]
  selectionEntryGroups?: SelectionEntryGroup[]
  sharedSelectionEntryGroups?: SelectionEntryGroup[]
  entryLinks?: EntryLink[]
  catalogueLinks?: CatalogueLink[]
  sharedProfiles?: Profile[]
  sharedInfoGroups?: InfoGroup[]
  sharedRules?: Rule[]
  rules?: Rule[]
  categoryEntries?: CategoryEntry[]
}

/** A kind of force, carrying the limits the game system puts on a whole army. */
type ForceEntry = {
  id: string
  name: string
  constraints?: Constraint[]
  modifiers?: Modifier[]
  modifierGroups?: ModifierGroup[]
}

/** A parsed file: the game system and every catalogue arrive in the same envelope. */
export type CatalogueFile = { gameSystem?: Catalogue; catalogue?: Catalogue }

const POINTS_COST_NAME = 'pts'

export type Definition = SelectionEntry | SelectionEntryGroup | EntryLink

export type CatalogueIndex = {
  /** Every entry, group and link that carries an id, keyed by it. */
  definitions: Map<string, Definition>
  costTypes: Map<string, CostType>
  /** The cost type players mean when they say "points". */
  pointsTypeId: string
  catalogues: Map<string, { id: string; name: string; revision?: number; library?: boolean; gameSystem: boolean }>
  /** Which catalogue each definition came from, for the chapter-specific pricing that asks. */
  catalogueOf: Map<string, string>
  /** Follow root links and imported catalogue links to find faction datasheets; top-level entries alone can include models inside a squad. */
  datasheets: Map<string, ReadonlySet<string>>
  /** Datasheets contributed by secondary imports, with their source for picker presentation. */
  alliedDatasheets: Map<string, ReadonlyMap<string, { name: string; order: number }>>
  /**
   * The kinds of force a roster can be — Army Roster, Boarding Actions, Crusade.
   * Conditions count and scope to these, so a roster needs one to answer them, and
   * the army-wide limits a battle size sets are written on them.
   */
  forces: ForceEntry[]
  /**
   * Profiles and info groups defined once at a catalogue's top level, by id.
   *
   * Only `attachmentOf` reads these, and only because which units a character may
   * join is a sentence rather than a structure.
   */
  shared: Map<string, Profile | InfoGroup>
  /** Rules are display text, kept separately from profiles so links remain typed. */
  rules: Map<string, Rule>
  /** The catalogue defining each rule, so game-system rules stay distinct from faction rules. */
  ruleCatalogueOf: Map<string, string>
  /** Categories by id, because that is where a datasheet's roster cap is written. */
  categories: Map<string, CategoryEntry>
  /** The game system's battle size entries, keyed by the points limit each one prints. */
  battleSizes: Map<number, string>
  /** The data revision every roster and battle must pin, so two clients agree on legality. */
  revision: string
  /** What the rules read from the texts the catalogue holds as tokens, which say nothing alone. */
  textFacts?: TextFactsByKey
  /** Who each datasheet may join by VS Data's attachment records, by the entry IDs saved lists hold. */
  attachments?: Readonly<Record<string, VsAttachment>>
  /** The names of the datasheets VS Data defines a unit for, whose bodyguard limits it decides (one Leader, one Support). */
  attachmentHosts?: readonly string[]
}

/**
 * The source files with every book ID they hold (a book, a link's target, a condition's scope) qualified by a rules version,
 * so a version's books index beside the base's under their own IDs.
 */
export function editionCatalogueFiles(files: readonly CatalogueFile[], edition: CatalogueEdition): CatalogueFile[] {
  const ids = new Map(
    files.flatMap((file) => (file.catalogue ? [[file.catalogue.id, editionCatalogueId(edition.id, file.catalogue.id)] as const] : [])),
  )
  // Unchanged values are returned as they are, so every edition shares the source objects that name no book.
  const replace = (value: unknown, key = ''): unknown => {
    if (typeof value === 'string')
      return ['id', 'targetId', 'childId', 'scope', 'gameSystemId', 'catalogueId'].includes(key) ? (ids.get(value) ?? value) : value
    if (Array.isArray(value)) {
      const replaced = value.map((child) => replace(child, key))
      return replaced.some((child, at) => child !== value[at]) ? replaced : value
    }
    if (value && typeof value === 'object') {
      const entries = Object.entries(value)
      const replaced = entries.map(([field, child]) => [field, replace(child, field)] as const)
      return replaced.some(([, child], at) => child !== entries[at]![1]) ? Object.fromEntries(replaced) : value
    }
    return value
  }
  return files.map((file) => replace(file) as CatalogueFile)
}

/**
 * Collects every definition in every file into one flat map.
 *
 * Links are indexed alongside their targets rather than resolved here: a link
 * carries its own constraints and costs, so flattening it into its target at
 * index time would lose them.
 */
export function buildIndex(files: readonly CatalogueFile[], revision: string, textFacts?: TextFactsByKey): CatalogueIndex {
  const definitions = new Map<string, Definition>()
  const costTypes = new Map<string, CostType>()
  const catalogues = new Map<string, { id: string; name: string; revision?: number; library?: boolean; gameSystem: boolean }>()
  const catalogueOf = new Map<string, string>()
  const forces: ForceEntry[] = []
  const books = new Map<string, Catalogue>()
  const shared = new Map<string, Profile | InfoGroup>()
  const rules = new Map<string, Rule>()
  const ruleCatalogueOf = new Map<string, string>()
  const categories = new Map<string, CategoryEntry>()
  const battleSizes = new Map<number, string>()

  let owner = ''
  const collect = (node: Definition) => {
    if (node.id) {
      definitions.set(node.id, node)
      catalogueOf.set(node.id, owner)
    }
    for (const child of node.selectionEntries ?? []) collect(child)
    for (const child of node.selectionEntryGroups ?? []) collect(child)
    for (const child of node.entryLinks ?? []) collect(child)
  }

  for (const file of files) {
    const root = file.gameSystem ?? file.catalogue
    if (!root) continue
    catalogues.set(root.id, {
      id: root.id,
      name: root.name,
      revision: root.revision,
      library: root.library,
      gameSystem: Boolean(file.gameSystem),
    })
    for (const force of root.forceEntries ?? []) forces.push({ ...force, name: force.name ?? force.id })
    for (const profile of root.sharedProfiles ?? []) shared.set(profile.id, profile)
    for (const group of root.sharedInfoGroups ?? []) shared.set(group.id, group)
    for (const rule of [...(root.rules ?? []), ...(root.sharedRules ?? [])]) {
      rules.set(rule.id, rule)
      ruleCatalogueOf.set(rule.id, root.id)
    }
    for (const category of root.categoryEntries ?? []) categories.set(category.id, category)
    if (file.gameSystem) collectBattleSizes(root, battleSizes)
    if (file.catalogue) books.set(root.id, root)
    owner = root.id
    for (const costType of root.costTypes ?? []) costTypes.set(costType.id, costType)
    for (const child of [...(root.selectionEntries ?? []), ...(root.sharedSelectionEntries ?? [])]) collect(child)
    for (const child of root.selectionEntryGroups ?? []) collect(child)
    for (const child of root.sharedSelectionEntryGroups ?? []) collect(child)
    for (const child of root.entryLinks ?? []) collect(child)
  }

  const points = [...costTypes.values()].find((costType) => costType.name === POINTS_COST_NAME)
  if (!points) throw new Error(`no "${POINTS_COST_NAME}" cost type in this data`)

  const datasheets = datasheetsIn(books, definitions, catalogueOf, catalogues)
  return {
    definitions,
    costTypes,
    pointsTypeId: points.id,
    catalogues,
    catalogueOf,
    datasheets: datasheets.datasheets,
    alliedDatasheets: datasheets.allies,
    forces,
    shared,
    rules,
    ruleCatalogueOf,
    categories,
    battleSizes,
    revision,
    ...(textFacts ? { textFacts } : {}),
  }
}

/** How the game system writes a battle size's points limit into that entry's own name. */
const POINTS_LIMIT = /\b(\d[\d,]*)\s*point limit\b/i

/**
 * The entry that says which battle size a roster is built at, by the limit it prints.
 *
 * A datasheet's cap on copies carries the largest game's number and is lowered by a
 * modifier conditioned on this entry being selected, so a force that never selects
 * one reads every smaller game as the largest. Nothing else in the data names these
 * entries: the points limit inside the name is the only durable handle on them.
 */
function collectBattleSizes(root: Catalogue, sizes: Map<number, string>) {
  const visit = (node: Definition) => {
    const printed = node.name?.match(POINTS_LIMIT)
    const limit = printed ? printedNumber(printed[1]!) : null
    if (limit !== null && !sizes.has(limit)) sizes.set(limit, node.id)
    for (const child of node.selectionEntries ?? []) visit(child)
    for (const child of node.selectionEntryGroups ?? []) visit(child)
  }
  for (const child of [...(root.selectionEntries ?? []), ...(root.sharedSelectionEntries ?? [])]) visit(child)
  for (const child of [...(root.selectionEntryGroups ?? []), ...(root.sharedSelectionEntryGroups ?? [])]) visit(child)
}

/** A link stands for its target: what an entry _is_ comes from there, not from the link. */
export function targetOf(definition: Definition, definitions: ReadonlyMap<string, Definition>): Definition {
  return 'targetId' in definition ? (definitions.get(definition.targetId) ?? definition) : definition
}

export const resolve = (definition: Definition, index: CatalogueIndex) => targetOf(definition, index.definitions)

/** An ability's profile, including a psychic power, which BSData prints under its own type with its text under "Descriptions". */
export const isAbilityProfile = <T extends Pick<Profile, 'typeName'>>(profile: T): profile is T & { typeName: string } =>
  datasheetProfileKind(profile.typeName ?? '') === 'rule'

export const profileDescription = (profile: Profile) =>
  profile.characteristics?.find(({ name }) => name === 'Description' || name === 'Descriptions')?.$text ?? null

/** An entry, and its target when it is a link: the two places its own data can be written. */
export function definitionAndTarget(definition: Definition, index: CatalogueIndex): Definition[] {
  const target = targetOf(definition, index.definitions)
  return target === definition ? [definition] : [definition, target]
}

/** A link that modifies a shared model profile, such as a squad's hound losing the squad's invulnerable save, makes a profile of its own. */
export function linkedProfile(link: InfoLink, shared: Profile): Profile {
  const modified = Boolean(link.modifiers?.length || link.modifierGroups?.length)
  const id = modified && datasheetProfileKind(shared.typeName ?? '') === 'unit' ? link.id : shared.id
  return { ...shared, id, name: link.name ?? shared.name }
}

/** What to call an entry. A link usually repeats its target's name, and may replace it. */
export function nameOf(definition: Definition, definitions: ReadonlyMap<string, Definition>): string {
  return definition.name ?? targetOf(definition, definitions).name ?? definition.id
}

/**
 * The datasheets a book states at its root: the ones a player picks from it.
 *
 * `id` is what a roster would hold and `targetId` what that resolves to, which
 * are the same thing only when a book writes a datasheet out rather than linking
 * one — and most of the game is linked.
 */
function rootEntriesOf(book: Catalogue, definitions: ReadonlyMap<string, Definition>) {
  const found: { id: string; targetId: string }[] = []
  for (const entry of book.selectionEntries ?? []) {
    if (entry.type === 'unit' || entry.type === 'model') found.push({ id: entry.id, targetId: entry.id })
  }
  for (const link of book.entryLinks ?? []) {
    const { type } = targetOf(link, definitions)
    if (type === 'unit' || type === 'model') found.push({ id: link.id, targetId: link.targetId })
  }
  return found
}

/**
 * The books this one takes its roster from, the one it takes most of first.
 *
 * Order is what settles the questions a book leaves open — an Imperial Fists list
 * is a Space Marines list that also reaches the Inquisition, and nothing but the
 * size of what it borrows says so.
 */
export function importsOf(book: Catalogue, books: ReadonlyMap<string, Catalogue>, definitions: ReadonlyMap<string, Definition>) {
  const imported = [book]
  const seen = new Set([book.id])
  for (const parent of imported) {
    for (const link of parent.catalogueLinks ?? []) {
      const source = link.importRootEntries ? books.get(link.targetId) : undefined
      if (!source || seen.has(source.id)) continue
      seen.add(source.id)
      imported.push(source)
    }
  }
  return imported.slice(1).toSorted((left, right) => rootEntriesOf(right, definitions).length - rootEntriesOf(left, definitions).length)
}

/**
 * Which datasheets each faction may pick from.
 *
 * Runs once every file is indexed, because a book's roster is written as links
 * into other books and a link cannot be followed before its target is known.
 */
function datasheetsIn(
  books: ReadonlyMap<string, Catalogue>,
  definitions: ReadonlyMap<string, Definition>,
  catalogueOf: ReadonlyMap<string, string>,
  catalogues: ReadonlyMap<string, { name: string }>,
) {
  const datasheets = new Map<string, ReadonlySet<string>>()
  const allies = new Map<string, ReadonlyMap<string, { name: string; order: number }>>()
  for (const book of books.values()) {
    if (book.library) continue
    // Keyed by what a pick would resolve to, so a datasheet reached both directly
    // and through an imported book is offered once — the book's own entry first,
    // since that is the one carrying anything it says locally.
    const found = new Map<string, string>()
    const imports = importsOf(book, books, definitions)
    const importedSources = new Map(imports.map((source, order) => [source.id, { name: source.name, order }]))
    const fallbackAllies = new Set(imports.slice(1).map((source) => source.id))
    const factionsIn = (source: Catalogue) => rootEntriesOf(source, definitions).flatMap((entry) => factionCategories(entry, definitions))
    const own = factionsIn(book)
    // Libraries count because Chaos Daemons links only cultists and keeps its Daemons in one; a supplement with no factions follows its imports.
    const factionCounts = countBy(
      own.length ? [...own, ...imports.filter((source) => source.library).flatMap(factionsIn)] : [],
      (faction) => faction,
    )
    const most = Math.max(0, ...factionCounts.values())
    const namedFactions = [...factionCounts.keys()].filter((faction) => book.name.toLowerCase().includes(faction))
    const primaryFactions = new Set(
      namedFactions.length ? namedFactions : [...factionCounts].flatMap(([faction, count]) => (count === most ? [faction] : [])),
    )
    const allied = new Map<string, { name: string; order: number }>()
    for (const source of [book, ...imports]) {
      for (const entry of rootEntriesOf(source, definitions)) {
        if (!found.has(entry.targetId)) {
          found.set(entry.targetId, entry.id)
          const imported = importedSources.get(source.id)
          const factions = factionCategories(entry, definitions)
          const targetOwner = catalogues.get(catalogueOf.get(entry.targetId) ?? '')
          const ally =
            primaryFactions.size && factions.length
              ? factions.some((faction) => primaryFactions.has(faction))
                ? undefined
                : (imported ?? (targetOwner ? { name: targetOwner.name, order: imports.length } : undefined))
              : imported && fallbackAllies.has(source.id)
                ? imported
                : undefined
          if (ally) allied.set(entry.id, ally)
        }
      }
    }
    if (found.size) datasheets.set(book.id, new Set(found.values()))
    if (allied.size) allies.set(book.id, allied)
  }
  return { datasheets, allies }
}

function factionCategories(entry: { id: string; targetId: string }, definitions: ReadonlyMap<string, Definition>) {
  const source = definitions.get(entry.id) ?? entry
  const target = targetOf(source, definitions)
  return [...('categoryLinks' in source ? (source.categoryLinks ?? []) : []), ...(target.categoryLinks ?? [])].flatMap((category) => {
    const faction = category.name?.match(/^Faction:\s*(.+)$/i)?.[1]
    return faction ? [faction.trim().toLowerCase()] : []
  })
}

import { type VsDataConstruction, type VsDataDefinitions, vsDataDefinitions, type VsKeywordChanges } from '../core/vsDataConstruction'
import {
  checkVsRoster,
  enhancementAdmits,
  keywordsOf,
  type VsProblem,
  type VsProblemCode,
  type VsRoster,
  type VsRosterUnit,
} from '../core/vsDataRoster'
import { grantedOutright, type TextFacts, type VsRecordFacts } from '../core/textFacts'
import { vsDataRecordOfBsdata, type BsdataRecords } from './vsData'
import { hasWarlordToggle, type UnitChoice, type UnitToggle } from '../core/unitChoices'
import { remember } from '../core/collections'
import { completeSteps, type Steps } from './steps'
import { migratedDatasheetIds } from '../core/retiredCatalogueIds'
import type { VsAttachment } from '../core/attach'
import { vsAttachmentsIndex } from './vsDataAttachments'
import { same } from './vsDataModelNames'
import { bookKey, bookOfKey, datasheetOf, idsIn, inBook, retiredUnitKeys, VS_ONLY_ENTRY, type VsDataIds } from './vsDataPoints'

/**
 * Saved lists' IDs read as VS Data's: each book's faction, each Detachment, each Enhancement option
 * under its Detachment, and each datasheet, under its book where it is another unit there
 * (`inBook`), null where VS Data defines none.
 */
export type VsRosterData = {
  /** The builder's VS Data datasheets are chosen by it (`vsNativeUnits.json`). */
  rulesVersion?: string
  construction: VsDataConstruction
  books: Record<string, string>
  detachments: Record<string, string>
  units: Record<string, string | null>
  enhancements: Record<string, string>
  /**
   * The `<detachment>/<option>` keys no unit is offered, kept by the base version alone, as
   * `enhancements` files each for an earlier version that still holds it.
   */
  retiredEnhancements?: string[]
  /** Kept per rules version, so its lists are judged by its own attachment records. */
  attachments: Record<string, VsAttachment>
  /** By record key (`vsRecordFactsOf`). */
  facts?: VsRecordFacts
  abilities?: VsAbilityLinks
}

/**
 * `records` are each BSData profile's ability record, `successors` the retired abilities whose new
 * name a datasheet shows, and `unitRules` the shared rules each unit is given
 * (`vsReleasedAbilities`).
 */
export type VsAbilityLinks = {
  records: BsdataRecords
  names: Readonly<Record<string, string>>
  successors?: readonly string[]
  unitRules?: Readonly<Record<string, readonly string[]>>
  /** By VS Data id, in printed order. */
  offers?: Readonly<Record<string, readonly string[]>>
  /**
   * Abilities VS Data publishes once for several units, by each VS unit it names, as Strategic
   * Commander.
   */
  shared?: Readonly<Record<string, readonly string[]>>
}

export const vsRosterDefinitions = (data: VsRosterData): VsDataDefinitions =>
  remember(definitionsOf, data, () => vsDataDefinitions(data.construction, vsKeywordChanges(data.facts)))

function vsKeywordChanges(facts: VsRecordFacts | undefined): Map<string, VsKeywordChanges> {
  const changes = new Map<string, VsKeywordChanges>()
  for (const [key, held] of Object.entries(facts ?? {})) {
    if (!key.startsWith('ability:')) continue
    const removed = held.keywordRemovals ?? []
    // One given only under one of the rule's options is not always held, and one given to units its
    // recipients name is held by each of them (`detachmentKeywordsOf`).
    const granted = (held.abilityGrants?.grants ?? []).flatMap((grant) => {
      if (!('written' in grant) || grant.option) return []
      const recipients = grant.recipients?.length ? grant.recipients : undefined
      const outright = grantedOutright(recipients ? { ...grant, recipients: undefined } : grant)
      return [
        {
          keyword: grant.written,
          recipient: grant.recipient,
          ...(grant.keyword && outright ? { held: true as const } : {}),
          ...(recipients ? { recipients } : {}),
        },
      ]
    })
    if (removed.length || granted.length) changes.set(key.slice('ability:'.length), { removed, granted })
  }
  return changes
}

export type VsRuleKind = 'ability' | 'core-ability' | 'weapon-ability'
export type VsRuleKey = `${VsRuleKind}:${string}`

export const vsRecordFactsOf = (loaded: { vsRoster?: VsRosterData }, key: VsRuleKey): TextFacts | undefined => loaded.vsRoster?.facts?.[key]

/**
 * Read by its ID on the datasheet `sheet`, never by its words, which another datasheet can print
 * for a record that reads differently, as Damaged brackets do.
 */
export function vsHeldRuleFactsOf(loaded: { vsRoster?: VsRosterData }, holder: string, sheet: string): TextFacts | undefined {
  const records = loaded.vsRoster?.abilities?.records
  const key = records && vsDataRecordOfBsdata(records, holder, sheet)
  return key ? loaded.vsRoster?.facts?.[key] : undefined
}

/** Undefined where the row is no record VS Data has read. */
export const abilityRecordFacts = (
  loaded: { vsRoster?: VsRosterData },
  ability: { id: string; vsDataId?: string },
  sheet: string,
): TextFacts | undefined =>
  ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : vsHeldRuleFactsOf(loaded, ability.id, sheet)

export function vsRosterData(
  construction: VsDataConstruction,
  ids: VsDataIds,
  edition: string | null,
  nameOf: (id: string) => string | undefined,
): VsRosterData {
  return completeSteps(vsRosterDataSteps(construction, ids, edition, nameOf))
}

export function* vsRosterDataSteps(
  construction: VsDataConstruction,
  ids: VsDataIds,
  edition: string | null,
  nameOf: (id: string) => string | undefined,
): Steps<VsRosterData> {
  const definitions = vsDataDefinitions(construction)
  yield
  const units: VsRosterData['units'] = {}
  for (const [entryId, saved] of idsIn(ids.units, edition)) {
    const id = definitions.current(saved)
    if (nameOf(datasheetOf(entryId)) && (definitions.get('unit', id) || definitions.unavailable.has(id))) units[entryId] = id
    else if (entryId.includes('/')) units[entryId] = null
  }
  // A unit no catalogue datasheet stands for is held under its own ID, which is how a saved pick
  // names it.
  const mapped = new Set(Object.values(units))
  // One lists saved by that ID before a datasheet stood for it keeps it, as BSData can hide the
  // datasheet, as Captain on Bike [Legends]'s.
  for (const unit of definitions.all('unit')) {
    const entryId = `${VS_ONLY_ENTRY}${unit.id}`
    if (!mapped.has(unit.id) || migratedDatasheetIds.has(entryId)) units[entryId] = unit.id
  }
  // A unit only some books' keys stand a datasheet for keeps its own ID in those books, where a
  // list may still hold it, as Damned Legionnaires [Legends].
  const plain = new Set(Object.entries(units).flatMap(([key, id]) => (key.includes('/') ? [] : [id])))
  for (const [key, id] of Object.entries(units))
    if (id && key.includes('/') && !plain.has(id)) units[bookKey(bookOfKey(key)!, `${VS_ONLY_ENTRY}${id}`)] = id
  const books = Object.fromEntries(idsIn(ids.books, edition))
  alliedUnits(definitions, units, books)
  // A datasheet only another rules version's keys map, as a codex replaced.
  for (const [key, saved] of retiredUnitKeys(definitions, ids.units, edition, books)) units[key] = definitions.current(saved)
  yield
  const attachments = vsAttachmentsIndex(definitions, ids, edition, nameOf)
  yield
  return {
    construction,
    books,
    detachments: Object.fromEntries(idsIn(ids.detachments, edition)),
    units,
    enhancements: Object.fromEntries(idsIn(ids.enhancements, edition)),
    ...(edition === null && ids.retiredEnhancements ? { retiredEnhancements: Object.keys(ids.retiredEnhancements) } : {}),
    attachments,
  }
}

/**
 * Holds every ally under its own ID in the book (`<book>/vs:<unit>`), so a list that saved one
 * always reads it back, though the picker offers it that way only where no datasheet of the book
 * reads as it (`vsOnlyUnitsIn`).
 */
function alliedUnits(definitions: VsDataDefinitions, units: VsRosterData['units'], books: Readonly<Record<string, string>>) {
  for (const [book, faction] of Object.entries(books))
    for (const ally of definitions.get('faction', faction)?.data.allies ?? [])
      for (const unit of ally.units) if (definitions.get('unit', unit)) units[`${book}/${VS_ONLY_ENTRY}${unit}`] = unit
}

const definitionsOf = new WeakMap<VsRosterData, VsDataDefinitions>()

export type CheckedUnit = {
  key: number
  entryId: string
  name: string
  size: { models: number; min: number; max: number }
  toggles: readonly Pick<UnitToggle, 'key' | 'name' | 'selected'>[]
  choices: readonly Pick<UnitChoice, 'name' | 'options'>[]
  /** VS Data checks a unit it fields whole, models and wargear included. */
  vs?: VsRosterUnit
  /** VS Data's ally points limits count this. */
  points?: number
}

export type VsDataError = { entryId: string; entryName: string; message: string; waivable?: true }

/** Null where VS Data cannot place the list, which leaves it to the catalogue's checks. */
function vsDataPlacement(data: VsRosterData | undefined, list: { catalogueId: string; detachmentIds: readonly string[] }) {
  const placed = vsDataBook(data, list.catalogueId)
  if (!data || !placed) return null
  const { own, without, definitions } = placed
  // A faction that takes no Detachment, as a Titan army, refuses any it holds, VS Data's or not.
  const detachments = list.detachmentIds.map((id) => data.detachments[id] ?? (without ? `unknown:${id}` : undefined))
  // A list with a Detachment VS Data does not file under its faction stays with the catalogue's
  // checks.
  if (!without && detachments.some((id) => !id || !own.has(definitions.get('detachment', id)?.data.faction))) return null
  return { ...placed, detachments }
}

/**
 * The Detachments whose ally entries offer a datasheet the list's own don't, as Deathwatch Support
 * offers Deathwatch; null where the list's own offer it or none would, undefined where VS Data
 * cannot place the list or unit.
 */
export function vsDataDetachmentsOffering(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  unit: Pick<CheckedUnit, 'entryId' | 'name'>,
): string[] | null | undefined {
  const placed = vsDataPlacement(data, list)
  const id = placed ? vsDataChecks(data, list.catalogueId, unit) : undefined
  if (!placed || !id) return undefined
  // As `checkVsRoster` reads it, an ally entry binds even a unit of the army's own faction, as
  // Yvraine in an Aeldari army.
  const offering = (placed.record?.allies ?? []).filter((ally) => ally.units.includes(id))
  if (offering.some((ally) => !ally.detachments || ally.detachments.some((d) => placed.detachments.includes(d)))) return null
  const detachments = [...new Set(offering.flatMap((ally) => ally.detachments ?? []))]
  return detachments.length ? detachments : null
}

export const vsDataPlaces = (data: VsRosterData | undefined, list: { catalogueId: string; detachmentIds: readonly string[] }) =>
  vsDataPlacement(data, list) !== null

/** As a Mark of Chaos. */
const allegianceNamed = (allegiances: ReadonlyMap<string, string>, name: string) =>
  [...allegiances].find(([allegiance]) => same(name) === allegiance || same(name).endsWith(allegiance))?.[1]

function fieldedByCatalogue(definitions: VsDataDefinitions, id: string, unit: Pick<CheckedUnit, 'size' | 'choices'>) {
  // The catalogue can count a model VS Data folds into another, so only a size the player chose is
  // checked.
  const size = unit.size.max > unit.size.min ? unit.size.models : (definitions.get('unit', id)?.data.sizes[0] ?? unit.size.models)
  const read: VsRosterUnit = { unit: id, size }
  const allegiances = new Map(
    (definitions.get('unit', id)?.data.allegiances ?? []).flatMap((offer) =>
      offer.choices.map((choice) => [same(definitions.get('allegiance', choice)?.name ?? choice), choice] as const),
    ),
  )
  for (const choice of unit.choices)
    for (const option of choice.options.filter((candidate) => candidate.count > 0)) {
      const allegiance = allegianceNamed(allegiances, option.name)
      if (allegiance) read.allegiance ??= allegiance
    }
  return { read, allegiances }
}

/**
 * Read as `vsDataErrors` reads the list, so a unit is never offered an Enhancement the check then
 * refuses; empty for a VS pick, whose options are VS Data's own.
 */
export function vsDataEnhancementsRefused(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  unit: Pick<CheckedUnit, 'entryId' | 'name' | 'size' | 'choices' | 'vs'>,
): Set<string> {
  const placed = vsDataPlacement(data, list)
  const id = placed && !unit.vs ? vsDataChecks(data, list.catalogueId, unit) : undefined
  if (!data || !placed || !id) return new Set()
  const { definitions, faction, detachments } = placed
  const { read } = fieldedByCatalogue(definitions, id, unit)
  const keywords = keywordsOf(definitions, { faction, detachments: detachments.flatMap((d) => d ?? []), units: [read] }, read)
  const retired = new Set(data.retiredEnhancements)
  return new Set(
    unit.choices.flatMap((choice) =>
      choice.options.flatMap((option) => {
        const offered = detachments.flatMap((detachment) => data.enhancements[`${detachment}/${option.id}`] ?? [])
        const admitted = offered.some((candidate) => {
          const enhancement = definitions.get('enhancement', candidate)
          return enhancement && enhancementAdmits(definitions, enhancement, read, keywords)
        })
        const gone = !offered.length && detachments.some((detachment) => retired.has(`${detachment}/${option.id}`))
        return (offered.length && !admitted) || gone ? [option.id] : []
      }),
    ),
  )
}

/** Null where VS Data cannot place the list, which leaves it to the catalogue's checks. */
export const vsDataErrors = (...args: Parameters<typeof vsDataCheck>): VsDataError[] | null => vsDataCheck(...args)?.errors ?? null

/** The only checks an army with no units can still break. */
const DETACHMENT_PROBLEMS: ReadonlySet<VsProblemCode> = new Set([
  'detachment-faction',
  'detachment-count',
  'detachment-excluded',
  'detachment-repeated',
  'detachment-group',
])

/**
 * For an army fielded from its faction and Detachments alone; null where VS Data cannot place the
 * list.
 */
export const vsDataDetachmentErrors = (data: VsRosterData | undefined, list: Parameters<typeof vsDataCheck>[1]) =>
  vsDataCheck(data, list, [], DETACHMENT_PROBLEMS)?.errors ?? null

/**
 * `only` keeps just the problems of those kinds, and only the Detachments the list buys
 * (`boughtDetachmentIds`) give its units keywords.
 */
export function vsDataCheck(
  data: VsRosterData | undefined,
  list: {
    catalogueId: string
    detachmentIds: readonly string[]
    boughtDetachmentIds?: readonly string[]
    borrowedDetachmentId?: string | null
    limit: number
  },
  units: readonly CheckedUnit[],
  only?: ReadonlySet<VsProblemCode>,
): { errors: VsDataError[]; definitions: VsDataDefinitions; roster: VsRoster } | null {
  const placed = vsDataPlacement(data, list)
  if (!data || !placed) return null
  const { definitions, faction, without, detachments } = placed
  const battleSize = definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id
  const taken = new Set<string>()
  const checked = units.flatMap((unit): { unit: CheckedUnit; read: VsRosterUnit; offersAllegiance: boolean }[] => {
    if (unit.vs) {
      if (unit.vs.enhancement) taken.add(unit.vs.enhancement)
      return [{ unit, read: unit.vs, offersAllegiance: true }]
    }
    const id = vsDataChecks(data, list.catalogueId, unit)
    if (!id) return []
    const { read, allegiances } = fieldedByCatalogue(definitions, id, unit)
    for (const choice of unit.choices)
      for (const option of choice.options.filter((candidate) => candidate.count > 0)) {
        if (allegianceNamed(allegiances, option.name)) continue
        // One catalogue option can stand for a same-named Enhancement of each of the list's
        // Detachments, so each copy taken is a different Detachment's while one is left.
        const offered = detachments.flatMap((detachment) => data.enhancements[`${detachment}/${option.id}`] ?? [])
        const enhancement = offered.find((candidate) => !taken.has(candidate)) ?? offered[0]
        if (enhancement && !read.enhancement) {
          read.enhancement = enhancement
          taken.add(enhancement)
        }
      }
    // The builder offers a unit only the catalogue's options, so an allegiance none of them names
    // cannot be asked of it.
    const offersAllegiance = unit.choices.some((choice) => choice.options.some((option) => allegianceNamed(allegiances, option.name)))
    // A saved version's VS pick keys its Warlord toggle by the model holding it, which the SUPREME
    // COMMANDER rule reads; a catalogue toggle names no model, so its holder is the likeliest one.
    if (hasWarlordToggle(unit.toggles)) {
      const held = unit.toggles.find((toggle) => toggle.name === 'Warlord' && toggle.selected)?.key
      const own = held !== undefined && definitions.modelsOf(id).some((model) => model.id === held)
      read.warlord = own ? held : catalogueWarlordModel(definitions, id)
    }
    return [{ unit, read, offersAllegiance }]
  })
  const roster = {
    faction,
    detachments: detachments as string[],
    ...grantingIn(list, (ids) => ids.flatMap((id) => data.detachments[id] ?? [])),
    ...(battleSize ? { battleSize } : {}),
    units: checked.map(({ read }) => read),
  }
  const priced = checked.map(({ unit }) => ({ points: unit.points ?? 0, unpriced: [] }))
  const price = { units: priced, points: priced.reduce((sum, { points }) => sum + points, 0), detachmentPoints: 0, unpriced: [] }
  const errors = checkVsRoster(definitions, roster, price)
    .filter((problem) => !only || only.has(problem.code))
    .filter((problem) => problem.code !== 'allegiance-missing' || checked[problem.unit ?? -1]?.offersAllegiance)
    // Saying it takes no Detachment says each one it holds is not its own.
    .filter((problem) => !without || problem.code !== 'detachment-faction')
    .flatMap((problem) => described(problem, checked, definitions, Boolean(only)) ?? [])
  // A faction that takes no Detachment borrows none either, King of the Colosseum's borrowed
  // disposition included.
  const borrows = without && list.borrowedDetachmentId && !errors.some((error) => error.message === 'takes no Detachment')
  return {
    errors: borrows ? [...errors, { entryId: 'army', entryName: 'Army', message: 'takes no Detachment' }] : errors,
    definitions,
    roster,
  }
}

/**
 * Null for a book with no VS Data faction, one with neither Detachments of its own nor
 * `withoutDetachments`, and one none of whose datasheets reads as its own, whose lists the
 * catalogue checks.
 */
export function vsDataBook(data: VsRosterData | undefined, catalogueId: string) {
  if (!data) return null
  const definitions = vsRosterDefinitions(data)
  const faction = data.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const record = faction ? definitions.get('faction', faction)?.data : undefined
  if (!faction || !record) return null
  const own: ReadonlySet<string | undefined> = new Set([faction, record.parent])
  const without = record.withoutDetachments
  // A book key counts only for its own book, and one holding an ally says nothing of the book's own
  // datasheets.
  const book = catalogueId.slice(catalogueId.indexOf('~') + 1)
  const byBook = remember(ownedFactions, data, () => new Map<string, Set<string>>())
  const owned =
    byBook.get(book) ??
    new Set(
      Object.entries(data.units).flatMap(([key, id]) =>
        id && (!key.includes('/') || (key.startsWith(`${book}/`) && !key.startsWith(`${book}/${VS_ONLY_ENTRY}`)))
          ? (definitions.get('unit', id)?.data.faction ?? [])
          : [],
      ),
    )
  byBook.set(book, owned)
  if (![...own].some((candidate) => candidate !== undefined && owned.has(candidate))) return null
  if (!without && !definitions.all('detachment').some((detachment) => own.has(detachment.data.faction))) return null
  return { definitions, faction, record, own, without }
}

const ownedFactions = new WeakMap<VsRosterData, Map<string, Set<string>>>()

/** An agent's own new pick is told which ID instead (`vsPickStrays`). */
export const SAVED_CHOICE_UNAVAILABLE = 'a saved choice is no longer available; reselect this unit’s options'

export const ARMY_REFUSAL = 'cannot be taken by this army'

/**
 * Null for what the catalogue's checks or the format rules already say; `detachmentsOnly` also
 * words a repeated or excluded Detachment, which an army with no units has no catalogue check to
 * answer.
 */
function described(
  problem: VsProblem,
  checked: { unit: CheckedUnit }[],
  definitions: VsDataDefinitions,
  detachmentsOnly = false,
): VsDataError | null {
  const unit = problem.unit === undefined ? undefined : checked[problem.unit]?.unit
  const owner = unit ? { entryId: unit.entryId, entryName: unit.name } : { entryId: 'army', entryName: 'Army' }
  const named = (text: string) =>
    text.replace(/(?:detachment|unit|model|allegiance|wargear|enhancement|roster-option):([\w.-]+)/g, (_, id: string) => {
      for (const kind of ['detachment', 'unit', 'model', 'allegiance', 'wargear', 'roster-option'] as const) {
        const found = definitions.get(kind, id)
        if (found) return found.name
      }
      return id
    })
  const message: Partial<Record<VsProblem['code'], string>> = {
    'not-current': 'is not in this rules version',
    'detachment-faction': named(problem.message.replace(/ is not a .* detachment$/, ' cannot be taken by this army')),
    'detachment-count': problem.message.includes('no detachments') ? 'takes no Detachment' : 'needs one to three Detachments',
    'detachment-group': named(
      problem.message.replace(/^(.*) shares (.+) with (detachment:[\w.-]+)$/, '$1 cannot be taken with $3, as both are $2'),
    ),
    'unit-faction': ARMY_REFUSAL,
    'unit-excluded': 'cannot be taken with this army or its Detachments',
    // As the catalogue words a Detachment lock: needs the Deathwatch Support detachment.
    'ally-detachment': `needs the ${joined(
      (/ needs one of (.+)$/.exec(problem.message)?.[1] ?? '').split(', ').map(named),
      'or',
    )} detachment`,
    'ally-points': named(problem.message),
    'ally-limit': named(
      problem.message.replace(
        /^a roster holds at most (\d+) allied (.+) units, has (\d+)$/,
        'holds $3 allied $2 units, more than the $1 its battle size allows',
      ),
    ),
    'ally-enhancement': 'cannot take Enhancements as an allied unit',
    'unit-size': named(problem.message.replace(/^.*? fields/, 'fields')),
    'roster-limit': named(problem.message.replace(/^.*? is limited/, 'is limited')),
    'unit-limit': named(problem.message),
    'crucible-limit': problem.message,
    'enhancement-detachment': named(problem.message),
    'enhancement-exclusive': named(problem.message.replace(/^.*? takes only/, 'takes only')),
    'enhancement-keywords': named(problem.message.replace(/^.*? cannot take/, 'cannot take')),
    'enhancement-repeated': named(problem.message),
    'enhancement-limit': named(problem.message),
    'warlord-ineligible': 'cannot be the Warlord',
    // The format's own check already says a list needs a Warlord, so this names only the models
    // that must be it (`isUnnamedWarlordError`).
    'warlord-required': problem.message.startsWith('a model that must be the warlord needs one of ')
      ? `needs ${joined((/ needs one of (.+) as warlord$/.exec(problem.message)?.[1] ?? '').split(', ').map(named), 'or')}${UNNAMED_WARLORD}`
      : named(problem.message),
    'allegiance-missing': 'needs an allegiance',
    'allegiance-choice': named(problem.message.replace(/^.*? cannot take/, 'cannot take')),
    'allegiance-requires': named(problem.message),
    'allegiance-limit': named(problem.message),
    ...(detachmentsOnly && {
      'detachment-repeated': named(problem.message),
      'detachment-excluded': named(problem.message.replace(/ is excluded from .* rosters$/, ' cannot be taken by this army')),
    }),
  }
  // Only a unit VS Data fields by its IDs has its own models and wargear read.
  const text = message[problem.code] ?? (unit?.vs ? unitWords(problem, named) : undefined)
  if (!text) return null
  const error = { ...owner, message: text }
  return NOT_WAIVABLE.has(problem.code) ? error : { ...error, waivable: true }
}

/**
 * A list playing without the list rules is still held to what this rules version can't field, its
 * Detachment count and a wrong Warlord, though not to naming none (`isUnnamedWarlordError`).
 */
const NOT_WAIVABLE: ReadonlySet<VsProblemCode> = new Set([
  'missing-definition',
  'not-current',
  'unit-model',
  'unit-option',
  'option-choice',
  'option-quantity',
  'detachment-count',
  'warlord-ineligible',
  'warlord-required',
])

const UNNAMED_WARLORD = ' as its Warlord'

/** The list's Warlord rule asks this too, so a list waiving that rule is not held to it. */
export const isUnnamedWarlordError = (error: { entryId: string; message: string }) =>
  error.entryId === 'army' && error.message.startsWith('needs ') && error.message.endsWith(UNNAMED_WARLORD)

const bound = (min: string, max: string, has: string) =>
  min === max ? min : Number(has) > Number(max) ? `at most ${max}` : `at least ${min}`
const joined = (names: readonly string[], word: string) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}` : (names[0] ?? '')
const plural = (count: string, noun: string) => `${noun}${/(^| )1$/.test(count) ? '' : 's'}`

function unitWords(problem: VsProblem, named: (text: string) => string): string | undefined {
  const text = named(problem.message)
  const words = (pattern: RegExp, say: (...parts: string[]) => string, from = text) => {
    const parts = pattern.exec(from)
    return parts ? say(...parts.slice(1)) : undefined
  }
  // Each ID is named apart, since a name may hold a comma itself (Pulsa Rokkit (Once per battle,
  // per unit)).
  const names = (ids: string) => ids.split(', ').map(named)
  const ids = (kind: string, suffix = '') => `((?:${kind}:[\\w.-]+(?:${suffix})?, )*${kind}:[\\w.-]+(?:${suffix})?)`
  switch (problem.code) {
    case 'model-count':
      return words(/^(.+) needs (\d+)-(\d+) models, has (-?\d+)$/, (model, min, max, has) => {
        const allowed = bound(min, max, has)
        return `fields ${allowed} ${model} ${plural(allowed, 'model')}, has ${has}`
      })
    case 'model-group-count':
      return words(/^(.+) together need (\d+)-(\d+) models, have (\d+)$/, (models, min, max, has) => {
        const allowed = bound(min, max, has)
        return `fields ${allowed} ${joined(models.split(', '), 'and')} ${plural(allowed, 'model')} together, has ${has}`
      })
    case 'unit-composition':
      return 'fields its models in a mix its datasheet does not allow'
    case 'option-count':
      return words(
        /^(.+) takes (\d+)-(\d+), has (\d+)$/,
        (option, min, max, has) => `takes ${bound(min, max, has)} from ${option}, has ${has}`,
      )
    case 'option-uniform':
      return (
        words(
          /^(.+) take one choice together, or none of them takes one$/,
          (options) => `takes the same choice for ${joined(options.split(', '), 'and')}, or none`,
        ) ?? words(/^(.+) is taken (\d+) times .*$/, (option, max) => `takes ${option} ${max} times with one choice, or not at all`)
      )
    case 'option-cap':
      return words(
        new RegExp(`^.+ takes at most (\\d+) of ${ids('wargear')}, has (\\d+)$`),
        (max, wargear, has) => `takes at most ${max} ${joined(names(wargear), 'or')}, has ${has}`,
        problem.message,
      )
    case 'option-unavailable':
      return (
        words(
          new RegExp(`^(.+) needs one of ${ids('wargear')} from roster-option:[\\w.-]+$`),
          (option, wargear) => `needs ${joined(names(wargear), 'or')} to take ${option}`,
          problem.message,
        ) ?? words(/^(.+) is not offered in .+ armies$/, (option) => `cannot take ${option} in this army`)
      )
    case 'option-group-count':
      return (
        words(
          new RegExp(`^${ids('wargear', ' \\(counts as \\d+\\)')} together take (at most|at least) (\\d+), have (\\d+)$`),
          (wargear, side, n, has) => `takes ${side} ${n} ${joined(names(wargear), 'or')}, has ${has}`,
          problem.message,
        ) ??
        words(
          new RegExp(`^${ids('roster-option')} together take (at most|at least) (\\d+), have (\\d+)$`),
          (options, side, n, has) => `takes ${side} ${n} from ${joined(names(options), 'and')} together, has ${has}`,
          problem.message,
        )
      )
    // IDs the unit's datasheet no longer holds, as a saved choice the builder can no longer offer.
    case 'missing-definition':
    case 'unit-model':
    case 'unit-option':
    case 'option-choice':
    case 'option-quantity':
      return SAVED_CHOICE_UNAVAILABLE
    default:
      return undefined
  }
}

const OWN_PROBLEMS = new Set<VsProblem['code']>([
  'missing-definition',
  'not-current',
  'unit-model',
  'model-count',
  'model-group-count',
  'unit-size',
  'unit-composition',
  'unit-option',
  'option-choice',
  'option-count',
  'option-quantity',
  'option-uniform',
  'option-cap',
  'option-unavailable',
  'option-group-count',
  'enhancement-detachment',
  'enhancement-exclusive',
  'enhancement-keywords',
  'enhancement-repeated',
  'warlord-ineligible',
  'allegiance-missing',
  'allegiance-choice',
  'allegiance-requires',
])

/**
 * For a list VS Data cannot place: its checker runs on as much of the list as it reads, keeping
 * only what concerns each VS pick alone.
 */
export function vsPickErrors(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[]; boughtDetachmentIds?: readonly string[]; limit: number },
  units: readonly CheckedUnit[],
): VsDataError[] {
  const picks = units.flatMap((unit) => (unit.vs ? [{ unit, read: unit.vs }] : []))
  if (!data || !picks.length) return []
  const definitions = vsRosterDefinitions(data)
  const faction =
    data.books[list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)] ??
    definitions.get('unit', picks[0]!.read.unit)?.data.faction ??
    ''
  const defined = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const vs = data.detachments[id]
      return vs && definitions.get('detachment', vs) ? [vs] : []
    })
  const detachments = defined(list.detachmentIds)
  const battleSize = definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id
  const roster = {
    faction,
    detachments,
    ...grantingIn(list, defined),
    ...(battleSize ? { battleSize } : {}),
    units: picks.map(({ read }) => read),
  }
  const unpriced = { units: [], points: 0, detachmentPoints: 0, unpriced: [] }
  return checkVsRoster(definitions, roster, unpriced)
    .filter((problem) => problem.unit !== undefined && OWN_PROBLEMS.has(problem.code))
    .flatMap((problem) => described(problem, picks, definitions) ?? [])
}

/**
 * A stale list may store a Detachment its book doesn't offer, which the checker reports from
 * `detachments` but which gives no keywords.
 */
function grantingIn(
  list: { detachmentIds: readonly string[]; boughtDetachmentIds?: readonly string[] },
  vsIds: (ids: readonly string[]) => string[],
): { grantingDetachments?: string[] } {
  const bought = list.boughtDetachmentIds
  return bought && bought !== list.detachmentIds ? { grantingDetachments: vsIds(bought) } : {}
}

/** VS Data's checker says these options' limits. */
export function vsDataEnhancementOptions(data: VsRosterData | undefined, detachmentIds: readonly string[]) {
  const detachments = new Set(detachmentIds.map((id) => data?.detachments[id]))
  return new Set(
    Object.keys(data?.enhancements ?? {}).flatMap((key) => {
      const [detachment, option] = key.split('/') as [string, string]
      return detachments.has(detachment) ? [option] : []
    }),
  )
}

const alliedByCache = new WeakMap<VsDataDefinitions, Map<string, string[]>>()

const alliedBy = (definitions: VsDataDefinitions) =>
  remember(alliedByCache, definitions, () => {
    const named = new Map<string, string[]>()
    for (const faction of definitions.all('faction'))
      for (const ally of faction.data.allies ?? []) for (const unit of ally.units) named.set(unit, [...(named.get(unit) ?? []), faction.id])
    return named
  })

/**
 * Undefined where VS Data defines no unit, or files it under a faction the army neither is nor
 * allies with where VS Data may only be unable to name it: a Legends or Crucible datasheet the ally
 * entries don't clearly leave out, or a unit of a faction that takes no Detachment, as a Titan.
 */
export function vsDataChecks(
  data: VsRosterData | undefined,
  catalogueId: string,
  unit: Pick<CheckedUnit, 'entryId' | 'name'>,
): string | undefined {
  const id = inBook(data?.units, catalogueId, unit.entryId)
  if (!data || !id) return undefined
  const definitions = vsRosterDefinitions(data)
  const filed = definitions.get('unit', id)?.data
  if (!filed) return id
  const faction = data.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const army = faction ? definitions.get('faction', faction)?.data : undefined
  const own = new Set([faction, army?.parent])
  const allies = army?.allies ?? []
  const left = () =>
    allies.some((ally) => ally.units.some((allied) => definitions.get('unit', allied)?.data.faction === filed.faction)) &&
    (alliedBy(definitions).get(id) ?? []).some((other) => other !== faction)
  const unnamed =
    ((filed.legends || filed.crucible) && !left()) || Boolean(definitions.get('faction', filed.faction)?.data.withoutDetachments)
  const offered = own.has(filed.faction) || allies.some((ally) => ally.units.includes(id))
  return unnamed && !offered ? undefined : id
}

/** Null for any faction that takes Detachments. */
export function vsDataWithoutDetachments(data: VsRosterData | undefined, catalogueId: string): string[] | null {
  if (!data) return null
  const faction = data.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const definitions = vsRosterDefinitions(data)
  const without = faction ? definitions.get('faction', faction)?.data.withoutDetachments : undefined
  return without ? (without.dispositions ?? []).map((id) => id.slice(id.lastIndexOf('.') + 1)) : null
}

/**
 * A catalogue toggle names no model: the unit's Character model holds the Warlord, as a Company
 * Heroes' Ancient, else its one model of a kind.
 */
export function catalogueWarlordModel(definitions: VsDataDefinitions, unit: string): string | undefined {
  const models = definitions.modelsOf(unit)
  return (
    models.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
    models.find((model) => model.data.max === 1) ??
    models[0]
  )?.id
}

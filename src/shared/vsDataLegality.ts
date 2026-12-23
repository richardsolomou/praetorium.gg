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
import { grantedOutright, type TextFacts, type TextFactsByKey, type VsRecordFacts } from '../core/textFacts'
import { combatFactsIn } from './textFacts'
import { heldRecordCombat } from './vsDataEffects'
import { vsDataRecordOfBsdata, type BsdataRecords } from './vsData'
import { hasWarlordToggle, type UnitChoice, type UnitToggle } from '../core/unitChoices'
import { remember } from '../core/collections'
import { migratedDatasheetIds } from '../core/retiredCatalogueIds'
import type { VsAttachment } from '../core/attach'
import { vsAttachmentHosts, vsAttachmentsIndex } from './vsDataAttachments'
import { datasheetOf, idsIn, inBook, retiredUnitKeys, VS_ONLY_ENTRY, type VsDataIds } from './vsDataPoints'

/**
 * A rules version's VS Data roster definitions, and the IDs its saved lists hold read as VS Data's: each
 * book's faction, each Detachment, each Enhancement option under its VS Data Detachment, and each datasheet VS Data
 * checks, under its book where it is another unit there (`inBook`), null where VS Data defines no such unit.
 */
export type VsRosterData = {
  /** The rules version this release is read for, which the builder's VS Data datasheets are chosen by (`vsNativeUnits.json`). */
  rulesVersion?: string
  construction: VsDataConstruction
  books: Record<string, string>
  detachments: Record<string, string>
  units: Record<string, string | null>
  enhancements: Record<string, string>
  /**
   * The `<detachment>/<option>` keys of the catalogue Enhancements whose VS Data record this rules version retires, which
   * no unit is offered; the base version's alone, as `enhancements` files each for an earlier version that holds it.
   */
  retiredEnhancements?: string[]
  /** Who each datasheet may join in this rules version, from VS Data's attachment records, so every rules version's lists are judged by their own. */
  attachments: Record<string, VsAttachment>
  /** The datasheets VS Data defines a unit for there, whose bodyguard limits it decides. */
  attachmentHosts: string[]
  /** What each rule record of this rules version does, by record key (`vsRecordFactsOf`). */
  facts?: VsRecordFacts
  abilities?: VsAbilityLinks
}

/**
 * The ability record each BSData profile is (`vsDataRecordOfBsdata`), so a reader holding a profile knows which VS Data
 * ability it stands for, and each ability's English name by VS Data id, which a rule read by its record is shown by.
 * `successors` are the abilities the release retires another into, whose name a datasheet shows in place of the retired
 * one's, and `unitRules` the shared rules it gives each unit by VS Data id, as Strategic Commander (`vsReleasedAbilities`).
 */
export type VsAbilityLinks = {
  records: BsdataRecords
  names: Readonly<Record<string, string>>
  successors?: readonly string[]
  unitRules?: Readonly<Record<string, readonly string[]>>
  /** The `shared.*` abilities VS Data publishes once for several units, by each VS unit it names, as Strategic Commander. */
  shared?: Readonly<Record<string, readonly string[]>>
}

/** The loaded rules version's definitions, with the keywords each ability takes away and gives by its VS Data facts. */
export const vsRosterDefinitions = (data: VsRosterData): VsDataDefinitions =>
  remember(definitionsOf, data, () => vsDataDefinitions(data.construction, vsKeywordChanges(data.facts)))

function vsKeywordChanges(facts: VsRecordFacts | undefined): Map<string, VsKeywordChanges> {
  const changes = new Map<string, VsKeywordChanges>()
  for (const [key, held] of Object.entries(facts ?? {})) {
    if (!key.startsWith('ability:')) continue
    const removed = held.keywordRemovals ?? []
    // A keyword given only under one of the rule's options is no keyword the rule always gives. One given to the units its
    // recipients name, as a Detachment rule's, is held by each of them where nothing else limits it (`detachmentKeywordsOf`).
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

/** The kinds of VS Data rule record whose effect blocks the rules read: a datasheet's, army's or Detachment's ability, and a core or weapon ability. */
export type VsRuleKind = 'ability' | 'core-ability' | 'weapon-ability'
/** A VS Data rule record's key, its kind and ID, as `ability:<id>`. */
export type VsRuleKey = `${VsRuleKind}:${string}`

/** What a VS Data rule record does in the loaded rules version, by its record key, as `ability:<id>`. */
export const vsRecordFactsOf = (loaded: { vsRoster?: VsRosterData }, key: VsRuleKey): TextFacts | undefined => loaded.vsRoster?.facts?.[key]

/**
 * What the VS Data rule record a catalogue rule or profile is does, by its own ID on the datasheet `sheet` holding it
 * (`vsDataRecordOfBsdata`), never by its words, which another datasheet can print for a record that reads differently, as
 * Damaged brackets do. Undefined where it is no record VS Data has read, which leaves it to its words' facts. The server
 * and a device read the same records, as both hold the rules version's `VsRosterData`.
 */
export function vsHeldRuleFactsOf(loaded: { vsRoster?: VsRosterData }, holder: string, sheet: string): TextFacts | undefined {
  const records = loaded.vsRoster?.abilities?.records
  const key = records && vsDataRecordOfBsdata(records, holder, sheet)
  return key ? loaded.vsRoster?.facts?.[key] : undefined
}

/**
 * The text facts a VS pick on the datasheet `sheet` reads: only those of the record a rule or profile's own ID joins
 * (`vsHeldRuleFactsOf`), never a text token's, whose facts come from the words the catalogue or the cards print. A text
 * no record holds says nothing on a VS pick. A catalogue pick keeps reading `index.textFacts`, and so its words, until
 * the stored-pick migration (M3) turns saved catalogue picks into VS picks.
 */
export const vsPickFacts = (loaded: { vsRoster?: VsRosterData }, sheet: string): TextFactsByKey => ({
  get: (key) => (key.startsWith('@') ? vsHeldRuleFactsOf(loaded, key.slice(1), sheet) : undefined),
})

/**
 * The facts of the VS Data record an ability row is: by its VS Data id, else by the record its catalogue profile is on the
 * datasheet `sheet` (`vsHeldRuleFactsOf`), never by its words. Undefined where it is no record VS Data has read, which
 * leaves the row to its words' facts.
 */
export const abilityRecordFacts = (
  loaded: { vsRoster?: VsRosterData },
  ability: { id: string; vsDataId?: string },
  sheet: string,
): TextFacts | undefined =>
  ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : vsHeldRuleFactsOf(loaded, ability.id, sheet)

/**
 * The combat of a rule the rules know by its VS Data record (`key`), as a Detachment card or an Enhancement option, read
 * as a datasheet's rule is (`heldRecordCombat`): its own record's combat block, else only the roles its words read, listed
 * as not calculated, never the calculation of another record its words join. A record the rules version's facts hold no
 * entry for states no combat block. A rule known by no record, or in a rules version holding no facts to check its record
 * against, as the retired Custodes codex, reads its words.
 */
export function vsRuleCombatOf(loaded: { vsRoster?: VsRosterData }, key: VsRuleKey | undefined, text: string) {
  const facts = loaded.vsRoster?.facts
  return heldRecordCombat(key && facts ? (facts[key] ?? NO_COMBAT_BLOCK) : undefined, combatFactsIn(text, undefined))
}
const NO_COMBAT_BLOCK: TextFacts = {}

export function vsRosterData(
  construction: VsDataConstruction,
  ids: VsDataIds,
  edition: string | null,
  nameOf: (id: string) => string | undefined,
): VsRosterData {
  const definitions = vsDataDefinitions(construction)
  const units: VsRosterData['units'] = {}
  for (const [entryId, saved] of idsIn(ids.units, edition)) {
    const id = definitions.current(saved)
    if (nameOf(datasheetOf(entryId)) && (definitions.get('unit', id) || definitions.unavailable.has(id))) units[entryId] = id
    else if (entryId.includes('/')) units[entryId] = null
  }
  // A unit no catalogue datasheet stands for is held under its own ID, which is how a saved pick names it.
  const mapped = new Set(Object.values(units))
  // One lists added by that ID before a datasheet stood for it keeps it, which a roster migration reads as the datasheet:
  // BSData can hide that datasheet, as Captain on Bike [Legends]'s, so the ID is the one the picker can offer.
  for (const unit of definitions.all('unit')) {
    const entryId = `${VS_ONLY_ENTRY}${unit.id}`
    if (!mapped.has(unit.id) || migratedDatasheetIds.has(entryId)) units[entryId] = unit.id
  }
  const books = Object.fromEntries(idsIn(ids.books, edition))
  alliedUnits(definitions, units, books)
  // A datasheet only another rules version's keys map, which no name of this one stands for, as a codex replaced.
  for (const [key, saved] of retiredUnitKeys(definitions, ids.units, edition, books)) units[key] = definitions.current(saved)
  return {
    construction,
    books,
    detachments: Object.fromEntries(idsIn(ids.detachments, edition)),
    units,
    enhancements: Object.fromEntries(idsIn(ids.enhancements, edition)),
    ...(edition === null && ids.retiredEnhancements ? { retiredEnhancements: Object.keys(ids.retiredEnhancements) } : {}),
    attachments: vsAttachmentsIndex(definitions, ids, edition, nameOf),
    attachmentHosts: vsAttachmentHosts(definitions, ids.units, edition, nameOf),
  }
}

/**
 * Holds, under its own ID in that book alone (`<book>/vs:<unit>`), every unit a book's faction record offers as an ally,
 * so a list that saved one by that ID always reads it back. The picker offers it that way only where no datasheet of the
 * book reads as it (`vsOnlyUnitsIn`): one whose datasheet the book's own key reads as a unit of its own of the same name,
 * as an Adepta Sororitas list reads the Ministorum Priest as its own, never the Agents of the Imperium one its allies name.
 */
function alliedUnits(definitions: VsDataDefinitions, units: VsRosterData['units'], books: Readonly<Record<string, string>>) {
  for (const [book, faction] of Object.entries(books))
    for (const ally of definitions.get('faction', faction)?.data.allies ?? [])
      for (const unit of ally.units) if (definitions.get('unit', unit)) units[`${book}/${VS_ONLY_ENTRY}${unit}`] = unit
}

const definitionsOf = new WeakMap<VsRosterData, VsDataDefinitions>()

/** A unit as the list holds it: its datasheet, size, Warlord toggle and the options its choices take. */
export type CheckedUnit = {
  key: number
  entryId: string
  name: string
  size: { models: number; min: number; max: number }
  toggles: readonly Pick<UnitToggle, 'key' | 'name' | 'selected'>[]
  choices: readonly Pick<UnitChoice, 'name' | 'options'>[]
  /** The unit as VS Data fields it, for a pick by VS Data IDs: VS Data checks it whole, models and wargear included. */
  vs?: VsRosterUnit
  /** What the unit costs the list, which VS Data's ally points limits count. */
  points?: number
}

export type VsDataError = { entryId: string; entryName: string; message: string }

/** The list as VS Data reads it, or null where VS Data cannot place it and leaves it to the catalogue's checks. */
function vsDataPlacement(data: VsRosterData | undefined, list: { catalogueId: string; detachmentIds: readonly string[] }) {
  const placed = vsDataBook(data, list.catalogueId)
  if (!data || !placed) return null
  const { own, without, definitions } = placed
  // A faction that takes no Detachment, as a Titan army does, refuses any it holds, VS Data's or not.
  const detachments = list.detachmentIds.map((id) => data.detachments[id] ?? (without ? `unknown:${id}` : undefined))
  // A list with a Detachment VS Data does not file under its faction stays with the catalogue's checks.
  if (!without && detachments.some((id) => !id || !own.has(definitions.get('detachment', id)?.data.faction))) return null
  return { ...placed, detachments }
}

/** Faction keyword limits no unit VS Data defines could count, as one naming alternatives it reads as all of them. */
const unholdableLimits = new WeakMap<object, Set<object>>()

/**
 * The list's units (by `CheckedUnit.key`) that VS Data's own limits cannot hold, so the catalogue's copy limits and rules
 * stand for them: a unit holding a keyword of a faction limit no unit can count, as Commissar Graves beside Commissar
 * Graves on Foot or Commander Farsight beside an Ethereal. Keywords count as VS Data's checker counts them, spelled
 * exactly. It goes once `vsDataRoster.ts` reads the alternative limits richardsolomou/vs-data#227 adds.
 */
export function vsDataUnheld(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly Pick<CheckedUnit, 'key' | 'entryId' | 'name' | 'vs'>[],
): Set<number> {
  const placed = vsDataPlacement(data, list)
  if (!data || !placed) return new Set()
  const { definitions } = placed
  const limits = placed.record?.unitLimits ?? []
  const unholdable = remember(
    unholdableLimits,
    limits,
    () =>
      new Set<object>(
        limits.filter(
          (limit) =>
            !definitions.all('unit').some((unit) => {
              const held = new Set(unit.data.keywords ?? [])
              return limit.keywords.every((wanted) => held.has(wanted))
            }),
        ),
      ),
  )
  return new Set(
    units.flatMap((unit) => {
      const record = definitions.get('unit', unit.vs?.unit ?? vsDataChecks(data, list.catalogueId, unit) ?? '')
      if (!record) return []
      const held = new Set(record.data.keywords ?? [])
      const unheld = limits.some((limit) => unholdable.has(limit) && limit.keywords.some((wanted) => held.has(wanted)))
      return unheld ? [unit.key] : []
    }),
  )
}

/**
 * The list's units (by `CheckedUnit.key`) that VS Data's checker counts towards an ally points limit at the list's battle
 * size: each joins the first ally entry offering it under one of the list's Detachments, as `checkVsRoster` reads it.
 */
export function vsDataAllyLimited(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[]; limit: number },
  units: readonly Pick<CheckedUnit, 'key' | 'entryId' | 'name' | 'vs'>[],
): Set<number> {
  const placed = vsDataPlacement(data, list)
  if (!data || !placed) return new Set()
  const { definitions, detachments } = placed
  const battleSize = definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id
  const allies = placed.record?.allies ?? []
  return new Set(
    units.flatMap((unit) => {
      const id = unit.vs?.unit ?? vsDataChecks(data, list.catalogueId, unit)
      const entry = allies.find(
        (ally) => ally.units.includes(id ?? '') && (!ally.detachments || ally.detachments.some((d) => detachments.includes(d))),
      )
      return entry?.points?.some((row) => row.battleSize === battleSize) ? [unit.key] : []
    }),
  )
}

/**
 * The VS Data Detachments whose ally entries offer a datasheet the list's own Detachments don't, as Deathwatch Support
 * offers Deathwatch to a chapter; null where the list's Detachments offer it or none would, and undefined where VS Data
 * cannot place the list or doesn't read the datasheet, which leaves the answer to the catalogue.
 */
export function vsDataDetachmentsOffering(
  data: VsRosterData | undefined,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  unit: Pick<CheckedUnit, 'entryId' | 'name'>,
): string[] | null | undefined {
  const placed = vsDataPlacement(data, list)
  const id = placed ? vsDataChecks(data, list.catalogueId, unit) : undefined
  if (!placed || !id) return undefined
  // As `checkVsRoster` reads it, an ally entry binds even a unit of the army's own faction, as Yvraine in an Aeldari army.
  const offering = (placed.record?.allies ?? []).filter((ally) => ally.units.includes(id))
  if (offering.some((ally) => !ally.detachments || ally.detachments.some((d) => placed.detachments.includes(d)))) return null
  const detachments = [...new Set(offering.flatMap((ally) => ally.detachments ?? []))]
  return detachments.length ? detachments : null
}

/** Whether VS Data's checker reads the list as a whole, as `vsDataErrors` does wherever it is not null. */
export const vsDataPlaces = (data: VsRosterData | undefined, list: { catalogueId: string; detachmentIds: readonly string[] }) =>
  vsDataPlacement(data, list) !== null

/** The allegiance a catalogue option names, as a Mark of Chaos, among those VS Data offers the unit by name. */
const allegianceNamed = (allegiances: ReadonlyMap<string, string>, name: string) =>
  [...allegiances].find(([allegiance]) => same(name) === allegiance || same(name).endsWith(allegiance))?.[1]

/** A unit the catalogue fields as VS Data's checker reads it: its size and the allegiance its options name. */
function fieldedByCatalogue(definitions: VsDataDefinitions, id: string, unit: Pick<CheckedUnit, 'size' | 'choices'>) {
  // A unit whose size the player cannot change is fielded as the catalogue models it, which can count a model VS Data
  // folds into another, so only a size the player chose is checked.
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
 * A catalogue unit's options that stand for an Enhancement of the list's Detachments VS Data's checker would refuse it,
 * read as `vsDataErrors` reads it, so the unit is never offered one the list check then refuses. Empty where VS Data
 * cannot place the list or doesn't read the unit, and for a VS pick, whose options are VS Data's own.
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

/**
 * What VS Data's checker finds wrong with a list beyond its units' wargear, which the catalogue still builds: allies,
 * exclusions, copies, unit limits, sizes, Enhancements, Warlord, allegiances and Detachment groups. Null where VS Data
 * cannot place the list, which leaves it to the catalogue's checks.
 */
export const vsDataErrors = (...args: Parameters<typeof vsDataCheck>): VsDataError[] | null => vsDataCheck(...args)?.errors ?? null

/** VS Data's checks on a list's Detachments alone, the only ones an army with no units can still break. */
const DETACHMENT_PROBLEMS: ReadonlySet<VsProblemCode> = new Set([
  'detachment-faction',
  'detachment-count',
  'detachment-excluded',
  'detachment-repeated',
  'detachment-group',
])

/**
 * What VS Data's checker finds wrong with a list's Detachments, as `vsDataErrors` says it: their count, faction, exclusions,
 * repeats and groups, for an army fielded from its faction and Detachments alone. Null where VS Data cannot place the list.
 */
export const vsDataDetachmentErrors = (data: VsRosterData | undefined, list: Parameters<typeof vsDataCheck>[1]) =>
  vsDataCheck(data, list, [], DETACHMENT_PROBLEMS)?.errors ?? null

/**
 * `vsDataErrors` with the roster VS Data checked and its definitions, which the builder's unit limits read again; with
 * `only`, just the problems of those kinds, as an army fielded from its Detachments alone is told them (`described`).
 * Only the Detachments the list buys (`boughtDetachmentIds`, where it stores others) give its units keywords.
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
        // One catalogue option can stand for a same-named Enhancement of each of the list's Detachments; each copy taken
        // is a different Detachment's while one is left.
        const offered = detachments.flatMap((detachment) => data.enhancements[`${detachment}/${option.id}`] ?? [])
        const enhancement = offered.find((candidate) => !taken.has(candidate)) ?? offered[0]
        if (enhancement && !read.enhancement) {
          read.enhancement = enhancement
          taken.add(enhancement)
        }
      }
    // The builder offers a unit only the catalogue's options, so an allegiance none of them names cannot be asked of it.
    const offersAllegiance = unit.choices.some((choice) => choice.options.some((option) => allegianceNamed(allegiances, option.name)))
    // A VS pick read in its saved rules version comes here by its datasheet, its Warlord toggle keyed by the model holding
    // it, which the SUPREME COMMANDER rule reads; a catalogue toggle names no model, so its holder is the likeliest one.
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
  // A faction that takes no Detachment borrows none either, King of the Colosseum's borrowed disposition included.
  const borrows = without && list.borrowedDetachmentId && !errors.some((error) => error.message === 'takes no Detachment')
  return {
    errors: borrows ? [...errors, { entryId: 'army', entryName: 'Army', message: 'takes no Detachment' }] : errors,
    definitions,
    roster,
  }
}

/**
 * The VS Data faction a book's lists are checked as, with the factions whose units and Detachments are its own, and its
 * `withoutDetachments`; null where VS Data cannot place its lists, which leaves them to the catalogue's checks. That is a
 * book with no VS Data faction, one with neither Detachments of its own nor `withoutDetachments`, and one none of whose
 * datasheets reads as its own.
 */
export function vsDataBook(data: VsRosterData | undefined, catalogueId: string) {
  if (!data) return null
  const definitions = vsRosterDefinitions(data)
  const faction = data.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const record = faction ? definitions.get('faction', faction)?.data : undefined
  if (!faction || !record) return null
  const own: ReadonlySet<string | undefined> = new Set([faction, record.parent])
  const without = record.withoutDetachments
  // A book key says what a datasheet is in that book alone, so it counts only for its own book; one holding an ally the
  // book's faction record names says nothing of the book's own datasheets.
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

/**
 * What a list is told of a unit holding a choice its datasheet doesn't offer, as one saved before the data moved on. An
 * agent's own new pick is told which ID instead (`vsPickStrays`).
 */
export const SAVED_CHOICE_UNAVAILABLE = 'a saved choice is no longer available; reselect this unit’s options'

/** What a list is told of a unit its army may not take, in VS Data's checker's words. */
export const ARMY_REFUSAL = 'cannot be taken by this army'

/** Names compared by their letters and digits alone, without the "upgrade" BSData adds to some (Character upgrade). */
const same = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\bupgrade$/, '')
    .replace(/[^a-z0-9]/g, '')

/**
 * A problem in a player's words; null for what the catalogue's checks or the format rules already say. `detachmentsOnly`
 * also words a repeated or excluded Detachment, which a saved list leaves to the catalogue's checks but an army fielded
 * from its Detachments alone has no catalogue check to answer.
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
    // VS Data tells a list naming no Warlord which fielded models must be it; the format's own check already says it
    // needs one, so this names them alone: needs Be’lakor as its Warlord (`isUnnamedWarlordError`).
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
  // Only a unit VS Data fields by its IDs has its own models and wargear read; another's are the catalogue's to say.
  const text = message[problem.code] ?? (unit?.vs ? unitWords(problem, named) : undefined)
  return text ? { ...owner, message: text } : null
}

const UNNAMED_WARLORD = ' as its Warlord'

/**
 * Whether `error` is VS Data's ask that a list naming no Warlord name the fielded model that must be it, which the list's
 * Warlord rule asks too, so a list waiving that rule is not held to it.
 */
export const isUnnamedWarlordError = (error: { entryId: string; message: string }) =>
  error.entryId === 'army' && error.message.startsWith('needs ') && error.message.endsWith(UNNAMED_WARLORD)

/** The bound a count breaks, as a player reads it. */
const bound = (min: string, max: string, has: string) =>
  min === max ? min : Number(has) > Number(max) ? `at most ${max}` : `at least ${min}`
/** A list of names, the last joined by `word`. */
const joined = (names: readonly string[], word: string) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}` : (names[0] ?? '')
const plural = (count: string, noun: string) => `${noun}${/(^| )1$/.test(count) ? '' : 's'}`

/** A problem with a unit's own models or wargear, which VS Data checks for a unit fielded by its IDs. */
function unitWords(problem: VsProblem, named: (text: string) => string): string | undefined {
  const text = named(problem.message)
  const words = (pattern: RegExp, say: (...parts: string[]) => string, from = text) => {
    const parts = pattern.exec(from)
    return parts ? say(...parts.slice(1)) : undefined
  }
  // A list of IDs, each named apart, since a name may hold a comma itself (Pulsa Rokkit (Once per battle, per unit)).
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

/** The problems VS Data's checker finds with a unit alone, which say nothing of the roster around it. */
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
 * What is wrong with each unit the list fields by VS Data IDs, for a list VS Data cannot place, whose roster the
 * catalogue checks instead: VS Data's checker on the list as far as it reads it (its book's faction, else the first
 * such unit's, and each Detachment it defines), keeping only what concerns each such unit alone. Only the Detachments it
 * buys (`boughtDetachmentIds`, where it stores others) give its units keywords.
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
 * A VS roster's `grantingDetachments`, by VS Data ID, where the list buys fewer Detachments than it stores: a stale list
 * may store one its book doesn't offer, which the checker reports from `detachments` but which gives no keywords.
 */
function grantingIn(
  list: { detachmentIds: readonly string[]; boughtDetachmentIds?: readonly string[] },
  vsIds: (ids: readonly string[]) => string[],
): { grantingDetachments?: string[] } {
  const bought = list.boughtDetachmentIds
  return bought && bought !== list.detachmentIds ? { grantingDetachments: vsIds(bought) } : {}
}

/** The catalogue options a list's Detachments offer as VS Data Enhancements, whose limits VS Data's checker then says. */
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

/** The factions whose ally entries name each unit. */
const alliedBy = (definitions: VsDataDefinitions) =>
  remember(alliedByCache, definitions, () => {
    const named = new Map<string, string[]>()
    for (const faction of definitions.all('faction'))
      for (const ally of faction.data.allies ?? []) for (const unit of ally.units) named.set(unit, [...(named.get(unit) ?? []), faction.id])
    return named
  })

/**
 * The VS Data unit a list's datasheet is checked as, or undefined where the catalogue checks it: a datasheet VS Data
 * defines no unit for, or one it files under a faction the army neither is nor allies with where that may only mean VS
 * Data cannot name it there. That is a Warhammer Legends or Crucible datasheet, as a fortification or an Aeldari
 * Legends hero, unless the army's ally entries offer its faction and leave out a unit another faction's entry names,
 * which shows the omission is meant, as Deathwatch's Agents entry leaves out the Legends kill teams; and a unit of a
 * faction that takes no Detachment, as a Titan, which a book can link where its faction's ally lists do not name it.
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
    // The record says whether it is a Legends or Crucible copy, as everywhere else a record exists.
    ((filed.legends || filed.crucible) && !left()) || Boolean(definitions.get('faction', filed.faction)?.data.withoutDetachments)
  const offered = own.has(filed.faction) || allies.some((ally) => ally.units.includes(id))
  return unnamed && !offered ? undefined : id
}

/** The force dispositions of a list whose faction takes no Detachment, by their slugs; null for any other faction. */
export function vsDataWithoutDetachments(data: VsRosterData | undefined, catalogueId: string): string[] | null {
  if (!data) return null
  const faction = data.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const definitions = vsRosterDefinitions(data)
  const without = faction ? definitions.get('faction', faction)?.data.withoutDetachments : undefined
  return without ? (without.dispositions ?? []).map((id) => id.slice(id.lastIndexOf('.') + 1)) : null
}

/**
 * The model of VS Data unit `unit` that holds the Warlord where a catalogue pick holds it, as the catalogue's toggle names
 * no model: the unit's Character model, as a Company Heroes' Ancient is, else its one model of a kind.
 */
export function catalogueWarlordModel(definitions: VsDataDefinitions, unit: string): string | undefined {
  const models = definitions.modelsOf(unit)
  return (
    models.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
    models.find((model) => model.data.max === 1) ??
    models[0]
  )?.id
}

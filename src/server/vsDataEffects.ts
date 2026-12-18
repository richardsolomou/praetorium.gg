import fs from 'node:fs'
import path from 'node:path'
import { remember } from '../core/collections'
import { textOfFactsKey, type TextFacts, type TextFactsByKey, type VsRecordFacts } from '../core/textFacts'
import type { DefinitionTexts } from '../shared/catalogueIndex'
import { gdcRuleRecords, vsDataIndex, vsDataKey, vsDataRecordOfBsdata } from '../shared/vsData'
import type { VsAbilityLinks } from '../shared/vsDataLegality'
import { textFactsOfVsData, vsDataEffectsPath, type VsDataEffectsFile } from '../shared/vsDataEffects'
import { bsdataRecordsIn, enhancementRecordsIn } from './bsdataRecords'
import { readCatalogueComposition } from './catalogueComposition'
import { readSharedJson, shareRecords } from './sharedJson'
import { textHash } from './sourceTexts'
import { readVsDataRelease } from './vsDataSummaries'

/** The records a rule's text can be: an ability of a datasheet, army or detachment, or a core or weapon ability. */
const RULE_RECORD = /^(?:ability|core-ability|weapon-ability):/

/** A summary stands for a whole rule, so only a token showing a whole string joins its record. */
const WHOLE_STRING = new Set(['prose', 'plain', 'trim'])

/** How a text found its VS Data record, for the parity report. */
export type VsDataJoin = { record: string; by: 'card' | 'id' } | { record: null; by: 'none' | 'ambiguous' }

export type VsDataTextFacts = TextFactsByKey & {
  join: (key: string) => VsDataJoin
  /** Every record VS Data has read, by record key, as `get` reads a text joining it. */
  records: () => VsRecordFacts
  /** The ability records BSData's profiles are, by VS Data's aliases and the frozen map, and each ability's name. */
  abilities: () => VsAbilityLinks
  /** The records the cards printing a lone whole-string token are, which a catalogue text it stands in for must be. */
  printed: (key: string) => readonly string[]
  /** The facts of the record a BSData rule or profile is by its id alone, on the entries it sits within, whatever it prints. */
  held: (holder: { id: string; within: readonly string[] }) => TextFacts | undefined
  /**
   * The facts of the record the frozen map files a BSData rule or profile as on one datasheet: undefined where it files
   * none there, null where that record is none VS Data has read.
   */
  onSheet: (id: string, sheet: string) => TextFacts | null | undefined
}

/**
 * What each text of a rules version states, by `factsKey`, read from the VS Data record it joins: a card's string joins
 * the record VS Data aliases its card to, as its summary does; a catalogue string joins the record the BSData rule or
 * profile holding it is (`vsDataRecordOfBsdata`). A text that joins no record VS Data has read, or several that say
 * different things, has no facts here; none is matched by name.
 * Null where the snapshot keeps no effect blocks for the rules version.
 */
export function vsDataTextFacts(
  /** The snapshot, which holds every rules version's release. */
  root: string,
  edition: string | undefined,
  /** The rules version's own folder of card files. */
  cardDirectory: string,
  definitions: Pick<DefinitionTexts, 'holders'>,
): VsDataTextFacts | null {
  const entry = readCatalogueComposition(root)?.editions.find((candidate) => (edition ? candidate.edition.id === edition : candidate.base))
  const file = entry && path.join(root, 'summaries', `${entry.summaries ?? entry.edition.id}.json`)
  const release = entry && readVsDataRelease(root, entry.edition.id)
  if (!file || !release || !fs.existsSync(vsDataEffectsPath(file))) return null
  const effects = shareRecords((JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')) as VsDataEffectsFile).effects)
  const index = vsDataIndex(release.entries)
  // Each whole card string's records, by its hash.
  const printed = new Map<string, string[]>()
  for (const card of jsonFiles(cardDirectory))
    for (const { keys, texts } of gdcRuleRecords(readSharedJson(card))) {
      const ref = index.entry(keys)
      if (!ref) continue
      for (const hash of new Set(texts.flatMap((text) => [textHash(text), textHash(text.trim())]))) {
        const holders = printed.get(hash)
        // An array grown from empty reserves room for seventeen records, where most strings have one.
        if (!holders) printed.set(hash, [vsDataKey(ref)])
        else if (!holders.includes(vsDataKey(ref))) holders.push(vsDataKey(ref))
      }
    }
  // The record each BSData rule, profile or entry is, by VS Data's alias of it or the frozen map, on the datasheet it is one.
  const records = bsdataRecordsIn(release, entry.base ? null : entry.edition.id)
  // The one reading candidates give, those VS Data has read first, as a record without blocks has not been read: the
  // candidate holding every block any of them holds, as each other reads it. VS Data leaves `reachesAttached` off the
  // rule of a unit no Leader joins, where it reaches nothing, so the reading with it serves both.
  const blocks = (key: string) => (effects[key] ? blocksOf(effects[key]) : NO_BLOCKS)
  const reaches = (key: string) => blocks(key).get('combat') !== JSON.stringify(effects[key]?.combat)
  const agreed = (keys: readonly string[]) => {
    const read = keys.filter((key) => effects[key]).toSorted((left, right) => Number(reaches(right)) - Number(reaches(left)))
    if (!read.length) return keys[0] ?? null
    return read.find((key) => read.every((other) => [...blocks(other)].every(([block, value]) => blocks(key).get(block) === value))) ?? null
  }
  // Datasheets that print one text alike, as a Damaged bracket, can each be a unit's own record of a core keyword rule,
  // named for it: the text, read once for all of them, is that core rule.
  const standingIn = (keys: readonly string[]) => {
    const cores = new Set(keys.map((key) => (key.startsWith(CORE) ? key : CORE + key.slice(key.lastIndexOf('.') + 1))))
    const [core] = cores
    return cores.size === 1 && core && effects[core] ? core : null
  }
  const enhancementRecords = enhancementRecordsIn(entry.base ? null : entry.edition.id)
  // The records a catalogue rule or profile is, on the datasheet it is held within where the frozen map files a profile
  // several datasheets share under each. One no alias or row joins, held in an Enhancement's entry, is that Enhancement,
  // as VS Data aliases an Enhancement's card and not BSData's profile of it.
  const recordsOf = (holder: { id: string; within: readonly string[] }) => {
    const own = [...holder.within.map((sheet) => vsDataRecordOfBsdata(records, holder.id, sheet)), vsDataRecordOfBsdata(records, holder.id)]
    const found = own.some(Boolean) ? own : holder.within.flatMap((held) => enhancementRecords.get(held) ?? [])
    return found.flatMap((key) => (key && RULE_RECORD.test(key) ? [key] : []))
  }
  const joinOf = (factsKey: string): VsDataJoin => {
    const keys = factsKey.startsWith('+') ? factsKey.slice(1).split('+') : [factsKey]
    const tokens = keys.map((key) => ({ transform: key.slice(0, key.indexOf(':')), hash: key.slice(key.indexOf(':') + 1) }))
    const held = tokens.every((token) => WHOLE_STRING.has(token.transform))
      ? tokens.map((token) => printed.get(token.hash) ?? []).reduce((shared, ids) => shared.filter((id) => ids.includes(id)))
      : []
    const card = agreed(held)
    if (card) return { record: card, by: 'card' }
    if (keys.length !== 1) {
      // A text of several parts, as a card printing a catalogue text's paragraphs between its own strings, joins the
      // record every part joins alone; parts all joining one record by card would have joined it above.
      const parts = keys.map(join)
      const [first] = parts
      if (first?.record && parts.every((part) => part.record === first.record)) return { record: first.record, by: 'id' }
      return { record: null, by: held.length ? 'ambiguous' : 'none' }
    }
    // Of the records a card's string joins, or else of all, the one the catalogue rules or profiles holding it are.
    const within = (candidates: readonly string[]) => (held.length ? candidates.filter((key) => held.includes(key)) : candidates)
    const byId = within([...new Set((definitions.holders?.(factsKey) ?? []).flatMap(recordsOf))])
    const found = agreed(byId) ?? standingIn(byId)
    if (found) return { record: found, by: 'id' }
    return { record: null, by: byId.length || held.length ? 'ambiguous' : 'none' }
  }
  // Where the rules or profiles holding one text are records that do not agree, as `agreed` reads them, each one's own
  // record, by its id: the text alone joins none of them, or the one its card is, as the words say nothing of which
  // datasheet prints them.
  const ownRecords = new Map<string, ReadonlyMap<string, string> | null>()
  const ownRecordsOf = (factsKey: string) =>
    remember(ownRecords, factsKey, () => {
      const own = (definitions.holders?.(factsKey) ?? []).flatMap((holder) => {
        const candidates = recordsOf(holder)
        const record = agreed(candidates) ?? standingIn(candidates)
        return record && effects[record] ? [[holder.id, record] as const] : []
      })
      return new Set(own.map(([, record]) => record)).size > 1 && !agreed(own.map(([, record]) => record)) ? new Map(own) : null
    })
  const joins = new Map<string, VsDataJoin>()
  const facts = new Map<string, TextFacts>()
  const join = (key: string) => remember(joins, key, () => joinOf(key))
  const factsOf = (record: string) => remember(facts, record, () => textFactsOfVsData(named(record, effects[record]!)))
  return {
    join,
    records: () => Object.fromEntries(Object.keys(effects).map((record) => [record, factsOf(record)])),
    abilities: () => {
      const ability = (key: string | null) => key === null || key.startsWith('ability:')
      const only = <T extends string | null>(map: Readonly<Record<string, T>>, kept: (key: T) => boolean) =>
        Object.fromEntries(Object.entries(map).filter(([, key]) => kept(key)))
      // A datasheet's profile filed as a core keyword rule, as a Damaged bracket, stays, since it stands for the unit's own record of it.
      const bySheet = only(records.bySheet, (key) => ability(key) || Boolean(key?.startsWith('core-ability:')))
      const names = release.names?.abilities ?? {}
      // A shared rule no unit owns (`shared.<rule>`, as Strategic Commander), each unit it is given to by VS Data id; a
      // `shared.<unit>.<rule>` record is one unit's card rule its copies in other books print alike, as the catalogue does.
      const unitRules: Record<string, string[]> = {}
      for (const [unit, { shared }] of Object.entries(release.units))
        for (const id of shared ?? []) if (id.split('.').length === 2 && names[id]) (unitRules[unit] ??= []).push(id)
      return {
        records: { byId: only(records.byId, ability), bySheet },
        names,
        successors: [...new Set(Object.values(release.redirects ?? {}).filter((key) => key.startsWith('ability:')))]
          .map((key) => key.slice('ability:'.length))
          .toSorted(),
        unitRules,
        shared: Object.fromEntries(
          Object.entries(release.units).flatMap(([unit, held]) => (held.shared?.length ? [[unit, held.shared]] : [])),
        ),
      }
    },
    held: (holder) => {
      const candidates = recordsOf(holder)
      const record = agreed(candidates) ?? standingIn(candidates)
      return record && effects[record] ? factsOf(record) : undefined
    },
    onSheet: (id, sheet) => {
      const row = records.bySheet[`${sheet}/${id}`]
      if (row === undefined) return undefined
      return row && RULE_RECORD.test(row) && effects[row] ? factsOf(row) : null
    },
    printed: (key) => (WHOLE_STRING.has(key.slice(0, key.indexOf(':'))) ? (printed.get(key.slice(key.indexOf(':') + 1)) ?? []) : []),
    get: (key) => {
      const text = textOfFactsKey(key)
      const record = text === key ? join(key).record : ownRecordsOf(text)?.get(key.slice(text.length + 1))
      // A record without blocks is one VS Data has not read yet.
      return record && effects[record] ? factsOf(record) : undefined
    },
  }
}

/** Each record's blocks as compared, by the record, which rules versions holding it alike share (`shareRecords`). */
const readBlocks = new WeakMap<object, ReadonlyMap<string, string>>()
// The marker of fields Praetorium cannot read (`unread`) and the conditions carried from `detail` stay out: two records
// reading alike join, and each keeps its marker and conditions for a reader of that record alone (`actsOutsideCombat`,
// a datasheet's copy of an army rule).
const UNCOMPARED = new Set(['unread', 'armyFaction', 'factionReplacement'])
const blocksOf = (record: VsDataEffectsFile['effects'][string]) =>
  remember(
    readBlocks,
    record,
    () =>
      new Map(
        Object.entries(record).flatMap(([block, value]) =>
          UNCOMPARED.has(block) ? [] : [[block, JSON.stringify(unreached(value))] as const],
        ),
      ),
  )
const NO_BLOCKS: ReadonlyMap<string, string> = new Map()

const CORE = 'core-ability:'
const referenceNames = (blocks: Record<string, unknown> | undefined) =>
  Array.isArray(blocks?.references) ? (blocks.references as string[]) : []
const ruleId = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** A core keyword rule's record names that rule, as the text it joins is the rule, so its datasheet lists it. */
function named(record: string, blocks: VsDataEffectsFile['effects'][string]) {
  if (!record.startsWith(CORE)) return blocks
  const name = record.slice(CORE.length).replaceAll('-', ' ')
  const references = referenceNames(blocks)
  return references.some((reference) => ruleId(reference) === record.slice(CORE.length))
    ? blocks
    : { ...blocks, references: [...references, name.replace(/^./, (first) => first.toUpperCase())] }
}

/** A block as it reads wherever a Leader can join its unit or not. */
function unreached(block: unknown) {
  if (!block || typeof block !== 'object' || !('applies' in block)) return block
  const { applies, ...rest } = block as { applies: Record<string, unknown> }
  const { reachesAttached: _reachesAttached, ...others } = applies
  return { ...(Object.keys(others).length ? { applies: others } : {}), ...rest }
}

function jsonFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return []
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? jsonFiles(path.join(directory, entry.name))
        : entry.name.endsWith('.json')
          ? [path.join(directory, entry.name)]
          : [],
    )
}

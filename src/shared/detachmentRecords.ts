import type { DetachmentRulesDetail } from '../contracts/factions'
import type { Stratagem } from '../core/battle'
import { currentStratagemId } from '../core/legacyStratagemIds'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { vsDefinitionsOf } from './vsDataBuild'

// The single builder of a rules version's Detachments and army rules from VS Data's records, by VS Data id: the rules
// reference reads it, and reminders (P17) and the simulator (P18) move onto it before the card-built
// `detachmentReference` and `LoadedRules.factionRules` go.

/** A rule a record names, by its VS Data id and VS Data's name for it. */
export type VsRuleRef = { id: string; name: string }
export type VsStratagemRef = VsRuleRef & Partial<Pick<Stratagem, 'cp' | 'phases' | 'turn'>>

/** A Detachment as its VS Data record states it: its rules, Enhancements and Stratagems, by VS Data id. */
export type VsDetachmentRecord = {
  optionId: string
  vsDataId: string
  /** VS Data's name for it, which the catalogue's may spell differently until the rename aliases land (P12b). */
  name: string
  rules: VsRuleRef[]
  enhancements: VsRuleRef[]
  stratagems: VsStratagemRef[]
}

type Loaded = Pick<LoadedCatalogue, 'vsRoster'>

const nameOf = (loaded: Loaded, id: string) => loaded.vsRoster?.abilities?.names[id] ?? id

/** The Detachment a catalogue option is, by its VS Data record; null where VS Data has none for it. */
export function vsDetachmentRecord(
  loaded: Loaded,
  rules: Pick<LoadedRules, 'byDetachment' | 'unfiledStratagems'> | null,
  optionId: string,
): VsDetachmentRecord | null {
  const vsDataId = loaded.vsRoster?.detachments[optionId]
  const definitions = vsDefinitionsOf(loaded)
  const record = vsDataId ? definitions?.get('detachment', vsDataId) : undefined
  if (!vsDataId || !record) return null
  const typed = (id: string) => (rules ? typedStratagem(rules, id) : undefined)
  return {
    optionId,
    vsDataId,
    name: record.name,
    rules: (record.data.rules ?? []).map((id) => ({ id, name: nameOf(loaded, id) })),
    enhancements: (record.data.enhancements ?? []).map((id) => ({
      id,
      name: definitions?.get('enhancement', id)?.name ?? nameOf(loaded, id),
    })),
    stratagems: (record.data.stratagems ?? []).map((id) => {
      const stratagem = typed(id)
      return {
        id,
        name: stratagem?.name ?? nameOf(loaded, id),
        ...(stratagem ? { cp: stratagem.cp, phases: stratagem.phases ?? [], turn: stratagem.turn } : {}),
      }
    }),
  }
}

/**
 * Stand-ins for two converter gaps VS Data has queued fixes for; remove each once its fix ships. `aeldari-2` holds 26
 * Aeldari Legends units the converter split off by the name "Aeldari" (they are `aeldari`'s, with its army rule), and
 * `shared.super-heavy-walker` is an army rule of the Knight and Titan factions that names no faction.
 */
const FACTION_OF: Readonly<Record<string, string>> = { 'aeldari-2': 'aeldari' }
const SHARED_ARMY_RULES: Readonly<Record<string, readonly string[]>> = {
  'shared.super-heavy-walker': ['imperial-knights', 'chaos-knights', 'titan-legions', 'chaos-titan-legions'],
}

/**
 * A book's army rules by VS Data id: those its faction's record lists, then its parent faction's, as a Space Marine
 * chapter plays the Space Marines' Combat Doctrines beside any of its own.
 */
export function vsArmyRules(loaded: Loaded, catalogueId: string): VsRuleRef[] {
  const definitions = vsDefinitionsOf(loaded)
  const listed = loaded.vsRoster?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const faction = listed && (FACTION_OF[listed] ?? listed)
  const record = faction ? definitions?.get('faction', faction) : undefined
  if (!faction || !record) return []
  const parent = record.data.parent ? definitions?.get('faction', record.data.parent) : undefined
  const shared = Object.entries(SHARED_ARMY_RULES).flatMap(([rule, factions]) => (factions.includes(faction) ? [rule] : []))
  const ids = [...new Set([...(record.data.armyRules ?? []), ...(parent?.data.armyRules ?? []), ...shared])]
  return ids.map((id) => ({ id, name: nameOf(loaded, id) }))
}

/**
 * A Stratagem a Detachment's record names, as the rules version types it: as a Detachment's pool files it, else as the
 * VS Data releases type one no pool files (`unfiledStratagems`), so a record-listed card still plays by its cost, timing,
 * windows and limit.
 */
const typedStratagem = (rules: Pick<LoadedRules, 'byDetachment' | 'unfiledStratagems'>, id: string) =>
  typedStratagems(rules).get(id) ?? rules.unfiledStratagems?.get(id)

/** Every Stratagem the rules version's Detachment pools type, by VS Data id. */
const typedByRules = new WeakMap<object, Map<string, Stratagem>>()
function typedStratagems(rules: Pick<LoadedRules, 'byDetachment'>) {
  let typed = typedByRules.get(rules.byDetachment)
  if (typed) return typed
  typed = new Map()
  for (const detachments of rules.byDetachment.values())
    for (const stratagems of detachments.values())
      for (const stratagem of stratagems) typed.set(currentStratagemId(stratagem.key), stratagem)
  typedByRules.set(rules.byDetachment, typed)
  return typed
}

type WrittenStratagem = DetachmentRulesDetail['stratagems'][number]

/**
 * A Detachment's Stratagems as a battle plays them, by its VS Data record: each the record lists, typed as the rules
 * version types it (cost, timing, windows and limit), wherever the rules file its Detachment, so a book that borrows
 * another faction's Detachment plays its cards; and each one's written card by the record's ID, with no type or words
 * where the rules version writes none. One a pool files plays as the pool types it, else as the releases type it
 * (`unfiledStratagems`); one nothing types has no timing to play by, so it is left out. Null where VS Data has no record
 * for the option.
 */
export function vsDetachmentPlayedStratagems(
  loaded: Loaded,
  rules: Pick<LoadedRules, 'byDetachment' | 'detachmentDetails' | 'unfiledStratagems'>,
  optionId: string,
): { stratagems: Stratagem[]; written: Pick<WrittenStratagem, 'id' | 'type' | 'description'>[] } | null {
  const vsDataId = loaded.vsRoster?.detachments[optionId]
  const record = vsDataId ? vsDefinitionsOf(loaded)?.get('detachment', vsDataId) : undefined
  if (!record) return null
  const written = writtenStratagems(rules)
  const ids = record.data.stratagems ?? []
  return {
    stratagems: ids.flatMap((id) => typedStratagem(rules, id) ?? []),
    // A card only the releases type still carries its VS Data ID, with no words: the battle reads its published summary
    // by that ID, and a retired battle keeps it to read it by.
    written: ids.flatMap((id) => {
      const card = written.get(id)
      if (card) return [{ id, type: card.type, description: card.description }]
      return typedStratagem(rules, id) ? [{ id, type: null, description: null }] : []
    }),
  }
}

/** Every Stratagem card the rules version writes, by VS Data id, which its Detachments' records name. */
const writtenByRules = new WeakMap<object, Map<string, WrittenStratagem>>()
function writtenStratagems(rules: Pick<LoadedRules, 'detachmentDetails'>) {
  let written = writtenByRules.get(rules.detachmentDetails)
  if (written) return written
  written = new Map()
  for (const detachments of rules.detachmentDetails.values())
    for (const detachment of detachments.values())
      for (const stratagem of detachment.stratagems) written.set(currentStratagemId(stratagem.id), stratagem)
  writtenByRules.set(rules.detachmentDetails, written)
  return written
}

/**
 * A Detachment's Stratagems as its VS Data record lists them, by VS Data id, each shown as the rules version's written
 * card for it. One the rules version writes no card for keeps the name, cost and timing its record gives, and no words.
 */
export function vsDetachmentStratagems(
  loaded: Loaded,
  rules: Pick<LoadedRules, 'byDetachment' | 'detachmentDetails' | 'unfiledStratagems'>,
  optionId: string,
): (WrittenStratagem & { vsDataId: string })[] {
  const written = writtenStratagems(rules)
  return (vsDetachmentRecord(loaded, rules, optionId)?.stratagems ?? []).map((stratagem) => {
    const card = written.get(stratagem.id)
    if (card) return { ...card, vsDataId: stratagem.id }
    return {
      id: stratagem.id,
      name: stratagem.name,
      cp: stratagem.cp ?? null,
      type: null,
      phases: stratagem.phases ?? [],
      turn: stratagem.turn ?? null,
      description: null,
      vsDataId: stratagem.id,
    }
  })
}

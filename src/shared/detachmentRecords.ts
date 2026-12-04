import type { Stratagem } from '../core/battle'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { vsDefinitionsOf } from './vsDataBuild'

// The single builder of a rules version's Detachments and army rules from VS Data's records, by VS Data id: the rules
// reference reads it, and reminders (P17) and the simulator (P18) move onto it before the card-built
// `detachmentReference` and `LoadedRules.factionRules` go.

/** A rule a record names, by its VS Data id and VS Data's name for it. */
export type VsRuleRef = { id: string; name: string }
export type VsStratagemRef = VsRuleRef &
  Partial<Pick<Stratagem, 'cp' | 'phases' | 'turn'>> & {
    /** The Stratagem as the rules type it, timing and limit included, which a battle's pool holds. */
    stratagem?: Stratagem
    /** Its type, as Battle Tactic, where VS Data types it. */
    type?: string | null
  }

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
  rules: Pick<LoadedRules, 'byDetachment' | 'stratagemsById'> | null,
  optionId: string,
): VsDetachmentRecord | null {
  const vsDataId = loaded.vsRoster?.detachments[optionId]
  const definitions = vsDefinitionsOf(loaded)
  const record = vsDataId ? definitions?.get('detachment', vsDataId) : undefined
  if (!vsDataId || !record) return null
  const typed = rules ? typedStratagems(rules) : new Map<string, Stratagem>()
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
      // The pool a Detachment's cards list types it; one no pool holds, the rules carry with its type.
      const pooled = typed.get(id)
      const typedCard = pooled ? undefined : rules?.stratagemsById?.get(id)
      const stratagem: Stratagem | undefined = pooled ?? (typedCard ? withoutType(typedCard) : undefined)
      return {
        id,
        name: stratagem?.name ?? nameOf(loaded, id),
        ...(stratagem ? { cp: stratagem.cp, phases: stratagem.phases ?? [], turn: stratagem.turn, stratagem } : {}),
        ...(typedCard ? { type: typedCard.type } : {}),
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

/** Every Stratagem the rules version types, by VS Data id, which its Detachments' records name. */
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

/**
 * The rule of a Detachment's record a card is: by the card's VS Data id, else by its name, or by a former VS Data id the
 * release's identity aliases for it, as Titanicus Traitoris's "Bloodtainted" is Blood Legion's `blood-tainted`.
 */
export function vsRuleOfCard(
  loaded: Loaded,
  record: Pick<VsDetachmentRecord, 'vsDataId' | 'rules'>,
  card: { name: string; vsDataId?: string },
): VsRuleRef | undefined {
  if (card.vsDataId) return record.rules.find((rule) => rule.id === card.vsDataId)
  // A rule of the card's name first; a former id the identity aliases only where none has that name.
  const named = record.rules.find((rule) => routeSlug(rule.name) === routeSlug(card.name))
  if (named) return named
  const former = loaded.vsRoster?.abilities?.former?.[`${record.vsDataId}.${routeSlug(card.name)}`]
  return former ? record.rules.find((rule) => rule.id === former) : undefined
}

const withoutType = ({ type: _type, ...stratagem }: Stratagem & { type: string | null }): Stratagem => stratagem

/**
 * A Detachment's rules as one list, the record's: each rule it lists, by the card that prints it where one does
 * (`vsRuleOfCard`), carrying its VS Data id, then each card rule it doesn't list. The builder, fielding and the print pack
 * all read it (`detachmentReference`), so a rule only VS Data lists has an alert like any other.
 */
export function vsRuleList<Card extends { name: string; description: string | null; vsDataId?: string }>(
  loaded: Loaded,
  record: Pick<VsDetachmentRecord, 'vsDataId' | 'rules'>,
  cards: readonly Card[],
): (Card | { name: string; description: null; vsDataId: string })[] {
  // Each card is one rule and each rule one card: a card naming its VS Data id claims first, then the rest in order.
  const cardOf = new Map<string, Card>()
  for (const card of [...cards.filter((printed) => printed.vsDataId), ...cards.filter((printed) => !printed.vsDataId)]) {
    const rule = vsRuleOfCard(loaded, record, card)
    if (rule && !cardOf.has(rule.id)) cardOf.set(rule.id, card)
  }
  const listed = new Set(cardOf.values())
  return [
    ...record.rules.map((rule) => {
      const card = cardOf.get(rule.id)
      return card ? { ...card, vsDataId: rule.id } : { name: rule.name, description: null, vsDataId: rule.id }
    }),
    ...cards.filter((card) => !listed.has(card)),
  ]
}

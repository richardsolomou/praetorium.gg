import type { CanonicalDetachment } from '../contracts/catalogue'
import type { DetachmentRulesDetail } from '../contracts/factions'
import type { Stratagem } from '../core/battle'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { matchesKeywordSelector } from '../core/keywords'
import { enhancementBearer } from '../core/vsDataRoster'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { vsDefinitionsOf } from './vsDataBuild'
import { sameRuleName } from './catalogueDescriptions'
import { vsRecordFactsOf } from './vsDataLegality'
import { armyFactionKey, vsArmyFactionKeywords } from './vsDataOffers'
import { remember } from '../core/collections'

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
  /** Each with `upgrade` where its record types it an Upgrade, which a unit takes rather than a Character. */
  enhancements: (VsRuleRef & { upgrade?: true })[]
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
    enhancements: (record.data.enhancements ?? []).map((id) => {
      const enhancement = definitions?.get('enhancement', id)
      return {
        id,
        name: enhancement?.name ?? nameOf(loaded, id),
        ...(enhancement?.data.type === 'upgrade' ? { upgrade: true as const } : {}),
      }
    }),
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
 * Who may take an Enhancement (`enhancementBearer`, the rule `enhancementAdmits` holds a bearer to), in words, by its VS
 * Data record: VS Data's summary names the keywords its bearer needs, never whether it must be a CHARACTER or may be an
 * EPIC HERO. Empty where VS Data keeps no record of it.
 */
export function enhancementBearerOf(loaded: Loaded, vsDataId: string | undefined): { bearer?: string } {
  const eligibility = vsDataId ? vsDefinitionsOf(loaded)?.get('enhancement', vsDataId)?.data.eligibility : undefined
  if (!eligibility) return {}
  const { character, epicHero } = enhancementBearer(eligibility)
  if (character) return { bearer: epicHero ? 'a CHARACTER, EPIC HEROES included' : 'a CHARACTER that is not an EPIC HERO' }
  return { bearer: epicHero ? 'any unit, CHARACTER or not, EPIC HEROES included' : 'any unit, CHARACTER or not, that is not an EPIC HERO' }
}

/**
 * A Detachment's Enhancements, each with who may take it (`enhancementBearerOf`), where `loaded` is its book's rules
 * version; as they are where it is another's, whose records may differ.
 */
export function withEnhancementBearers<Detachment extends { catalogueId: string; enhancements: readonly { vsDataId?: string }[] }>(
  loaded: Loaded & Pick<LoadedCatalogue, 'index'>,
  detachment: Detachment,
): Detachment {
  if (!loaded.index.catalogues.has(detachment.catalogueId)) return detachment
  const enhancements = detachment.enhancements.map((enhancement) => ({
    ...enhancement,
    ...enhancementBearerOf(loaded, enhancement.vsDataId),
  }))
  return { ...detachment, enhancements }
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

const printedByRoster = new WeakMap<object, ReadonlySet<string> | null>()

/**
 * The army rules some datasheet of the rules version prints (vs-data#359), by VS Data id; null for a release that records
 * none for any datasheet, as those before VS Data did, which says nothing of what a datasheet prints.
 */
export function vsPrintedArmyRules(loaded: Loaded): ReadonlySet<string> | null {
  if (!loaded.vsRoster) return null
  return remember(printedByRoster, loaded.vsRoster, () => {
    const printed = new Set((vsDefinitionsOf(loaded)?.all('unit') ?? []).flatMap((unit) => unit.data.armyRules ?? []))
    return printed.size ? printed : null
  })
}

/**
 * Whether one of a book's army rules gives a unit with these keywords the army's Faction keyword, as Cults of the Dark
 * Gods gives a Chaos Space Marines list's Khorne Berzerkers, so the unit is the army's own though another book holds it.
 */
export function joinsArmyByRule(loaded: LoadedCatalogue, catalogueId: string, keywords: readonly string[]) {
  const armyFactions = vsArmyFactionKeywords(loaded, catalogueId)
  return vsArmyRules(loaded, catalogueId).some((rule) => {
    const replacement = vsRecordFactsOf(loaded, `ability:${rule.id}`)?.factionReplacement
    return Boolean(
      replacement &&
      armyFactions?.has(armyFactionKey(replacement.keyword)) &&
      replacement.units.some((selector) => matchesKeywordSelector(selector, keywords)),
    )
  })
}

/**
 * The `shared.*` rules VS Data publishes once for units of several factions rather than on a faction's record, as
 * Strategic Commander: an army rule card a book's own records do not list may be one of them (`withVsArmyRules`).
 */
export function vsSharedRules(loaded: Loaded): VsRuleRef[] {
  // `unitRules` holds each unit's `shared.<rule>` records by its VS Data id; `shared` is keyed by unit, not rule.
  const ids = new Set(Object.values(loaded.vsRoster?.abilities?.unitRules ?? {}).flat())
  return [...ids].map((id) => ({ id, name: nameOf(loaded, id) }))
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
 * another faction's Detachment plays its cards; and each one's type by the record's ID, null where the rules version
 * writes no card. One a pool files plays as the pool types it, else as the releases type it
 * (`unfiledStratagems`); one nothing types has no timing to play by, so it is left out. Null where VS Data has no record
 * for the option.
 */
export function vsDetachmentPlayedStratagems(
  loaded: Loaded,
  rules: Pick<LoadedRules, 'byDetachment' | 'detachmentDetails' | 'unfiledStratagems'>,
  optionId: string,
): { stratagems: Stratagem[]; written: Pick<WrittenStratagem, 'id' | 'type'>[] } | null {
  const vsDataId = loaded.vsRoster?.detachments[optionId]
  const record = vsDataId ? vsDefinitionsOf(loaded)?.get('detachment', vsDataId) : undefined
  if (!record) return null
  const written = writtenStratagems(rules)
  const ids = record.data.stratagems ?? []
  return {
    stratagems: ids.flatMap((id) => typedStratagem(rules, id) ?? []),
    // A card only the releases type still carries its VS Data ID, with no type: the battle reads its published summary
    // by that ID, and a retired battle keeps it to read it by.
    written: ids.flatMap((id) => {
      const card = written.get(id)
      if (card) return [{ id, type: card.type }]
      return typedStratagem(rules, id) ? [{ id, type: null }] : []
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
 * card for it. One the rules version writes no card for keeps the name, cost and timing its record gives, and no type.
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
      vsDataId: stratagem.id,
    }
  })
}

type DetachmentLists = Pick<CanonicalDetachment, 'rules' | 'enhancements' | 'upgrades' | 'stratagems'>
/** A rule's name as matched across sources: its apostrophes, spacing and case, and an "(Upgrade)" or "(Aura)" mark, aside. */
const nameKey = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\s*\((?:upgrade|aura)\)\s*$/, '')
    .replaceAll(/[’']/g, "'")
    .replaceAll(/[^a-z0-9']+/g, ' ')
    .trim()

/**
 * A Detachment's rules, Enhancements, Upgrades and Stratagems by its VS Data record (`vsDetachmentRecord`): which it has,
 * and their ids and names, with each card's text, points and type where a card prints it. The reference page, its counts on
 * the faction page and the agents' catalogue all list a Detachment's rows through this one join; the reference page passes it
 * no rules, Enhancements or Upgrades of its own, so it lists the record's rows alone. A card the record does not
 * list stays, so nothing a player read before goes until VS Data's record says so. An Enhancement the record types an
 * Upgrade, or a card prints as one, is an Upgrade, under the card's name where one prints it.
 *
 * A rule the catalogue prints names no VS Data ID, so it claims its record by the same name, then by a near name only where
 * a single unclaimed record is that near; a card that names an ID claims that record only. The row takes its record's
 * name, as the Game Datacards cards spelled it, since a rule's name keys the alerts players save for it, and carries the
 * record's ID, by which a fielded rule's alert freezes it (`detachmentRuleRecords`).
 */
export function withVsDetachmentRecord<T extends DetachmentLists>(detail: T, record: VsDetachmentRecord | null): T {
  if (!record) return detail
  // Until the display names settle (P12b), a name VS Data spells in other letter case or apostrophes only, as "KEYWORDS" or
  // "THE STAR CHILDREN’S BLESSINGS", keeps the card's.
  const spelling = (name: string) => name.toLowerCase().replaceAll('’', "'")
  const named = (card: { name: string } | undefined, ref: { name: string }) =>
    card && spelling(card.name) === spelling(ref.name) ? card.name : ref.name
  const claimed = new Set<object>()
  const claim = <Card extends { name: string; vsDataId?: string }>(cards: readonly Card[], ref: { id: string; name: string }) => {
    const card = cards.find((candidate) =>
      claimed.has(candidate) ? false : candidate.vsDataId ? candidate.vsDataId === ref.id : nameKey(candidate.name) === nameKey(ref.name),
    )
    if (card) claimed.add(card)
    return card
  }
  const unclaimed = <Card extends object>(cards: readonly Card[]) => cards.filter((card) => !claimed.has(card))
  const ruleCards = new Map<string, T['rules'][number]>()
  const rulePass = (pick: (card: T['rules'][number], open: VsRuleRef[]) => VsRuleRef | undefined) => {
    for (const card of detail.rules) {
      if (claimed.has(card)) continue
      const ref = pick(
        card,
        record.rules.filter((rule) => !ruleCards.has(rule.id)),
      )
      if (!ref) continue
      ruleCards.set(ref.id, card)
      claimed.add(card)
    }
  }
  rulePass((card, open) => (card.vsDataId ? open.find((rule) => rule.id === card.vsDataId) : undefined))
  // A card that names a record never falls back to its name.
  rulePass((card, open) => (card.vsDataId ? undefined : open.find((rule) => nameKey(rule.name) === nameKey(card.name))))
  rulePass((card, open) => {
    const near = card.vsDataId ? [] : open.filter((rule) => sameRuleName(card.name, rule.name))
    return near.length === 1 ? near[0] : undefined
  })
  const rules = record.rules.map((ref) => {
    const card = ruleCards.get(ref.id)
    return card ? { ...card, name: named(card, ref), vsDataId: ref.id } : { name: ref.name, description: null, vsDataId: ref.id }
  })
  const upgrades = record.enhancements.flatMap((ref) => {
    const card = claim(detail.upgrades, ref)
    if (card) return [{ ...card, vsDataId: ref.id }]
    // A card printed among the Enhancements of an item the record types an Upgrade lends that Upgrade its text.
    const enhancement = ref.upgrade ? claim(detail.enhancements, ref) : undefined
    if (enhancement) return [{ name: enhancement.name, points: enhancement.points, description: enhancement.description, vsDataId: ref.id }]
    return ref.upgrade ? [{ name: ref.name.replace(/\s*\(upgrade\)$/i, ''), points: null, description: null, vsDataId: ref.id }] : []
  })
  const enhancements = record.enhancements.flatMap((ref) => {
    if (upgrades.some((row) => row.vsDataId === ref.id)) return []
    const card = claim(detail.enhancements, ref)
    return [
      card ? { ...card, name: named(card, ref), vsDataId: ref.id } : { name: ref.name, points: null, description: null, vsDataId: ref.id },
    ]
  })
  const stratagems = record.stratagems.map((ref) => {
    const card = detail.stratagems.find((candidate) => candidate.id === ref.id)
    if (card) claimed.add(card)
    return card
      ? { ...card, name: named(card, ref) }
      : { id: ref.id, name: ref.name, cp: ref.cp ?? null, type: null, phases: ref.phases ?? [], turn: ref.turn ?? null }
  })
  return {
    ...detail,
    rules: [...rules, ...unclaimed(detail.rules)],
    enhancements: [...enhancements, ...unclaimed(detail.enhancements)].toSorted((left, right) => left.name.localeCompare(right.name)),
    upgrades: [...upgrades, ...unclaimed(detail.upgrades)],
    stratagems: [...stratagems, ...unclaimed(detail.stratagems)],
  }
}

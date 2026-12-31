import type { CanonicalDetachment } from '../contracts/catalogue'
import type { DetachmentRulesDetail } from '../contracts/factions'
import type { Stratagem } from '../core/battleStratagems'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { matchesKeywordSelector } from '../core/keywords'
import { enhancementBearer } from '../core/vsDataRoster'
import { bareBookId } from '../core/bareBookId'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { vsDefinitionsOf } from './vsDataBuild'
import { sameRuleName } from './catalogueDescriptions'
import { vsRecordFactsOf } from './vsDataLegality'
import { catalogueEditionId } from '../core/catalogueEdition'
import { armyFactionKey, vsArmyFactionKeywords } from './vsDataOffers'
import { remember } from '../core/collections'

// The single builder of a rules version's Detachments and army rules from VS Data's records, by VS
// Data id.

export type VsRuleRef = { id: string; name: string }
export type VsStratagemRef = VsRuleRef & Partial<Pick<Stratagem, 'cp' | 'phases' | 'turn' | 'limit'>>

export type VsDetachmentRecord = {
  optionId: string
  vsDataId: string
  /** The catalogue's name may be spelled differently. */
  name: string
  rules: VsRuleRef[]
  /** `upgrade` marks one a unit takes rather than a Character. */
  enhancements: (VsRuleRef & { upgrade?: true })[]
  stratagems: VsStratagemRef[]
}

type Loaded = Pick<LoadedCatalogue, 'vsRoster'>

const nameOf = (loaded: Loaded, id: string) => loaded.vsRoster?.abilities?.names[id] ?? id

/** Null where VS Data has no record for the option. */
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
        ...(stratagem ? { cp: stratagem.cp, phases: stratagem.phases ?? [], turn: stratagem.turn, limit: stratagem.limit } : {}),
      }
    }),
  }
}

/**
 * VS Data's summary never says whether the bearer must be a CHARACTER or may be an EPIC HERO, so
 * say it here (`enhancementBearer`); empty where VS Data keeps no record of it.
 */
export function enhancementBearerOf(loaded: Loaded, vsDataId: string | undefined): { bearer?: string } {
  const eligibility = vsDataId ? vsDefinitionsOf(loaded)?.get('enhancement', vsDataId)?.data.eligibility : undefined
  if (!eligibility) return {}
  const { character, epicHero } = enhancementBearer(eligibility)
  if (character) return { bearer: epicHero ? 'a CHARACTER, EPIC HEROES included' : 'a CHARACTER that is not an EPIC HERO' }
  return { bearer: epicHero ? 'any unit, CHARACTER or not, EPIC HEROES included' : 'any unit, CHARACTER or not, that is not an EPIC HERO' }
}

/** Unchanged where `loaded` is another book's rules version, whose records may differ. */
export function withEnhancementBearers<Detachment extends { catalogueId: string; enhancements: readonly { vsDataId?: string }[] }>(
  loaded: Loaded & Pick<LoadedCatalogue, 'factions' | 'servedEdition'>,
  detachment: Detachment,
): Detachment {
  // The current rules serve some books, as Space Marines, under their rules version's IDs, where
  // `loaded` holds plain ones.
  const served = loaded.servedEdition && catalogueEditionId(detachment.catalogueId) === loaded.servedEdition.id
  if (!served && !loaded.factions.some((book) => book.id === detachment.catalogueId)) return detachment
  const enhancements = detachment.enhancements.map((enhancement) => ({
    ...enhancement,
    ...enhancementBearerOf(loaded, enhancement.vsDataId),
  }))
  return { ...detachment, enhancements }
}

const SUPER_HEAVY_WALKER = 'shared.super-heavy-walker'
const LEGACY_WALKER_FACTIONS = new Set(['imperial-knights', 'chaos-knights', 'titan-legions', 'chaos-titan-legions'])

/** Some older releases omit links for the Aeldari Legends book and the shared Walker rule. */
function legacyArmyRules(faction: string, rules: readonly string[] | undefined, definitions: ReturnType<typeof vsDefinitionsOf>) {
  if (faction === 'aeldari-2' && rules === undefined) return definitions?.get('faction', 'aeldari')?.data.armyRules ?? []
  if (LEGACY_WALKER_FACTIONS.has(faction) && !rules?.includes(SUPER_HEAVY_WALKER) && definitions?.get('faction', faction))
    return [SUPER_HEAVY_WALKER]
  return []
}

/**
 * Its faction's, then its parent's, as a Space Marine chapter plays the Combat Doctrines beside any
 * of its own.
 */
export function vsArmyRules(loaded: Loaded, catalogueId: string): VsRuleRef[] {
  const definitions = vsDefinitionsOf(loaded)
  const faction = loaded.vsRoster?.books[bareBookId(catalogueId)]
  const record = faction ? definitions?.get('faction', faction) : undefined
  if (!faction) return []
  const parent = record?.data.parent ? definitions?.get('faction', record.data.parent) : undefined
  const rules = record?.data.armyRules
  const fallback = legacyArmyRules(faction, rules ?? parent?.data.armyRules, definitions)
  const ids = [...new Set([...(rules ?? []), ...(parent?.data.armyRules ?? []), ...fallback])]
  return ids.map((id) => ({ id, name: nameOf(loaded, id) }))
}

const printedByRoster = new WeakMap<object, ReadonlySet<string> | null>()

/**
 * Null for a release that records none for any datasheet, which says nothing of what a datasheet
 * prints.
 */
export function vsPrintedArmyRules(loaded: Loaded): ReadonlySet<string> | null {
  if (!loaded.vsRoster) return null
  return remember(printedByRoster, loaded.vsRoster, () => {
    const printed = new Set((vsDefinitionsOf(loaded)?.all('unit') ?? []).flatMap((unit) => unit.data.armyRules ?? []))
    return printed.size ? printed : null
  })
}

/**
 * As Cults of the Dark Gods makes a Chaos Space Marines list's Khorne Berzerkers the army's own
 * though another book holds them.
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
 * As a Detachment's pool files it, else as the VS Data releases type one no pool files
 * (`unfiledStratagems`), so a record-listed card still plays.
 */
const typedStratagem = (rules: Pick<LoadedRules, 'byDetachment' | 'unfiledStratagems'>, id: string) =>
  typedStratagems(rules).get(id) ?? rules.unfiledStratagems?.get(id)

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
 * Read by the record wherever the rules file the Detachment, so a book borrowing another faction's
 * plays its cards; one nothing types has no timing to play by and is left out, and an option with
 * no record gives null.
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
    // A card only the releases type still carries its VS Data ID, with no type: the battle reads
    // its published summary by that ID, and a retired battle keeps it to read it by.
    written: ids.flatMap((id) => {
      const card = written.get(id)
      if (card) return [{ id, type: card.type }]
      return typedStratagem(rules, id) ? [{ id, type: null }] : []
    }),
  }
}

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
 * One the rules version writes no card for keeps the name, cost and timing its record gives, and no
 * type.
 */
export function vsDetachmentStratagems(
  loaded: Loaded,
  rules: Pick<LoadedRules, 'byDetachment' | 'detachmentDetails' | 'unfiledStratagems'>,
  optionId: string,
): (WrittenStratagem & { vsDataId: string; limit?: Stratagem['limit'] })[] {
  const written = writtenStratagems(rules)
  return (vsDetachmentRecord(loaded, rules, optionId)?.stratagems ?? []).map((stratagem) => {
    const card = written.get(stratagem.id)
    if (card) return { ...card, vsDataId: stratagem.id, limit: stratagem.limit }
    return {
      id: stratagem.id,
      name: stratagem.name,
      cp: stratagem.cp ?? null,
      type: null,
      phases: stratagem.phases ?? [],
      turn: stratagem.turn ?? null,
      vsDataId: stratagem.id,
      limit: stratagem.limit,
    }
  })
}

type DetachmentLists = Pick<CanonicalDetachment, 'rules' | 'enhancements' | 'upgrades' | 'stratagems'>
/** Apostrophes, spacing, case, and an "(Upgrade)" or "(Aura)" mark are set aside. */
const nameKey = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\s*\((?:upgrade|aura)\)\s*$/, '')
    .replaceAll(/[’']/g, "'")
    .replaceAll(/[^a-z0-9']+/g, ' ')
    .trim()

/**
 * The one join every list of a Detachment's rows reads: a card claims its record by ID, else by
 * name, then by a near name only where one record is that near, and a rule takes the record's name,
 * which keys its saved alerts; cards the record does not list stay.
 */
export function withVsDetachmentRecord<T extends DetachmentLists>(detail: T, record: VsDetachmentRecord | null): T {
  if (!record) return detail
  // A name VS Data spells in other letter case or apostrophes only, as "KEYWORDS", keeps the
  // card's.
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
    // A card printed among the Enhancements of an item the record types an Upgrade lends that
    // Upgrade its text.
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

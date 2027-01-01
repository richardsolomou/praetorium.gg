import { escapeRegExp } from './text'
import { diceExpression, type DiceExpression } from './combat'
import { remember } from './collections'
import { splitWeaponKeywords } from './ruleReference'
import type { WeaponMechanic } from './vsDataConstruction'

export const normalizeCombatKeyword = (text: string) =>
  text
    .replaceAll(/\p{Pd}/gu, '-')
    .replaceAll(/[[\]]/g, '')
    .trim()
    .toLowerCase()

const simple = [
  'torrent',
  'lethal hits',
  'devastating wounds',
  'twin-linked',
  'ignores cover',
  'indirect fire',
  'psychic',
  'heavy',
  'lance',
  'assault',
  'close-quarters',
  'extra attacks',
  'hazardous',
  'precision',
  'one shot',
  'conversion',
  'harpooned',
] as const
const numberedKinds = ['sustained hits', 'rapid fire', 'melta', 'blast', 'cleave', 'anti'] as const
export const UNNUMBERED_BLAST_DICE = 1
type KeywordKind = (typeof simple)[number] | (typeof numberedKinds)[number]
/** By the name its rule goes by. */
export const WEAPON_ABILITY_KINDS: readonly KeywordKind[] = [...simple, ...numberedKinds]
/** Reported as not modelled: HARPOONED changes no attack, only a later charge roll. */
export const KEYWORD_EFFECTS_NOT_MODELLED: Partial<Record<KeywordKind, string>> = {
  harpooned: "the +2 to its unit's charge roll against a MONSTER or VEHICLE unit it hit this turn is not modelled",
}
type CombatKeyword = {
  kind: KeywordKind
  amount?: number | DiceExpression
  critical?: number
  target?: { keywords: string[]; excluded: boolean }
}

function targets(text: string): NonNullable<CombatKeyword['target']> | null {
  const excluded = text.startsWith('non-')
  const keywords = (excluded ? text.slice(4) : text).split('/').map((part) => part.trim())
  return keywords.every((word) => /^[a-z][a-z0-9 '-]*$/.test(word)) ? { keywords, excluded } : null
}

// Weapon keywords are a small catalogue vocabulary that every attack plan parses again.
const parsedKeywords = new Map<string, CombatKeyword | null>()

export const combatKeyword = (text: string): CombatKeyword | null => remember(parsedKeywords, text, () => parseCombatKeyword(text))

function parseCombatKeyword(text: string): CombatKeyword | null {
  const [written = '', restriction, extra] = normalizeCombatKeyword(text).split(/\s*:\s*/)
  if (extra !== undefined) return null
  const target = restriction === undefined ? undefined : targets(restriction)
  if (target === null) return null
  const suffix = target ? { target } : {}
  // VS Data spells Twin-linked with a space too, as the Indomitor Kill Team's "TWIN -LINKED".
  const name = written.replace(/^pistol$/, 'close-quarters').replace(/^twin ?-? ?linked$/, 'twin-linked')
  const plain = simple.find((kind) => kind === name)
  if (plain) return { kind: plain, ...suffix }
  const numbered = /^(sustained hits|rapid fire|melta|blast|cleave)\s+(.+)$/.exec(name)
  if (numbered) {
    const kind = numbered[1] as KeywordKind
    const amount = diceExpression(numbered[2]!)
    if (!amount || amount.dice + amount.bonus === 0 || ((kind === 'blast' || kind === 'cleave') && (amount.dice || amount.bonus > 10)))
      return null
    return { kind, amount: amount.dice ? amount : amount.bonus, ...suffix }
  }
  if (name === 'blast') return { kind: 'blast', amount: UNNUMBERED_BLAST_DICE, ...suffix }
  const anti = /^anti[- ](.+) ([2-6])\+?$/.exec(name)
  if (anti && !target) {
    const against = targets(anti[1]!)
    if (against) return { kind: 'anti', critical: Number(anti[2]), target: against }
  }
  return null
}

type KeywordCharacteristic = { value: string; mechanics?: (WeaponMechanic | null)[] }

function typedCombatKeyword(entry: WeaponMechanic): CombatKeyword | null {
  if ('unresolved' in entry) return null
  const mechanic = entry.mechanic
  const kind = mechanic === 'close-quarters' || mechanic === 'twin-linked' ? mechanic : mechanic.replaceAll('-', ' ')
  if (!WEAPON_ABILITY_KINDS.includes(kind as KeywordKind)) return null
  const { amount, threshold, target } = entry
  // Match the simulator's existing bounds on the number of dice Blast and Cleave add.
  if ((kind === 'blast' || kind === 'cleave') && (typeof amount !== 'number' || amount > 10)) return null
  return {
    kind: kind as KeywordKind,
    ...(amount === undefined ? {} : { amount: typeof amount === 'number' ? amount : { ...amount, bonus: amount.bonus ?? 0 } }),
    ...(threshold === undefined ? {} : { critical: threshold }),
    ...(target
      ? 'anyOf' in target
        ? { target: { keywords: target.anyOf.map(normalizeCombatKeyword), excluded: false } }
        : { target: { keywords: target.noneOf.map(normalizeCombatKeyword), excluded: true } }
      : {}),
  }
}

const typedKeywords = new WeakMap<WeaponMechanic, CombatKeyword | null>()

/** Older profiles and grants supplied as labels still use the printed vocabulary. */
export function weaponKeywordOccurrences(characteristic: KeywordCharacteristic | undefined) {
  const mechanics = characteristic?.mechanics
  return splitWeaponKeywords(characteristic?.value).map((label, index) => {
    const mechanic = mechanics?.[index]
    const ability = mechanic
      ? remember(typedKeywords, mechanic, () => typedCombatKeyword(mechanic))
      : !mechanics || mechanic === null
        ? combatKeyword(label)
        : null
    return { label, ability, mechanic, index }
  })
}

/** Keep the mechanics from the selected positions. A newly granted label has no recorded mechanic. */
export function withWeaponKeywordOccurrences<T extends KeywordCharacteristic>(
  characteristic: T,
  kept: readonly { label: string; mechanic?: WeaponMechanic | null }[],
): T {
  return {
    ...characteristic,
    value: kept.map(({ label }) => label).join(', '),
    ...(characteristic.mechanics ? { mechanics: kept.map(({ mechanic }) => mechanic ?? null) } : {}),
  }
}

/** Filtering a keyword or adding a grant must keep the typed occurrences beside their original labels. */
export function withWeaponKeywordLabels<T extends KeywordCharacteristic>(characteristic: T, labels: readonly string[]): T {
  const mechanics = characteristic.mechanics
  const value = labels.join(', ')
  if (!mechanics) return { ...characteristic, value }
  const original = splitWeaponKeywords(characteristic.value).map(normalizeCombatKeyword)
  return {
    ...characteristic,
    value,
    mechanics: labels.map((label) => mechanics[original.indexOf(normalizeCombatKeyword(label))] ?? null),
  }
}

/** Equal however each is printed: BLAST is Blast 1, but no Sustained Hits 2 a 1. */
export const combatKeywordKey = (text: string) => JSON.stringify(combatKeyword(text) ?? normalizeCombatKeyword(text))

/** With or without its amount or target, as "Rapid Fire weapons" and "[ANTI] weapons" name theirs. */
export const combatKeywordKind = (text: string): KeywordKind | undefined =>
  combatKeyword(text)?.kind ?? numberedKinds.find((kind) => kind === normalizeCombatKeyword(text))

/** A rule scoped to one of these never touches melee. */
export const rangedKeywordKinds: ReadonlySet<KeywordKind | undefined> = new Set<KeywordKind>([
  'rapid fire',
  'heavy',
  'assault',
  'blast',
  'indirect fire',
  'torrent',
  'melta',
  'close-quarters',
  'one shot',
  'conversion',
])

export function combatKeywordApplies(keyword: CombatKeyword, targetKeywords: readonly string[]) {
  if (!keyword.target) return true
  const held = new Set(targetKeywords.map(normalizeCombatKeyword))
  const matches = keyword.target.keywords.some((word) => held.has(word))
  return keyword.target.excluded ? !matches : matches
}

export function combatKeywordPhraseMatches(phrase: string, keywords: readonly string[]) {
  let remaining = phrase
  // A unit keyword names its models in the singular too, as KASTELAN ROBOT models for Kastelan Robots.
  for (const keyword of keywords.toSorted((a, b) => b.length - a.length))
    remaining = remaining.replaceAll(new RegExp(`\\b${escapeRegExp(keyword.replace(/s$/, ''))}s?\\b`, 'g'), '').trim()
  return !remaining
}

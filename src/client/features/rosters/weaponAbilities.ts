import { combatKeyword, combatKeywordKey, combatKeywordKind, rangedKeywordKinds } from '../../../core/combatKeywords'
import { titleCaseAbility } from '../../../shared/catalogueAbilityGrants'

/** A weapon ability a player can give a custom unit's weapon, by the name datasheets print it by; each is one the simulator applies. */
type WeaponAbility = { name: string; melee?: true; amounts?: readonly string[] }

export const PLAIN_ABILITIES: readonly WeaponAbility[] = [
  { name: 'Lethal Hits' },
  { name: 'Devastating Wounds' },
  { name: 'Twin-linked' },
  { name: 'Ignores Cover' },
  { name: 'Precision' },
  { name: 'Hazardous' },
  { name: 'Psychic' },
  { name: 'Torrent' },
  { name: 'Heavy' },
  { name: 'Assault' },
  { name: 'Close-quarters' },
  { name: 'Indirect Fire' },
  { name: 'One Shot' },
  { name: 'Conversion' },
  { name: 'Lance', melee: true },
  { name: 'Extra Attacks', melee: true },
]
export const NUMBERED_ABILITIES: readonly WeaponAbility[] = [
  { name: 'Sustained Hits', amounts: ['1', '2', '3', 'D3'] },
  { name: 'Rapid Fire', amounts: ['1', '2', '3', '4', '5', '6', 'D3', 'D6'] },
  { name: 'Melta', amounts: ['1', '2', '3', '4', '5', '6'] },
  { name: 'Blast', amounts: ['1', '2', '3'] },
  { name: 'Cleave', melee: true, amounts: ['1', '2', '3'] },
]
/** The unit keywords Anti names on datasheets, and those of a kind with them. */
export const ANTI_TARGETS = [
  'Infantry',
  'Vehicle',
  'Monster',
  'Fly',
  'Psyker',
  'Character',
  'Epic Hero',
  'Mounted',
  'Beast',
  'Swarm',
  'Walker',
  'Titanic',
  'Daemon',
  'Chaos',
  'Tyranids',
] as const

/** Whether a weapon of this kind can have an ability: some only ranged weapons have, and some only melee ones. */
export const fitsWeapon = ({ name, melee: meleeOnly }: WeaponAbility, melee: boolean) =>
  melee ? !rangedKeywordKinds.has(combatKeywordKind(name)) : !meleeOnly

export const holdsKeyword = (keywords: readonly string[], keyword: string) =>
  keywords.some((each) => combatKeywordKey(each) === combatKeywordKey(keyword))

/** Where `keywords` holds the ability `name` against every target, whatever its amount and however it is spelled; -1 for none. */
const placeOf = (keywords: readonly string[], name: string) =>
  keywords.findIndex((each) => {
    const read = combatKeyword(each)
    return read && read.kind === combatKeywordKind(name) && !read.target
  })
export const hasAbility = (keywords: readonly string[], name: string) => placeOf(keywords, name) >= 0

/** The amount a numbered ability is held at, as printed, a Blast with none being Blast 1; undefined where it isn't held. */
export function amountOf(keywords: readonly string[], name: string) {
  const held = keywords[placeOf(keywords, name)]
  return held === undefined ? undefined : (/\s(\d*D?\d+(?:\+\d+)?)$/i.exec(held)?.[1]?.toUpperCase() ?? '1')
}

/** `keywords` with one put in place of the one at `at`, added at the end where that is -1, or taken away. */
const placed = (keywords: readonly string[], at: number, keyword: string | undefined) => {
  if (keyword === undefined) return keywords.filter((_, index) => index !== at)
  return at < 0 ? [...keywords, keyword] : keywords.map((each, index) => (index === at ? keyword : each))
}
export const withAbility = (keywords: readonly string[], name: string, on: boolean) =>
  placed(keywords, placeOf(keywords, name), on ? name : undefined)
export const withAmount = (keywords: readonly string[], name: string, amount: string | undefined) =>
  placed(keywords, placeOf(keywords, name), amount && `${name} ${amount}`)

/** The target a keyword such as Anti-Monster names, as it is printed after the hyphen. */
const targetOf = (keyword: string) => {
  const target = combatKeyword(keyword)?.target
  return target && `${target.excluded ? 'non-' : ''}${target.keywords.join('/')}`
}
/** Each Anti the weapon has: its target and the roll it wounds on. */
export const antiOf = (keywords: readonly string[]) =>
  keywords.flatMap((keyword) => {
    const read = combatKeyword(keyword)
    const target = targetOf(keyword)
    return read?.kind === 'anti' && read.critical && target ? [{ target: titleCaseAbility(target), roll: read.critical }] : []
  })
export const withAnti = (keywords: readonly string[], target: string, roll: number | undefined) =>
  placed(
    keywords,
    keywords.findIndex((keyword) => antiOf([keyword])[0]?.target === target),
    roll === undefined ? undefined : `Anti-${target} ${roll}+`,
  )

/** `keywords` with a printed one put back, in place of the same ability changed to another amount or roll. */
export function withPutBack(keywords: readonly string[], keyword: string) {
  const kind = combatKeyword(keyword)?.kind
  const at = keywords.findIndex((each) => kind && combatKeyword(each)?.kind === kind && targetOf(each) === targetOf(keyword))
  return placed(keywords, at, keyword)
}

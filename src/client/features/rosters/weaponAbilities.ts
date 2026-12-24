import { combatKeyword, normalizeCombatKeyword } from '../../../core/combatKeywords'

/** A weapon ability a player can give a custom unit's weapon, by the name datasheets print it by; each is one the simulator applies. */
type WeaponAbility = { name: string; only?: 'ranged' | 'melee'; amounts?: readonly string[] }

export const PLAIN_ABILITIES: readonly WeaponAbility[] = [
  { name: 'Lethal Hits' },
  { name: 'Devastating Wounds' },
  { name: 'Twin-linked' },
  { name: 'Ignores Cover' },
  { name: 'Precision' },
  { name: 'Hazardous' },
  { name: 'Psychic' },
  { name: 'Torrent', only: 'ranged' },
  { name: 'Heavy', only: 'ranged' },
  { name: 'Assault', only: 'ranged' },
  { name: 'Close-quarters', only: 'ranged' },
  { name: 'Indirect Fire', only: 'ranged' },
  { name: 'One Shot', only: 'ranged' },
  { name: 'Conversion', only: 'ranged' },
  { name: 'Lance', only: 'melee' },
  { name: 'Extra Attacks', only: 'melee' },
]
export const NUMBERED_ABILITIES: readonly WeaponAbility[] = [
  { name: 'Sustained Hits', amounts: ['1', '2', '3', 'D3'] },
  { name: 'Rapid Fire', only: 'ranged', amounts: ['1', '2', '3', '4', '5', '6', 'D3', 'D6'] },
  { name: 'Melta', only: 'ranged', amounts: ['1', '2', '3', '4', '5', '6'] },
  { name: 'Blast', only: 'ranged', amounts: ['1', '2', '3'] },
  { name: 'Cleave', only: 'melee', amounts: ['1', '2', '3'] },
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

const sameKeyword = (one: string, other: string) => normalizeCombatKeyword(one) === normalizeCombatKeyword(other)
export const holdsKeyword = (keywords: readonly string[], keyword: string) => keywords.some((each) => sameKeyword(each, keyword))

/** Where `keywords` holds the ability `name` against every target, whatever its amount and however it is spelled; -1 for none. */
function placeOf(keywords: readonly string[], name: string) {
  const kind = (combatKeyword(name) ?? combatKeyword(`${name} 1`))?.kind
  return keywords.findIndex((each) => {
    const read = combatKeyword(each)
    return read?.kind === kind && !read?.target
  })
}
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

const ANTI = /^anti[-\s](.+?)\s+([2-6])\+?$/i
/** Each Anti the weapon has: its target as printed and the roll it wounds on. */
export const antiOf = (keywords: readonly string[]) =>
  keywords.flatMap((keyword) => {
    const [, target, roll] = ANTI.exec(normalizeCombatKeyword(keyword)) ?? []
    return target && roll ? [{ keyword, target, roll: Number(roll) }] : []
  })
export const withAnti = (keywords: readonly string[], target: string, roll: number | undefined) =>
  placed(
    keywords,
    keywords.findIndex((keyword) => antiOf([keyword]).some((anti) => sameKeyword(anti.target, target))),
    roll && `Anti-${target} ${roll}+`,
  )

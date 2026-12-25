import { ROSTER_NAME_MAX_LENGTH } from './battleFormat'

export type LabelUnit = {
  name: string
  points: number
  warlord?: boolean
}

type LabelInput = {
  /** Used only when no detachment is picked yet. */
  factionName?: string
  detachmentNames?: readonly string[]
  limit: number
  /** In roster order; absent while a library row waits for its totals. */
  units?: readonly LabelUnit[]
}

/** Articles carry no identity: "The Swarmlord" is the Swarmlord. */
const ARTICLES = new Set(['the', 'a', 'an'])

const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu

/** Names such as “The Silent King” stay whole after their article goes. */
function keyword(name: string): string {
  const words = name
    .split(/\s+/)
    .map((word) => word.replaceAll(EDGE_PUNCTUATION, ''))
    .filter(Boolean)
  if (!words.length) return name.trim()
  const [first, ...rest] = words
  if (ARTICLES.has(first!.toLocaleLowerCase())) return rest.join(' ') || first!
  return first!
}

/**
 * "Hypercrypt Legion" is HL and a Cursed Legion beside a Skyshroud Spearhead CLSS; one initial says nothing, so a
 * single-word detachment keeps its word.
 */
function detachmentShorthand(names: readonly string[]): string {
  const initials = names
    .flatMap((name) => name.split(/\s+/))
    .map((word) => word.replaceAll(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .map((word) => word[0]!.toLocaleUpperCase())
    .join('')
  return initials.length > 1 ? initials : names.join(' ')
}

const sizeShorthand = (limit: number) => (limit >= 1000 && limit % 1000 === 0 ? `${limit / 1000}K` : String(limit))

/** The most expensive unit and the Warlord, said once when they are the same model. */
function noteworthy(units: readonly LabelUnit[]): string[] {
  const priciest = units.reduce<LabelUnit | undefined>((best, unit) => (unit.points > (best?.points ?? -1) ? unit : best), undefined)
  const warlord = units.find((unit) => unit.warlord)
  const named: string[] = []
  for (const unit of [priciest, warlord]) {
    const word = unit && keyword(unit.name)
    if (word && !named.includes(word)) named.push(word)
  }
  return named
}

/** A list too long to say drops its second model before it loses letters. */
export function rosterLabel({ factionName, detachmentNames = [], limit, units = [] }: LabelInput): string {
  const head = [detachmentNames.length ? detachmentShorthand(detachmentNames) : factionName?.trim(), sizeShorthand(limit)]
    .filter(Boolean)
    .join(' ')
  const named = noteworthy(units)
  for (let count = named.length; count > 0; count--) {
    const candidate = `${head} - ${named.slice(0, count).join(' & ')}`
    if (candidate.length <= ROSTER_NAME_MAX_LENGTH) return candidate
  }
  return head.slice(0, ROSTER_NAME_MAX_LENGTH)
}

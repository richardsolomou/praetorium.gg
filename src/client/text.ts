import { capitalised } from '../core/text'

export { countLabel, formatList } from '../core/text'

/** Domain refusals are written as clauses; the screen shows them as a sentence. */
export function asSentence(reason: string) {
  const text = capitalised(reason.trim())
  return !text || /[.!?…]$/.test(text) ? text : `${text}.`
}

/** Uses the typographic minus, which `Intl` does not. */
export const signedLabel = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value)}`

/** By its first letter, which holds for every faction and battle size name. */
export const withArticle = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`

export const percentLabel = (rate: number) => `${Math.round(rate * 100)}%`
/** A share that is there at all never reads as none. */
export const shareLabel = (share: number) => (share > 0 && share < 0.005 ? '<1%' : percentLabel(share))

export { matchesSearch, placingLabel } from '../core/text'

/** Where a unit is, as `strategic-reserves` reads on screen. */
export const formationLabel = (value: string) => capitalised(value.replaceAll('-', ' '))

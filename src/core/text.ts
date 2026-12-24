import { normalizedName } from './name.ts'

export const sameText = (left: string, right: string) => normalizedName(left) === normalizedName(right)

export function compareText(left: string, right: string) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/** JSON with every object's keys sorted, so equal values serialise alike. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([left], [right]) => compareText(left, right)))
      : field,
  )
}

export const capitalised = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1)

/** A keyword VS Data writes in capitals, as the catalogue writes it: each word capitalised. */
export const keywordName = (keyword: string) =>
  keyword.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())

/** At most `max` characters, the last an ellipsis when the text is cut. */
export const clipped = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** A number as a list prints it, thousands separators included: 2,000. */
export const printedNumber = (text: string) => Number(text.replaceAll(',', ''))

/** Every dash and the minus sign as a plain hyphen. */
export const plainDashes = (text: string) => text.replaceAll(/[\p{Pd}\u2212]/gu, '-')

/** Typographic and modifier-letter apostrophes as a plain one. */
export const plainQuotes = (text: string) => text.replaceAll(/[‘’ʼ]/g, "'")

/** Without diacritics, typographic quotes or case: the form search compares text in. */
export const foldedText = (text: string) => plainQuotes(text.normalize('NFKD').replaceAll(/\p{M}/gu, '')).toLocaleLowerCase()

/** Letters and digits only, lower case and without diacritics: the key two spellings of one name share. */
export const joinKey = (nameOrSlug: string) =>
  nameOrSlug
    .normalize('NFD')
    .replaceAll(/\p{M}+/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '')

export const escapeRegExp = (value: string) => value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const countLabel = (total: number, one: string, many = `${one}s`) => `${total} ${total === 1 ? one : many}`

/** A place in an order, such as "1st" or "3rd"; spelled out by hand because Hermes has no `Intl.PluralRules`. */
export function placingLabel(placing: number) {
  const remainder = placing % 100
  const suffix = remainder >= 11 && remainder <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][placing % 10] ?? 'th')
  return `${placing}${suffix}`
}

/** "a, b and c": British English has no serial comma. */
export const formatList = (items: readonly string[]) => new Intl.ListFormat('en-GB').format(items)

/** The longest text, once folded, and the most words a search looks for; every search field takes less. */
const SEARCH_LENGTH_MAX = 160
const SEARCH_WORDS_MAX = 40

/** What someone typed to search with, folded and then cut, since folding can lengthen a text. */
export const searchedText = (typed: string) => foldedText(typed).slice(0, SEARCH_LENGTH_MAX)

/** The words a search looks for in each candidate. */
export const searchedWords = (words: readonly string[]) => words.slice(0, SEARCH_WORDS_MAX)

/** The words of the latest searches, so a search prepares what was typed once however many texts it reads. */
const latestSearches = new Map<string, readonly string[]>()

/** Every word of the query appears in the text, whatever its case, accents or quote marks. */
export function matchesSearch(text: string, query: string) {
  let words = latestSearches.get(query)
  if (!words) {
    words = searchedWords(searchedText(query).split(/\s+/).filter(Boolean))
    if (latestSearches.size >= 8) latestSearches.clear()
    latestSearches.set(query, words)
  }
  const folded = foldedText(text)
  return words.every((word) => folded.includes(word))
}

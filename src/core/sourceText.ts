/**
 * Battles and alerts saved before the catalogue came from VS Data alone can still hold these tokens, which name a source
 * file, how the string was shown and its SHA-256; no source file is read any more, so a token never becomes words again.
 */

/**
 * Applied to the whole source string: `item3` is the fourth bullet of its HTML list, `rest` what that list leaves around
 * it, `para2` its third paragraph.
 */
export type TextTransform = 'prose' | 'plain' | 'trim' | 'rest' | `item${number}` | `para${number}`
const TRANSFORM = String.raw`prose|plain|trim|rest|item\d{1,3}|para\d{1,3}`

/** The hash is truncated: it identifies one string within one file, it does not have to resist a search of all strings. */
const TEXT_HASH_LENGTH = 16

const OPEN = '⟦'
const CLOSE = '⟧'
const TOKEN = new RegExp(`${OPEN}([0-9a-f]{8}):(${TRANSFORM}):([0-9a-f]{${TEXT_HASH_LENGTH}})${CLOSE}`, 'g')

export type TextToken = { file: string; transform: TextTransform; hash: string }

export const textToken = ({ file, transform, hash }: TextToken) => `${OPEN}${file}:${transform}:${hash}${CLOSE}`

export const hasTextTokens = (text: string) => text.includes(OPEN)

export const withoutText = (text: string) => text.replaceAll(TOKEN, '').trim()

/** Null where it names a source's words by token, which a browser never holds. */
export const ownWords = (text: string) => (hasTextTokens(text) ? null : text)

/** Headings and labels such as `**When:**` that only framed the removed tokens say nothing alone, so they go too. */
export function publishedFacts(text: string) {
  const facts = withoutText(text)
  return hasTextTokens(text) && facts.split('\n').every((line) => FRAME_LINE.test(line)) ? '' : facts
}

const FRAME_LINE = /^\s*(?:#{1,6}\s.*|\*{1,3}[^*\n]+(?::\*{1,3}|\*{1,3}:))?\s*$/

/** For answers that go to agents and other programs. */
export function withoutTexts<T>(value: T): T {
  if (typeof value === 'string') return (hasTextTokens(value) ? publishedFacts(value) : value) as T
  if (Array.isArray(value)) return value.map(withoutTexts) as T
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutTexts(entry)])) as T
  return value
}

/** As `withoutTexts`, but keeps each record's `ruleSummary`, VS Data's own summary. */
export function withRuleSummaries<T>(value: T): T {
  if (typeof value === 'string') return withoutTexts(value)
  if (Array.isArray(value)) return value.map(withRuleSummaries) as T
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  // A null `ruleSummary` marks a record whose summary was looked for and none applies; it publishes as none.
  const { ruleSummary, ...record } = value as Record<string, unknown>
  const published = Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, withRuleSummaries(entry)]))
  return (ruleSummary ? { ...published, ruleSummary } : published) as T
}

/** The strings a token can name. */
export function sourceStrings(parsed: unknown): Set<string> {
  const found = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') found.add(value)
    else if (Array.isArray(value)) for (const entry of value) visit(entry)
    else if (value && typeof value === 'object') for (const entry of Object.values(value)) visit(entry)
  }
  visit(parsed)
  return found
}

/**
 * The tokens that once stood in for a source's rules text, which a battle or an alert saved before the catalogue came
 * from VS Data alone can still hold.
 *
 * A token names the source file a string came from, how it was shown, and the SHA-256 of the exact string that file
 * held. No source file is read any more, so a token never becomes words again: it is matched to a recorded fact by its
 * hash (`textKey`), or dropped.
 */
/**
 * How a string is shown, applied to the whole source string a token names: `item3` is the
 * fourth bullet of a source's own HTML list, `rest` what that list leaves around it,
 * `para2` the third paragraph of a catalogue text another source quotes only in part.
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

/** A text's words where it names no source's words by token, else null: a browser never holds a token's words. */
export const ownWords = (text: string) => (hasTextTokens(text) ? null : text)

export function textTokensIn(text: string): TextToken[] {
  return [...text.matchAll(TOKEN)].map(([, file, transform, hash]) => ({ file: file!, transform: transform as TextTransform, hash: hash! }))
}

/**
 * The text with every token swapped for what `lookup` finds, or for `missing` where it
 * finds nothing — the reader has not loaded that file, or the file holds no such string.
 */
export function resolvedText(text: string, lookup: (token: TextToken) => string | null, missing: (token: TextToken) => string) {
  if (!hasTextTokens(text)) return text
  return text.replaceAll(TOKEN, (_, file: string, transform: TextTransform, hash: string) => {
    const token = { file, transform, hash }
    return lookup(token) ?? missing(token)
  })
}

/** A token's identity without its file: one string copied into two files is one text, wherever it is read from. */
export const textKey = (token: Pick<TextToken, 'transform' | 'hash'>) => `${token.transform}:${token.hash}`

/** The text with every token removed, for surfaces that publish facts only. */
export const withoutText = (text: string) =>
  resolvedText(
    text,
    () => null,
    () => '',
  ).trim()

/**
 * The text with every token removed, for agents and reference pages that cannot load the words:
 * headings and labels such as `**When:**` that only framed them say nothing alone, so they go too.
 */
export function publishedFacts(text: string) {
  const facts = withoutText(text)
  return hasTextTokens(text) && facts.split('\n').every((line) => FRAME_LINE.test(line)) ? '' : facts
}

const FRAME_LINE = /^\s*(?:#{1,6}\s.*|\*{1,3}[^*\n]+(?::\*{1,3}|\*{1,3}:))?\s*$/

/** A value with every token removed from every string in it, for answers that go to agents and other programs. */
export function withoutTexts<T>(value: T): T {
  if (typeof value === 'string') return (hasTextTokens(value) ? publishedFacts(value) : value) as T
  if (Array.isArray(value)) return value.map(withoutTexts) as T
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutTexts(entry)])) as T
  return value
}

/**
 * A value with every token removed, as `withoutTexts` does, keeping each record's `ruleSummary`, VS Data's summary of the
 * rule, where it has one. Agents and other programs never get the words.
 */
export function withRuleSummaries<T>(value: T): T {
  if (typeof value === 'string') return withoutTexts(value)
  if (Array.isArray(value)) return value.map(withRuleSummaries) as T
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  // A null `ruleSummary` marks a record whose summary was looked for and none applies; it publishes as none.
  const { ruleSummary, ...record } = value as Record<string, unknown>
  const published = Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, withRuleSummaries(entry)]))
  return (ruleSummary ? { ...published, ruleSummary } : published) as T
}

/** Every string a parsed source file holds, the strings a token can name. */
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

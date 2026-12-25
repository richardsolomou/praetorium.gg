import fs from 'node:fs'
import path from 'node:path'
import { sourceStrings } from '../../src/core/sourceText'

export const normal = (text: string) =>
  text
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>^■]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()

/** No space parts the words: a sentence has a full stop or is longer than any name, which runs to fewer than 30 characters. */
const unspacedSentence = (words: string) =>
  /[。．｡]/.test(words) || (words.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/gu)?.length ?? 0) > 40

/** Whether a text reads as a sentence: a name in any alphabet has fewer uncapitalized words, or letters with no case, as Korean's. */
export const sentence = (words: string) =>
  unspacedSentence(words) ||
  (words.length >= 60 && /[.!?]/.test(words) && words.split(' ').filter((word) => /^[\p{Ll}\p{Lo}]/u.test(word)).length >= 6)

/** Consecutive words that tell a text apart: shorter runs are common English, and a longer one would miss a short sentence. */
const RUN = 6

/** A text's runs of `RUN` words, whatever its markup, case and punctuation; one of fewer words is a single run. */
function runsOf(text: string) {
  // A link is its label: where it leads is not part of what the text says.
  const words = text
    .replace(/\]\([^)]*\)/g, ' ')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
  if (!words) return []
  return Array.from({ length: Math.max(1, words.length - RUN + 1) }, (_, at) => words.slice(at, at + RUN).join(' '))
}

/**
 * VS Data checks its wording against the official text before publishing. A page splits a summary at its links, so a text is
 * compared by its runs of words.
 */
export function vsDataWording(root: string) {
  const held = new Set<string>()
  const folder = path.join(root, 'summaries')
  for (const file of fs.readdirSync(folder))
    for (const text of sourceStrings(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'))))
      for (const run of runsOf(text)) held.add(run)
  return (text: string) => runsOf(text).every((run) => held.has(run))
}

/** Attribution credits a source rather than quoting it, so it is not read. */
export function stringsIn(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') {
    found.push(value, ...value.split('\n'))
    try {
      if (value.startsWith('{') || value.startsWith('[')) stringsIn(JSON.parse(value), found)
    } catch {
      // Not JSON, so the string and its lines are all it holds.
    }
  } else if (Array.isArray(value)) for (const entry of value) stringsIn(entry, found)
  else if (value && typeof value === 'object')
    for (const [key, entry] of Object.entries(value)) if (key !== 'attribution') stringsIn(entry, found)
  return found
}

/** Reads JSON held as text too. */
function textsUnder(keys: ReadonlySet<string>, value: unknown, read: (entry: unknown) => string[], found = new Set<string>()): Set<string> {
  if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('[')))
    try {
      textsUnder(keys, JSON.parse(value), read, found)
    } catch {
      // Not JSON, so it holds no key.
    }
  else if (Array.isArray(value)) for (const entry of value) textsUnder(keys, entry, read, found)
  else if (value && typeof value === 'object')
    for (const [key, entry] of Object.entries(value)) {
      const texts = keys.has(key) ? read(entry) : []
      for (const text of texts) found.add(normal(text))
      if (!texts.length) textsUnder(keys, entry, read, found)
    }
  return found
}

const NAMES = new Set(['name', 'title'])
/**
 * Praetorium publishes names even where one reads like a sentence, but an object held as a `name` can hold rules words beside
 * it.
 */
export const namesIn = (value: unknown) => textsUnder(NAMES, value, (entry) => (typeof entry === 'string' ? stringsIn(entry) : []))

const COMPOSED = new Set(['wargearOptions', 'loadout', 'transport', 'baseSizes'])
/** Worded from VS Data's typed records (`vsDataUnitLines.ts`), so no release holds them. */
export const composedIn = (value: unknown) => textsUnder(COMPOSED, value, (entry) => stringsIn(entry))

/** Praetorium's own lines never use this wording. */
export const OFFICIAL_DATASHEET_WORDING = /\b(?:equipped with|be replaced|replaced with|transport capacity|this (?:model|unit))\b/i

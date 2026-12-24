import fs from 'node:fs'
import path from 'node:path'
import { sourceStrings } from '../../src/core/sourceText'

/** Words as compared: markup and spacing never hide a sentence that came from a source file. */
export const normal = (text: string) =>
  text
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>^■]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * A Chinese or Japanese sentence, whose words no space parts: one with a full stop, or one longer than any name, as the
 * longest the community files give runs to fewer than 30 characters.
 */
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
 * Whether VS Data wrote a text: every run of words in it is in the snapshot's pinned releases (`summaries/`), whose wording
 * VS Data checks against the official text before it publishes. A page prints a summary in pieces, split at its links, so
 * a text is compared by its runs of words rather than whole.
 */
export function vsDataWording(root: string) {
  const held = new Set<string>()
  const folder = path.join(root, 'summaries')
  for (const file of fs.readdirSync(folder))
    for (const text of sourceStrings(JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'))))
      for (const run of runsOf(text)) held.add(run)
  return (text: string) => runsOf(text).every((run) => held.has(run))
}

/**
 * Each string in a value, and each line of it, as an answer could leak a source sentence
 * through either. Attribution credits a source rather than quoting it, so it is not read.
 */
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

/** What `read` finds in each value held under one of these keys, however deep, in JSON held as text too. */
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
 * The names and titles an answer gives, which Praetorium publishes even where one reads like a sentence. Only the text
 * itself is one: an object held as a `name` can hold rules words beside it.
 */
export const namesIn = (value: unknown) => textsUnder(NAMES, value, (entry) => (typeof entry === 'string' ? stringsIn(entry) : []))

const COMPOSED = new Set(['wargearOptions', 'loadout', 'transport', 'baseSizes'])
/** The datasheet lines Praetorium words itself from VS Data's typed records, as `vsDataUnitLines.ts` does, so no release holds them. */
export const composedIn = (value: unknown) => textsUnder(COMPOSED, value, (entry) => stringsIn(entry))

/** How official datasheets word wargear, loadouts and transports, which Praetorium's own lines never do. */
export const OFFICIAL_DATASHEET_WORDING = /\b(?:equipped with|be replaced|replaced with|transport capacity|this (?:model|unit))\b/i

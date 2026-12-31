import type { PrintedTransport } from './transport'

/*
 * The only reader of a transport rule's own words, kept for battles whose log froze a transport's rule as text (`transportRule`) with no
 * `transportCapacity`: every one fielded from 2026-09-28 to 2026-10-17, and later ones whose text the reader of the time could not read,
 * until rules text became a token on 2026-11-13, which this reader reads as nothing. Since 2026-11-30 a log freezes VS Data's capacity
 * (`unitBattleDetailsIn`, `vsTransport`), which `battleUnits` reads first, and no current details carry a transport's text. Once no stored battle holds a transport with text and
 * no capacity, this module can go.
 */

type Pool = PrintedTransport['main']

const PHRASE = String.raw`((?:(?!\bmodels?\b)[^,()])+?)`
const CAPACITY = new RegExp(
  String.raw`^This model has a transport capacity of (\d+) ${PHRASE} models?` +
    String.raw`(?: \(excluding ([^()]+?) models?\))?` +
    String.raw`(?: and (\d+) ${PHRASE} models?)?` +
    String.raw`(?:, or (\d+) ${PHRASE} models? with a Wounds characteristic of (\d+) or less)?\.$`,
  'i',
)
const UNIT_CAPACITY = /^This model has a transport capacity of (\d+) ((?:(?!\b(?:models?|units?)\b)[^,()])+?) units?\.$/i
const FROM_UNITS = /^This model has a transport capacity of (\d+) models from the following units: ([^.]+)\.?$/i
const CONDITIONAL = new RegExp(
  String.raw`^If this model is equipped with (?:a |an |the )?([^,]+), it has a transport capacity of (\d+) ${PHRASE} models?(?: instead)?\.$`,
  'i',
)
const EXTRA = new RegExp(String.raw`^And (\d+) ${PHRASE} models?\.$`, 'i')
const ALTERNATIVE = new RegExp(String.raw`^Or ${PHRASE} models?\.$`, 'i')
const SPACE =
  /^Each (?:([^.]+?) )?models? (?:with a Wounds characteristic of more than (\d+) )?takes? (?:up )?the space of (\d+) models\.$/i
const CANNOT = /^It cannot transport (.+)\.$/i
const CANNOT_FLY = /^This model cannot transport models that can FLY\.$/i
const EXCLUDED_PIECE = /^(?:the )?(.+?)(?: models?)?(?: \(excluding ([^()]+?) models?\))?$/i
// Sentences about splitting a unit before it embarks say nothing about what fits.
const SETUP = /\bsplit|Declare Battle Formations|One of these units must start/i
// A keyword list that names a condition rather than keywords cannot be checked by keyword.
const UNCHECKABLE = /\b(?:models?|with|that|characteristic)\b/i

const list = (printed: string) => printed.replaceAll('/', ', ')

/** Null when any sentence says something the checks cannot hold it to: a rule they only partly understand is not enforced partly. */
export function printedTransport(printed: string | undefined): PrintedTransport | null {
  if (!printed) return null
  let main: Pool | null = null
  let instead: Pool | null = null
  const conditions: (Pool & { wargear: string })[] = []
  const pools: Pool[] = []
  const alternatives: string[] = []
  const excluded: PrintedTransport['excluded'] = []
  const space: PrintedTransport['space'] = []
  for (const sentence of printed
    .replaceAll('**', '')
    .split(/(?<=\.)\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    let match: RegExpExecArray | null
    if (!main && (match = CAPACITY.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]! }
      if (match[3]) excluded.push({ keywords: list(match[3]) })
      if (match[4]) pools.push({ capacity: Number(match[4]), carries: match[5]! })
      if (match[6]) instead = { capacity: Number(match[6]), carries: match[7]!, maxWounds: Number(match[8]) }
    } else if (!main && (match = UNIT_CAPACITY.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]!, units: true }
    } else if (!main && (match = FROM_UNITS.exec(sentence))) {
      main = { capacity: Number(match[1]), carries: match[2]! }
    } else if ((match = CONDITIONAL.exec(sentence))) {
      conditions.push({ wargear: match[1]!, capacity: Number(match[2]), carries: match[3]! })
    } else if ((match = EXTRA.exec(sentence))) {
      pools.push({ capacity: Number(match[1]), carries: match[2]! })
    } else if ((match = ALTERNATIVE.exec(sentence))) {
      alternatives.push(match[1]!)
    } else if ((match = SPACE.exec(sentence)) && !(match[1] && UNCHECKABLE.test(match[1]))) {
      space.push({
        ...(match[1] ? { keywords: list(match[1]) } : {}),
        ...(match[2] ? { moreWoundsThan: Number(match[2]) } : {}),
        size: Number(match[3]),
      })
    } else if (CANNOT_FLY.test(sentence)) {
      excluded.push({ keywords: 'Fly' })
    } else if ((match = CANNOT.exec(sentence))) {
      for (const piece of match[1]!.split(/\s+or\s+(?![^()]*\))/i)) {
        const named = EXCLUDED_PIECE.exec(piece)
        if (!named || UNCHECKABLE.test(named[1]!)) return null
        excluded.push({ keywords: list(named[1]!), ...(named[2] ? { except: list(named[2]) } : {}) })
      }
    } else if (!SETUP.test(sentence)) {
      return null
    }
  }
  return main ? { main, instead, conditions, pools, alternatives, excluded, space } : null
}

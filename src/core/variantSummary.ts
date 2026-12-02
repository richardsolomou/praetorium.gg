import { countLabel } from './text'

export type ChangeTone = 'added' | 'removed' | 'changed'

/**
 * One part of a variant's summary: a setup change, which names no units, or a datasheet's units added, removed or changed,
 * with how many. `said` is the part in full words where its shown text leaves a word to its colour.
 */
export type SummaryPart = { tone: ChangeTone; text: string; said?: string; units?: number }

/** Up to this many unit parts are named; a variant that changes more of them is counted, so its summary fits one line. */
export const NAMED_UNIT_PARTS = 3

/**
 * A variant's summary as its row shows it: every part named, or, once more than `NAMED_UNIT_PARTS` parts name units, its
 * setup changes still named and its units counted, such as "+3 units · −6 units · 1 changed". The Variants panel and the
 * library's variant rows both read it, so they count alike. Parts named in full come back as they were given.
 */
export function shownSummary(parts: readonly SummaryPart[]): readonly SummaryPart[] {
  const unitParts = parts.filter((part) => part.units)
  if (unitParts.length <= NAMED_UNIT_PARTS) return parts
  const units = (tone: ChangeTone) => unitParts.reduce((sum, part) => sum + (part.tone === tone ? part.units! : 0), 0)
  const added = units('added')
  const removed = units('removed')
  const changed = units('changed')
  return [
    ...parts.filter((part) => !part.units),
    ...(added ? [{ tone: 'added' as const, text: `+${countLabel(added, 'unit')}` }] : []),
    ...(removed ? [{ tone: 'removed' as const, text: `−${countLabel(removed, 'unit')}` }] : []),
    ...(changed ? [{ tone: 'changed' as const, text: `${changed} changed` }] : []),
  ]
}

/** The summary in words, each part as it is said, for hover text and assistive technology. */
export const summaryWords = (parts: readonly SummaryPart[]) => parts.map((part) => part.said ?? part.text).join(' · ')

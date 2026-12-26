import { countLabel } from './text'

export type ChangeTone = 'added' | 'removed' | 'changed'

/**
 * `said` is the part in full words where its shown text leaves a word to its colour, and `detail` what keyboard focus shows
 * of a part that sums up several changes; a setup change names no `units`.
 */
export type SummaryPart = { tone: ChangeTone; text: string; said?: string; detail?: string; units?: number; datasheet?: string }

/**
 * Beyond this many changed datasheets a variant is counted, so its summary fits one line; a datasheet counts once per way
 * it changed, so the library and the Variants panel count alike.
 */
export const NAMED_UNIT_PARTS = 3

/**
 * Past `NAMED_UNIT_PARTS`, setup changes stay named and units are counted, such as "+3 units · −6 units · 1 changed"; parts
 * named in full come back as given.
 */
export function shownSummary(parts: readonly SummaryPart[]): readonly SummaryPart[] {
  const unitParts = parts.filter((part) => part.units)
  const named = new Set(unitParts.map((part) => `${part.tone}:${part.datasheet ?? part.text}`))
  if (named.size <= NAMED_UNIT_PARTS) return parts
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

/** For hover text and assistive technology. */
export const summaryWords = (parts: readonly SummaryPart[]) => parts.map((part) => part.said ?? part.text).join(' · ')

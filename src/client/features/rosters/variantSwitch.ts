import type { PickerFilter } from './builder/Picker'

/** What the editor carries to another list of its group opened from the Variants panel. */
export type KeptAcrossSwitch = {
  /** The list being opened, the only one that takes it up. */
  target: string
  scrollTop: number
  query: string
  filters: readonly PickerFilter[]
  at: number
}

/** Long enough for the opened list to load and mount; a list reached later, or any other way, starts as it always does. */
const KEPT_FOR_MS = 10_000

let kept: KeptAcrossSwitch | null = null

/** Remembers the roster's scroll and the picker's search and filters as the editor opens `target` from the Variants panel. */
export function keepAcrossSwitch(entry: KeptAcrossSwitch) {
  kept = entry
}

/**
 * What the list that opened `target` kept, if it did so moments ago. It is not cleared on reading, so a mount React repeats
 * reads it again rather than starting fresh.
 */
export function keptAcrossSwitch(target: string | undefined, now = Date.now()) {
  return kept && target && kept.target === target && now - kept.at < KEPT_FOR_MS ? kept : null
}

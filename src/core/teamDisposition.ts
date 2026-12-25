import type { Roster } from './battle'

/** A snapshot from before the offered list holds only its chosen card. */
function offeredDispositions(roster: Roster | null | undefined): string[] {
  const built = roster?.built
  if (!built) return []
  return built.dispositions ?? (built.disposition ? [built.disposition] : [])
}

/**
 * Every card its armies' detachments offer, allies from either list's; a lone list sealed for an event plays the card it
 * was sealed with, chosen before the reveal.
 */
export function teamDispositionChoices(rosters: readonly (Roster | null | undefined)[], sealed = false): string[] {
  if (sealed && rosters.length < 2) return rosters[0]?.built?.disposition ? [rosters[0].built.disposition] : []
  return [...new Set(rosters.flatMap(offeredDispositions))]
}

/** Its valid pick, else the one card it could play or its lists already name; null while the side still owes a choice. */
export function teamDisposition(rosters: readonly (Roster | null | undefined)[], picked: string | null, sealed = false): string | null {
  const choices = teamDispositionChoices(rosters, sealed)
  if (picked && choices.includes(picked)) return picked
  if (choices.length === 1) return choices[0]!
  const chosen = new Set(rosters.flatMap((roster) => (roster?.built?.disposition ? [roster.built.disposition] : [])))
  return chosen.size === 1 ? [...chosen][0]! : null
}

import type { KeyedPick } from '../rosterPicks'

/** A unit taken off the list, with what putting it back needs to know. */
export type RemovedUnit = {
  pick: KeyedPick
  /** The keys of the units above it, nearest first, so it returns to its place even once others have come or gone. */
  above: readonly number[]
  /** The units removing it left standing alone. */
  joined: readonly number[]
  aboard: readonly number[]
}

export function removedUnit(picks: readonly KeyedPick[], index: number): RemovedUnit | null {
  const pick = picks[index]
  if (!pick) return null
  const keysOf = (among: readonly KeyedPick[]) => among.map(({ key }) => key)
  return {
    pick,
    above: keysOf(picks.slice(0, index)).toReversed(),
    joined: keysOf(picks.filter(({ attachedTo }) => attachedTo === pick.key)),
    aboard: keysOf(picks.filter(({ embarkedIn }) => embarkedIn === pick.key)),
  }
}

/**
 * The list with a removed unit back in its place, joined and carried as it was. Links the player has since changed stay as
 * they are now, and one to a unit that has gone too is dropped.
 */
export function withRemovedUnit(current: readonly KeyedPick[], { pick, above, joined, aboard }: RemovedUnit): KeyedPick[] {
  if (current.some(({ key }) => key === pick.key)) return [...current]
  const stands = (key: number | undefined) => key !== undefined && current.some((candidate) => candidate.key === key)
  const { attachedTo, embarkedIn, ...rest } = pick
  const returned: KeyedPick = {
    ...rest,
    ...(stands(attachedTo) ? { attachedTo } : {}),
    ...(stands(embarkedIn) ? { embarkedIn } : {}),
  }
  const relinked = current.map((candidate): KeyedPick => {
    const free = candidate.attachedTo === undefined && candidate.embarkedIn === undefined
    if (free && joined.includes(candidate.key)) return { ...candidate, attachedTo: pick.key }
    if (free && aboard.includes(candidate.key)) return { ...candidate, embarkedIn: pick.key }
    return candidate
  })
  const neighbour = above.find(stands)
  const at = neighbour === undefined ? 0 : relinked.findIndex(({ key }) => key === neighbour) + 1
  return [...relinked.slice(0, at), returned, ...relinked.slice(at)]
}

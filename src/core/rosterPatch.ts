/** Picks reference each other by position: a leader or support unit by `attachedTo`, a passenger by `embarkedIn`. */
type Positioned = { attachedTo?: number; embarkedIn?: number }

/**
 * A change to a list's picks in one step. `remove` and `replace` name entries from 1, as `check_roster` and
 * `grade_roster` number them. A pick's `attachedTo` and `embarkedIn` index the list's picks followed by the added
 * ones, as they stand before anything is removed.
 */
export type RosterPatch<T> = {
  remove?: readonly number[]
  replace?: readonly { entry: number; pick: T }[]
  add?: readonly T[]
}

/**
 * The picks with the patch applied and every `attachedTo` and `embarkedIn` renumbered once removed entries close up,
 * or why the patch can't apply: an entry the list doesn't have, one entry changed twice, or a pick left pointing at
 * an entry the patch removes.
 */
export function patchedPicks<T extends Positioned>(picks: readonly T[], patch: RosterPatch<T>): { picks: T[] } | { refused: string } {
  const { remove = [], replace = [], add = [] } = patch
  const entries = [...remove, ...replace.map((swap) => swap.entry)]
  const outside = entries.find((entry) => entry > picks.length)
  if (outside !== undefined) return { refused: `Entry ${outside} is not in the roster, which has ${picks.length} entries.` }
  const twice = entries.find((entry, at) => entries.indexOf(entry) !== at)
  if (twice !== undefined) return { refused: `The patch changes entry ${twice} more than once.` }

  const replaced = new Map(replace.map((swap) => [swap.entry - 1, swap.pick]))
  const combined = [...picks.map((pick, at) => replaced.get(at) ?? pick), ...add]
  const removed = new Set(remove.map((entry) => entry - 1))
  const named = (at: number) => (at < picks.length ? `entry ${at + 1}` : `added pick ${at - picks.length + 1}`)
  const positions = new Map<number, number>()
  for (const at of combined.keys()) if (!removed.has(at)) positions.set(at, positions.size)

  const renumbered: T[] = []
  for (const [at, pick] of combined.entries()) {
    if (removed.has(at)) continue
    const moved: T = { ...pick }
    for (const [field, verb] of [
      ['attachedTo', 'joins'],
      ['embarkedIn', 'starts embarked in'],
    ] as const) {
      const target = pick[field]
      if (target === undefined) continue
      const position = positions.get(target)
      if (position === undefined) {
        const what = target < combined.length ? `${named(target)}, which the patch removes` : `position ${target}, past the patched roster`
        const name = named(at)
        return { refused: `${name[0]!.toUpperCase()}${name.slice(1)} ${verb} ${what}; remove it too, or change its ${field}.` }
      }
      ;(moved as Positioned)[field] = position
    }
    renumbered.push(moved)
  }
  return { picks: renumbered }
}

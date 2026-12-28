type Member = { id: string; createdAt: number; madeFrom?: string | null }

const older = (one: Member, other: Member) => one.createdAt - other.createdAt || (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)

/**
 * The lists as families: each list made from another of them follows it, oldest first and depth first, and a family sits
 * where the first of its lists falls in `rosters`' order. A list whose made-from list isn't among `rosters` (archived,
 * filtered out, another player's or deleted) heads a family of its own.
 *
 * Two lists can name each other: a base copied from a list that later joined its variants was made a list of its own with
 * that variant named as its source. The oldest list of such a loop heads it.
 */
export function madeFromFamilies<T extends Member>(rosters: readonly T[]) {
  const byId = new Map(rosters.map((roster) => [roster.id, roster]))
  const parents = new Map<string, T>()
  for (const roster of rosters) {
    const parent = roster.madeFrom && roster.madeFrom !== roster.id ? byId.get(roster.madeFrom) : undefined
    if (parent) parents.set(roster.id, parent)
  }
  for (const roster of rosters) {
    const path: T[] = []
    let at: T | undefined = roster
    while (at && !path.includes(at)) {
      path.push(at)
      at = parents.get(at.id)
    }
    if (at) parents.delete(path.slice(path.indexOf(at)).toSorted(older)[0]!.id)
  }
  const children = new Map<string, T[]>()
  for (const [id, parent] of parents) children.set(parent.id, [...(children.get(parent.id) ?? []), byId.get(id)!])
  const descendants = (roster: T): T[] => (children.get(roster.id) ?? []).toSorted(older).flatMap((child) => [child, ...descendants(child)])
  const rootOf = (roster: T) => {
    let at = roster
    for (let parent = parents.get(at.id); parent; parent = parents.get(at.id)) at = parent
    return at
  }
  const placed = new Set<string>()
  const ordered: { roster: T; root: T }[] = []
  for (const roster of rosters) {
    const root = rootOf(roster)
    if (placed.has(root.id)) continue
    placed.add(root.id)
    ordered.push({ roster: root, root }, ...descendants(root).map((member) => ({ roster: member, root })))
  }
  return { ordered, rootOf, parentOf: (roster: T) => parents.get(roster.id), sizeOf: (root: T) => 1 + descendants(root).length }
}

import { groupBy } from './collections'

/** How many of the lists take each thing, most first and then by name: a list counts once, however many copies it takes. */
export function takenBy<List, Taken extends { id: string; name: string }>(
  lists: readonly List[],
  takenIn: (list: List) => readonly Taken[],
): { id: string; lists: number; taken: Taken; by: List[] }[] {
  const taking = lists.flatMap((list) =>
    [...new Map(takenIn(list).map((taken) => [taken.id, taken])).values()].map((taken) => ({ list, taken })),
  )
  return [...groupBy(taking, ({ taken }) => taken.id)]
    .map(([id, found]) => ({ id, lists: found.length, taken: found[0]!.taken, by: found.map(({ list }) => list) }))
    .toSorted((left, right) => right.lists - left.lists || left.taken.name.localeCompare(right.taken.name))
}

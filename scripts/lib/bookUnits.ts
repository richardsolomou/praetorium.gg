/** Names as printed, compared by their letters and digits alone: the sources differ in case, spacing, hyphens and commas. */
export const sameName = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

type Named = { id: string; name: string }

/**
 * The unit a datasheet is in a book of `book.faction` that reaches it from another faction's catalogue, where VS Data
 * gives the book's faction a unit of its own by that name: the one such unit among `units` named as `unit` is. The
 * Deathwatch book links Watch Master from Agents of the Imperium, whose BSData ID VS Data aliases to the Agents unit; in
 * that book it is the Deathwatch Watch Master. A datasheet of the book's own or parent faction, one its faction has no
 * unit of, or one whose unit is a Legends or Crucible unit, as the Agents' Legends Indomitor Kill Team, whose profile is
 * not the current Deathwatch datasheet's, is no other unit.
 */
export function ownUnitInBook(
  book: { faction: string; parent?: string },
  unit: Named & { legends?: boolean; crucible?: boolean },
  units: readonly Named[],
): string | undefined {
  if (unit.legends || unit.crucible || [book.faction, book.parent].includes(unit.id.split('.')[0])) return undefined
  const name = sameName(unit.name)
  const own = units.filter((candidate) => candidate.id.split('.')[0] === book.faction && sameName(candidate.name) === name)
  return own.length === 1 ? own[0]!.id : undefined
}

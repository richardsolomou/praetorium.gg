/**
 * The unit a datasheet is in a book of `book.faction` that reaches it from another faction's catalogue, where VS Data
 * gives the book's faction a unit of its own by that name: the one such unit among `sameNamed` (the active units named
 * as `unit` is). The Deathwatch book links Watch Master from Agents of the Imperium, whose BSData ID VS Data aliases to
 * the Agents unit; in that book it is the Deathwatch Watch Master. A datasheet of the book's own or parent faction, one
 * its faction has no unit of, or one whose unit is a Legends unit, as the Agents' Legends Indomitor Kill Team, whose
 * profile is not the current Deathwatch datasheet's, is no other unit.
 */
export function ownUnitInBook(
  book: { faction: string; parent?: string },
  unit: { id: string; legends?: boolean },
  sameNamed: readonly string[],
): string | undefined {
  if (unit.legends || [book.faction, book.parent].includes(unit.id.split('.')[0])) return undefined
  const own = sameNamed.filter((candidate) => candidate.split('.')[0] === book.faction)
  return own.length === 1 ? own[0] : undefined
}

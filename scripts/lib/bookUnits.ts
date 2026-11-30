/**
 * The unit a datasheet is in a book of `book.faction` that reaches it from another faction's catalogue, where VS Data
 * gives the book's faction a unit of its own by that name: the one such unit among `sameNamed` (the active units named
 * as `unit` is). The Deathwatch book links Watch Master from Agents of the Imperium, whose BSData ID VS Data aliases to
 * the Agents unit; in that book it is the Deathwatch Watch Master. A datasheet of the book's own or parent faction, or
 * one its faction has no unit of, is no other unit.
 */
export function ownUnitInBook(book: { faction: string; parent?: string }, unit: string, sameNamed: readonly string[]): string | undefined {
  if ([book.faction, book.parent].includes(unit.split('.')[0])) return undefined
  const own = sameNamed.filter((candidate) => candidate.split('.')[0] === book.faction)
  return own.length === 1 ? own[0] : undefined
}

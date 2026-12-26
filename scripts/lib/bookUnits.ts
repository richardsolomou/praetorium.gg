/** The sources differ in case, spacing, hyphens and commas. */
export const sameName = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

type Named = { id: string; name: string }

/**
 * A book can link a datasheet from another faction whose ID VS Data aliases to that faction's unit: the Deathwatch book's Watch
 * Master comes from Agents of the Imperium but is the Deathwatch one. Legends and Crucible units never stand in, as the Agents'
 * Legends Indomitor Kill Team has another profile than Deathwatch's.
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

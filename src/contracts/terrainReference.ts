export const TERRAIN_GEOMETRY_VERSION = 10
export const PREVIOUS_TERRAIN_GEOMETRY_VERSION = 9

export const terrainReferenceKey = (matchupIds: readonly string[], version = TERRAIN_GEOMETRY_VERSION) =>
  ['terrain-references', version, ...matchupIds] as const

export const terrainMatchupIds = (dispositions: readonly string[]) => {
  if (dispositions.length !== 2) return []
  const [first, second] = dispositions
  return [...new Set([`${first}-vs-${second}`, `${second}-vs-${first}`])].toSorted()
}

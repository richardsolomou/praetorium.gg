import type { Point, TerrainGeometry } from '../contracts/terrain'

export type BattlefieldObjective = { key: string; position: Point; central?: boolean }

export function objectiveTerrainMarkers(geometry: TerrainGeometry): BattlefieldObjective[] {
  const objectives = geometry.areas.flatMap((area) => (area.objective ? [{ id: area.id, ...area.objective }] : []))
  return objectives.flatMap((objective, index) => {
    if (!objective.group) {
      const { id: key, position, central } = objective
      return [{ key, position, ...(central === undefined ? {} : { central }) }]
    }
    if (objectives.findIndex((candidate) => candidate.group === objective.group) !== index) return []
    const group = objectives.filter((candidate) => candidate.group === objective.group)
    const central = group.every((candidate) => candidate.central === objective.central) ? objective.central : undefined
    return [
      {
        key: `group-${objective.group}`,
        ...(central === undefined ? {} : { central }),
        position: {
          x: group.reduce((total, candidate) => total + candidate.position.x, 0) / group.length,
          y: group.reduce((total, candidate) => total + candidate.position.y, 0) / group.length,
        },
      },
    ]
  })
}

export function pointInPolygon(point: { x: number; y: number }, polygon: readonly { x: number; y: number }[]) {
  if (polygon.length < 3) return false
  let inside = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index]!
    const previousPoint = polygon[previous]!
    const crosses =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x < ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) / (previousPoint.y - currentPoint.y) + currentPoint.x
    if (crosses) inside = !inside
  }
  return inside
}

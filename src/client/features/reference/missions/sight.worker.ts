import '../../../polyfills'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import { deploymentSight, type SightInput } from '../../../../core/deploymentSight'
import { denseWalls, sightAreas } from './deploymentPlanner'

/** The layout to work sight out on, sent once, then each set of viewers to work it out for. */
export type SightRequest = { geometry: TerrainGeometry } | { viewers: SightInput['viewer'][]; board: SightInput['board'] }
/** The sight polygons of every viewer asked about, together what any of them sees, or null where working them out failed. */
export type SightAnswer = Point[][] | null

let layout: { areasFor: ReturnType<typeof sightAreas>; walls: Point[][] } | null = null

self.onmessage = (event: MessageEvent<SightRequest>) => {
  const { data } = event
  if ('geometry' in data) {
    layout = { areasFor: sightAreas(data.geometry), walls: denseWalls(data.geometry) }
    return
  }
  try {
    const { viewers, board } = data
    self.postMessage(
      viewers.flatMap((viewer) =>
        deploymentSight({ board, areas: layout!.areasFor(viewer), walls: layout!.walls, viewer }),
      ) satisfies SightAnswer,
    )
  } catch {
    self.postMessage(null satisfies SightAnswer)
  }
}

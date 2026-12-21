import '../../../polyfills'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import { deploymentSight, type SightInput } from '../../../../core/deploymentSight'
import { denseWalls, sightAreas } from './deploymentPlanModel'

/** One model to work sight out for: its place in the selection's models, and its base. */
export type SightViewer = { slot: number; viewer: SightInput['viewer'] }
/**
 * The layout to work sight out on, sent once, then each set of models to work it out for. A newer set replaces what is
 * left of the one before it.
 */
export type SightRequest = { geometry: TerrainGeometry } | { ask: number; viewers: SightViewer[]; board: SightInput['board'] }
/**
 * Word that a model is taken up, then its sight polygons once done, or null where working them out failed. A model taken
 * up is always finished, whatever newer request comes in meanwhile.
 */
export type SightAnswer = { ask: number; slot: number } | { ask: number; slot: number; polygons: Point[][] | null }

let layout: { areasFor: ReturnType<typeof sightAreas>; walls: Point[][] } | null = null
let queue: { ask: number; viewers: SightViewer[]; board: SightInput['board'] } | null = null

// One model's sight takes a while on a slow device, so the worker works out one model, then lets in any newer request
// before the next. A message through this channel queues behind requests already posted to the worker.
const tick = new MessageChannel()
let ticking = false
tick.port1.onmessage = () => {
  ticking = false
  const ask = queue
  const next = ask?.viewers.shift()
  if (!ask || !next) return
  self.postMessage({ ask: ask.ask, slot: next.slot } satisfies SightAnswer)
  let polygons: Point[][] | null
  try {
    polygons = deploymentSight({ board: ask.board, areas: layout!.areasFor(next.viewer), walls: layout!.walls, viewer: next.viewer })
  } catch {
    polygons = null
  }
  self.postMessage({ ask: ask.ask, slot: next.slot, polygons } satisfies SightAnswer)
  step()
}

function step() {
  if (ticking || !queue?.viewers.length) return
  ticking = true
  tick.port2.postMessage(null)
}

self.onmessage = (event: MessageEvent<SightRequest>) => {
  const { data } = event
  if ('geometry' in data) {
    layout = { areasFor: sightAreas(data.geometry), walls: denseWalls(data.geometry) }
    return
  }
  queue = { ask: data.ask, viewers: [...data.viewers], board: data.board }
  step()
}

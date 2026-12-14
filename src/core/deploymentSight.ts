/**
 * The ground a model on a deployment board can see, as a planning aid. Terrain footprints block sight: a ray enters a
 * footprint but stops where it first leaves that footprint's terrain area. The areas the viewer's centre stands in (or
 * on the edge of) never block, for any part of its base. Walls, roofs and heights are not modelled.
 *
 * Coordinates are inches on the landscape board, x right and y down.
 */
export type Point = { x: number; y: number }

export type SightInput = {
  board: { width: number; height: number }
  /** Each terrain area's footprints. */
  areas: Point[][][]
  viewer: { centre: Point; radius: { x: number; y: number } }
}

/** Points round the base's edge that sight starts from, besides its centre. */
const BASE_SAMPLES = 16
/** Evenly spaced rays per origin; corner rays make the shadow edges exact. */
const SWEEP_RAYS = 360
/** Radians either side of a corner, so a ray passes each side of it. */
const CORNER_OFFSET = 1e-4
/** How far either side of a ray a point must be inside a footprint for the ray to count as inside it. */
const NUDGE = 1e-6
/** Footprints of one area closer than this, in inches, still count as joined: their points are rounded to 0.001″. */
const JOIN = 0.01
const EPSILON = 1e-9

/** One polygon per sight origin; together they are the ground the viewer can see. */
export function deploymentSight({ board, areas, viewer }: SightInput): Point[][] {
  const blocking = areas.filter((footprints) => !footprints.some((footprint) => insideOrOn(viewer.centre, footprint)))
  return origins(viewer, board).map((origin) => sightFrom(origin, blocking, board))
}

function origins({ centre, radius }: SightInput['viewer'], board: SightInput['board']) {
  const edge = Array.from({ length: radius.x || radius.y ? BASE_SAMPLES : 0 }, (_, index) => {
    const angle = (index / BASE_SAMPLES) * Math.PI * 2
    return { x: centre.x + Math.cos(angle) * radius.x, y: centre.y + Math.sin(angle) * radius.y }
  })
  return [centre, ...edge].map(({ x, y }) => ({ x: clamp(x, 0, board.width), y: clamp(y, 0, board.height) }))
}

function sightFrom(origin: Point, areas: Point[][][], board: SightInput['board']) {
  const corners = [
    { x: 0, y: 0 },
    { x: board.width, y: 0 },
    { x: board.width, y: board.height },
    { x: 0, y: board.height },
    ...areas.flat(2),
  ].filter((corner) => Math.hypot(corner.x - origin.x, corner.y - origin.y) > EPSILON)
  const directions = [
    ...Array.from({ length: SWEEP_RAYS }, (_, index) => fromAngle((index / SWEEP_RAYS) * Math.PI * 2)),
    ...corners.flatMap((corner) => {
      const angle = Math.atan2(corner.y - origin.y, corner.x - origin.x)
      return [-CORNER_OFFSET, 0, CORNER_OFFSET].map((turn) => fromAngle(angle + turn))
    }),
  ].toSorted((one, two) => Math.atan2(one.y, one.x) - Math.atan2(two.y, two.x))
  return directions.map((direction) => {
    const limit = toBoardEdge(origin, direction, board)
    const reach = Math.min(limit, ...areas.map((footprints) => firstExit(origin, direction, footprints, limit)))
    return { x: origin.x + direction.x * reach, y: origin.y + direction.y * reach }
  })
}

/** Where the ray first leaves the area after entering it, or Infinity when it never enters. */
function firstExit(origin: Point, direction: Point, footprints: Point[][], limit: number) {
  const stops = [0, limit, ...footprints.flatMap((footprint) => crossings(origin, direction, footprint))]
    .filter((t) => t >= 0 && t <= limit)
    .toSorted((one, two) => one - two)
  let exit = Infinity
  for (let index = 0; index + 1 < stops.length; index++) {
    const [from, to] = [stops[index]!, stops[index + 1]!]
    if (to - from < EPSILON) continue
    const middle = { x: origin.x + direction.x * ((from + to) / 2), y: origin.y + direction.y * ((from + to) / 2) }
    if (covered(middle, direction, footprints)) exit = to
    else if (exit !== Infinity && to - from > JOIN) return exit
  }
  return exit
}

/** Distances along the ray where it meets a footprint's edges or corners. */
function crossings(origin: Point, direction: Point, footprint: Point[]) {
  const hits: number[] = []
  for (const [index, a] of footprint.entries()) {
    const b = footprint[(index + 1) % footprint.length]!
    const edge = { x: b.x - a.x, y: b.y - a.y }
    const offset = { x: a.x - origin.x, y: a.y - origin.y }
    const denominator = cross(direction, edge)
    if (Math.abs(cross(offset, direction)) < EPSILON) hits.push(offset.x * direction.x + offset.y * direction.y)
    if (Math.abs(denominator) < EPSILON) continue
    const along = cross(offset, direction) / denominator
    if (along >= -EPSILON && along <= 1 + EPSILON) hits.push(cross(offset, edge) / denominator)
  }
  return hits
}

/** Inside the area on both sides of the ray, so a ray along an outer edge only grazes it. */
function covered(point: Point, direction: Point, footprints: Point[][]) {
  const side = { x: -direction.y * NUDGE, y: direction.x * NUDGE }
  return [1, -1].every((sign) =>
    footprints.some((footprint) => inside({ x: point.x + side.x * sign, y: point.y + side.y * sign }, footprint)),
  )
}

function insideOrOn(point: Point, footprint: Point[]) {
  return inside(point, footprint) || footprint.some((a, index) => onSegment(point, a, footprint[(index + 1) % footprint.length]!))
}

function inside({ x, y }: Point, footprint: Point[]) {
  let within = false
  for (let index = 0, previous = footprint.length - 1; index < footprint.length; previous = index++) {
    const a = footprint[index]!
    const b = footprint[previous]!
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) within = !within
  }
  return within
}

function onSegment(point: Point, a: Point, b: Point) {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  const distance = Math.abs(cross({ x: b.x - a.x, y: b.y - a.y }, { x: point.x - a.x, y: point.y - a.y })) / (length || 1)
  const along = (point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)
  return distance < EPSILON && along >= -EPSILON && along <= length * length + EPSILON
}

function toBoardEdge(origin: Point, direction: Point, board: SightInput['board']) {
  const across = (position: number, step: number, size: number) =>
    step > EPSILON ? (size - position) / step : step < -EPSILON ? -position / step : Infinity
  return Math.max(0, Math.min(across(origin.x, direction.x, board.width), across(origin.y, direction.y, board.height)))
}

const cross = (one: Point, two: Point) => one.x * two.y - one.y * two.x
const fromAngle = (angle: number) => ({ x: Math.cos(angle), y: Math.sin(angle) })
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

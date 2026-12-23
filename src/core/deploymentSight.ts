/**
 * The ground a model on a deployment board can see, as a planning aid. Terrain footprints block sight: a ray enters a
 * footprint but stops where it first leaves that footprint's terrain area. The areas any part of the viewer's base
 * stands on (or touches) never block, for any part of its base. Dense walls block wherever they stand, inside those
 * areas too: a ray stops where it first meets a wall's centre line. Other walls, roofs and heights are not modelled.
 *
 * Coordinates are inches on the landscape board, x right and y down.
 */
export type Point = { x: number; y: number }

export type SightInput = {
  board: { width: number; height: number }
  /** Each terrain area's footprints. */
  areas: Point[][][]
  /** Each dense wall's centre line, a run of points. */
  walls?: Point[][]
  viewer: { centre: Point; radius: { x: number; y: number } }
}

/** Points round the base's edge that sight starts from, besides its centre. */
const BASE_SAMPLES = 16
/** Evenly spaced rays per origin; rays at each bend point make the shadow edges exact. */
const SWEEP_RAYS = 360
/** Radians either side of a bend point, so a ray passes each side of it. */
const CORNER_OFFSET = 1e-4
/** How far either side of a ray a point must be inside a footprint for the ray to count as inside it. */
const NUDGE = 1e-6
const EPSILON = 1e-9

/** One polygon per sight origin; together they are the ground the viewer can see. */
export function deploymentSight({ board, areas, walls = [], viewer }: SightInput): Point[][] {
  const blocking = areas.filter((footprints) => !footprints.some((footprint) => baseTouches(viewer, footprint)))
  const wallSegments = walls.flatMap(runOf)
  const bends = bendPoints(blocking, wallSegments, board)
  const boxed = blocking.map(boxArea)
  return origins(viewer, board).map((origin) => sightFrom(origin, boxed, wallSegments, bends, board))
}

type Box = { min: Point; max: Point }
type Footprint = { points: Point[]; box: Box }
/** A terrain area with the boxes round it and each of its footprints, so a ray skips what it can't reach. */
type BoxedArea = { footprints: Footprint[]; box: Box }

function boxOf(points: Point[]): Box {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  // Padded past NUDGE, so a point nudged off a ray inside a footprint is inside its box too.
  const pad = NUDGE * 10
  return { min: { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad }, max: { x: Math.max(...xs) + pad, y: Math.max(...ys) + pad } }
}

function boxArea(footprints: Point[][]): BoxedArea {
  const boxed = footprints.map((points) => ({ points, box: boxOf(points) }))
  return { footprints: boxed, box: boxOf(boxed.flatMap(({ box }) => [box.min, box.max])) }
}

const inBox = ({ x, y }: Point, { min, max }: Box) => x >= min.x && x <= max.x && y >= min.y && y <= max.y

/** How far along the ray it first reaches the box, or Infinity when it misses it within the limit. */
function boxEntry(origin: Point, direction: Point, { min, max }: Box, limit: number) {
  let from = 0
  let to = limit
  for (const axis of ['x', 'y'] as const) {
    if (Math.abs(direction[axis]) < EPSILON) {
      if (origin[axis] < min[axis] || origin[axis] > max[axis]) return Infinity
      continue
    }
    const one = (min[axis] - origin[axis]) / direction[axis]
    const two = (max[axis] - origin[axis]) / direction[axis]
    from = Math.max(from, Math.min(one, two))
    to = Math.min(to, Math.max(one, two))
    if (from > to) return Infinity
  }
  return from
}

type Segment = readonly [Point, Point]

const runOf = (points: Point[]): Segment[] => points.slice(1).map((point, index) => [points[index]!, point] as const)

/** Every point where the edge of what a viewer sees can bend: footprint and board corners, and where edges cross. */
function bendPoints(areas: Point[][][], walls: Segment[], board: SightInput['board']) {
  const outline = (polygon: Point[]): Segment[] => polygon.map((a, index) => [a, polygon[(index + 1) % polygon.length]!] as const)
  const boardCorners = [
    { x: 0, y: 0 },
    { x: board.width, y: 0 },
    { x: board.width, y: board.height },
    { x: 0, y: board.height },
  ]
  const edges = [...outline(boardCorners), ...areas.flat().flatMap(outline), ...walls]
  const meetings = edges.flatMap(([a, b], index) => edges.slice(index + 1).flatMap(([c, d]) => meeting(a, b, c, d)))
  // Neighbouring edges meet at their shared corner, so the same point comes up more than once.
  const unique = new Map(
    [...boardCorners, ...areas.flat(2), ...walls.flat(), ...meetings].map((point) => [
      `${point.x.toFixed(6)},${point.y.toFixed(6)}`,
      point,
    ]),
  )
  return [...unique.values()]
}

/** Where segments ab and cd cross, when they cross at one point. */
function meeting(a: Point, b: Point, c: Point, d: Point): Point[] {
  const one = { x: b.x - a.x, y: b.y - a.y }
  const two = { x: d.x - c.x, y: d.y - c.y }
  const denominator = cross(one, two)
  if (Math.abs(denominator) < EPSILON) return []
  const offset = { x: c.x - a.x, y: c.y - a.y }
  const along = cross(offset, two) / denominator
  const across = cross(offset, one) / denominator
  if (along < 0 || along > 1 || across < 0 || across > 1) return []
  return [{ x: a.x + one.x * along, y: a.y + one.y * along }]
}

function origins({ centre, radius }: SightInput['viewer'], board: SightInput['board']) {
  const edge = Array.from({ length: radius.x || radius.y ? BASE_SAMPLES : 0 }, (_, index) => {
    const angle = (index / BASE_SAMPLES) * Math.PI * 2
    return { x: centre.x + Math.cos(angle) * radius.x, y: centre.y + Math.sin(angle) * radius.y }
  })
  return [centre, ...edge].map(({ x, y }) => ({ x: clamp(x, 0, board.width), y: clamp(y, 0, board.height) }))
}

function sightFrom(origin: Point, areas: BoxedArea[], walls: Segment[], bends: Point[], board: SightInput['board']) {
  const corners = bends.filter((corner) => Math.hypot(corner.x - origin.x, corner.y - origin.y) > EPSILON)
  const directions = [
    ...Array.from({ length: SWEEP_RAYS }, (_, index) => fromAngle((index / SWEEP_RAYS) * Math.PI * 2)),
    ...corners.flatMap((corner) => {
      const angle = Math.atan2(corner.y - origin.y, corner.x - origin.x)
      return [-CORNER_OFFSET, 0, CORNER_OFFSET].map((turn) => fromAngle(angle + turn))
    }),
  ].toSorted((one, two) => Math.atan2(one.y, one.x) - Math.atan2(two.y, two.x))
  return directions.map((direction) => {
    const limit = toBoardEdge(origin, direction, board)
    let reach = Math.min(limit, ...walls.map(([a, b]) => wallHit(origin, direction, a, b)))
    // An area's exit is never nearer than where the ray reaches its box, so the nearest boxes go first and the rest are
    // skipped once one stops the ray short of them. This only skips work: the reach is the same as trying every area.
    const ahead = areas
      .map((area) => ({ area, entry: boxEntry(origin, direction, area.box, limit) }))
      .filter(({ entry }) => entry <= limit)
      .toSorted((one, two) => one.entry - two.entry)
    for (const { area, entry } of ahead) {
      if (entry > reach) break
      reach = Math.min(reach, firstExit(origin, direction, area.footprints, limit))
    }
    return { x: origin.x + direction.x * reach, y: origin.y + direction.y * reach }
  })
}

/** Where the ray first leaves the area after entering it, or Infinity when it never enters. */
function firstExit(origin: Point, direction: Point, footprints: Footprint[], limit: number) {
  const stops = [
    0,
    limit,
    ...footprints.flatMap(({ points, box }) =>
      boxEntry(origin, direction, box, limit) <= limit ? crossings(origin, direction, points) : [],
    ),
  ]
    .filter((t) => t >= 0 && t <= limit)
    .toSorted((one, two) => one - two)
  let exit = Infinity
  for (let index = 0; index + 1 < stops.length; index++) {
    const [from, to] = [stops[index]!, stops[index + 1]!]
    if (to - from < EPSILON) continue
    const middle = { x: origin.x + direction.x * ((from + to) / 2), y: origin.y + direction.y * ((from + to) / 2) }
    if (covered(middle, direction, footprints)) exit = to
    else if (exit !== Infinity) return exit
  }
  return exit
}

/** How far along the ray it meets the wall segment ab, or Infinity where it misses it or only starts on it. */
function wallHit(origin: Point, direction: Point, a: Point, b: Point) {
  const edge = { x: b.x - a.x, y: b.y - a.y }
  const offset = { x: a.x - origin.x, y: a.y - origin.y }
  const denominator = cross(direction, edge)
  // A ray running along a wall's line grazes it, as a ray along a footprint's outer edge does.
  if (Math.abs(denominator) < EPSILON) return Infinity
  const along = cross(offset, direction) / denominator
  const distance = cross(offset, edge) / denominator
  return along >= -EPSILON && along <= 1 + EPSILON && distance > EPSILON ? distance : Infinity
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
function covered(point: Point, direction: Point, footprints: Footprint[]) {
  const side = { x: -direction.y * NUDGE, y: direction.x * NUDGE }
  return [1, -1].every((sign) => {
    const nudged = { x: point.x + side.x * sign, y: point.y + side.y * sign }
    return footprints.some(({ points, box }) => inBox(nudged, box) && inside(nudged, points))
  })
}

/**
 * Whether any part of the viewer's base lies on the footprint, its rim touching the edge included. An oval is squashed
 * into a circle, footprint and all, which keeps what touches what.
 */
export function baseTouches({ centre, radius }: SightInput['viewer'], footprint: Point[]) {
  const squash = radius.y > EPSILON ? radius.x / radius.y : 1
  const squashed = (point: Point) => ({ x: point.x, y: point.y * squash })
  const middle = squashed(centre)
  const outline = footprint.map(squashed)
  return (
    inside(middle, outline) ||
    outline.some((a, index) => segmentDistance(middle, a, outline[(index + 1) % outline.length]!) < radius.x + EPSILON)
  )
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

/** How far a point is from the nearest point of the edge between `a` and `b`. */
export function segmentDistance(point: Point, a: Point, b: Point) {
  const edge = { x: b.x - a.x, y: b.y - a.y }
  const lengthSquared = edge.x * edge.x + edge.y * edge.y
  // A repeated point in an outline makes a zero-length edge: measure to the point itself.
  const along = lengthSquared ? clamp(((point.x - a.x) * edge.x + (point.y - a.y) * edge.y) / lengthSquared, 0, 1) : 0
  return Math.hypot(point.x - (a.x + edge.x * along), point.y - (a.y + edge.y * along))
}

function toBoardEdge(origin: Point, direction: Point, board: SightInput['board']) {
  const across = (position: number, step: number, size: number) =>
    step > EPSILON ? (size - position) / step : step < -EPSILON ? -position / step : Infinity
  return Math.max(0, Math.min(across(origin.x, direction.x, board.width), across(origin.y, direction.y, board.height)))
}

const cross = (one: Point, two: Point) => one.x * two.y - one.y * two.x
const fromAngle = (angle: number) => ({ x: Math.cos(angle), y: Math.sin(angle) })
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

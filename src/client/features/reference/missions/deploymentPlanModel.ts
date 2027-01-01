import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import { groupBy } from '../../../../core/collections'
import { baseTouches, type SightInput } from '../../../../core/deploymentSight'
import { baseFootprint, type BaseNeed } from '../../rosters/builder/baseNeeds'
import { pointInPolygon, pointToSegmentDistance, SHARED_EDGE } from './terrainGeometry'

const MM = 1 / 25.4
/** What a model whose base VS Data gives no size for, or whose count it leaves open, is drawn on. */
const STAND_IN_MM = 32
/** Room left between a unit's own bases, in inches. */
const GAP = 0.1
/** Room auto-placement leaves between one unit's block and the next, in inches, so each unit reads as its own. */
const UNIT_GAP = 1
const PER_ROW = 5
/** How finely auto-placement searches the zone for a free spot, in inches. */
const STEP = 0.5

/** A model's base as the planner draws it: `key` as a plan stores it, sizes in inches, width along the board's width. */
export type PlannedBase = { key: string; width: number; depth: number; standIn: boolean }

const STAND_IN: PlannedBase = { key: 'stand-in', width: STAND_IN_MM * MM, depth: STAND_IN_MM * MM, standIn: true }

/** The base a stored key names: `r32`, `o60x35.5` or `stand-in`, read back to its size. */
export function baseOfKey(key: string): PlannedBase {
  const [width, depth = width] = key.slice(1).split('x').map(Number)
  if (key === 'stand-in' || !width || !depth) return STAND_IN
  return { key, width: width * MM, depth: depth * MM, standIn: false }
}

function drawnBase(sizes: BaseNeed['sizes']): PlannedBase {
  // A hull, a unique base or a choice of sizes has no one footprint to draw.
  const footprint = sizes.length === 1 ? baseFootprint(sizes[0]!) : null
  if (!footprint) return STAND_IN
  const { width, depth } = footprint
  return { key: width === depth ? `r${width}` : `o${width}x${depth}`, width: width * MM, depth: depth * MM, standIn: false }
}

/**
 * Where VS Data leaves a size or a row's count open, the pick's whole model count stands on stand-ins; null where that count
 * isn't known either.
 */
export function plannedBases(needs: readonly BaseNeed[] | null, models: number): PlannedBase[] | null {
  const counted = needs?.every((need) => need.count !== null)
  if (needs && counted) return needs.flatMap((need) => Array.from({ length: need.count! }, () => drawnBase(need.sizes)))
  return Number.isInteger(models) && models > 0 ? Array.from({ length: models }, () => STAND_IN) : null
}

/** An oval is squashed into a circle, zone and all, which keeps what lies inside what. */
export function whollyWithin(at: Point, base: PlannedBase, zone: readonly Point[]) {
  const squash = base.width / base.depth
  const centre = { x: at.x, y: at.y * squash }
  const squashed = zone.map((point) => ({ x: point.x, y: point.y * squash }))
  const radius = base.width / 2 - 1e-9
  return (
    pointInPolygon(centre, squashed) &&
    squashed.every((point, index) => pointToSegmentDistance(centre, point, squashed[(index + 1) % squashed.length]!) >= radius)
  )
}

/** The models move together, so a unit dragged against an edge stops in formation rather than piling up along it. */
export function boardShift(models: readonly Point[], delta: Point, board: { width: number; height: number }): Point {
  const along = (move: number, values: number[], size: number) => Math.min(size - Math.max(...values), Math.max(-Math.min(...values), move))
  return {
    x: along(
      delta.x,
      models.map((model) => model.x),
      board.width,
    ),
    y: along(
      delta.y,
      models.map((model) => model.y),
      board.height,
    ),
  }
}

export type PlacedBase = { at: Point; base: PlannedBase }

const reach = (base: PlannedBase) => Math.max(base.width, base.depth) / 2

export type Wall = { points: readonly Point[]; thickness: number }

/** Whatever a wall is made of, no model stands in one. */
export const layoutWalls = (geometry: TerrainGeometry): Wall[] => geometry.areas.flatMap((area) => area.parts.flatMap((part) => part.walls))

/** The centre lines of the dense walls, which `deploymentSight` stops sight at. */
export const denseWalls = (geometry: TerrainGeometry): Point[][] =>
  geometry.areas.flatMap((area) =>
    area.parts.filter((part) => part.material === 'dense').flatMap((part) => part.walls.map((wall) => wall.points)),
  )

/**
 * How close, in inches, a base may come to another base or a wall and still count as only touching it: a drag lands a
 * hair off where it was aimed, and no player sees a gap this small.
 */
const CONTACT = 0.01
/** Points round a base's rim that overlaps are checked at; the arc between two misses far less than `CONTACT`. */
const RIM_SAMPLES = 64

/** A base as drawn, shrunk by half of `CONTACT`, with its bounding box and points round its rim. */
function baseShape({ at, base }: PlacedBase) {
  const radius = { x: base.width / 2 - CONTACT / 2, y: base.depth / 2 - CONTACT / 2 }
  const rim = Array.from({ length: RIM_SAMPLES }, (_, index) => {
    const angle = (index / RIM_SAMPLES) * Math.PI * 2
    return { x: at.x + Math.cos(angle) * radius.x, y: at.y + Math.sin(angle) * radius.y }
  })
  return { at, radius, rim, box: { minX: at.x - radius.x, maxX: at.x + radius.x, minY: at.y - radius.y, maxY: at.y + radius.y } }
}

type BaseShape = ReturnType<typeof baseShape>
type Box = { minX: number; minY: number; maxX: number; maxY: number }

const apart = (one: Box, two: Box) => one.maxX <= two.minX || two.maxX <= one.minX || one.maxY <= two.minY || two.maxY <= one.minY
const within = (point: Point, { at, radius }: BaseShape) => ((point.x - at.x) / radius.x) ** 2 + ((point.y - at.y) / radius.y) ** 2 < 1

/** Two bases overlap where a point of either one's rim lies inside the other. */
const basesOverlap = (one: BaseShape, two: BaseShape) =>
  !apart(one.box, two.box) && (one.rim.some((point) => within(point, two)) || two.rim.some((point) => within(point, one)))

/** How near a unit's models must keep: one of them, and all of them. */
const COHERENCY = { nearest: 2, all: 9 }

/** Whether two bases stand within `distance` of each other, edge to edge. */
function basesWithin(one: BaseShape, two: BaseShape, distance: number) {
  const centres = Math.hypot(one.at.x - two.at.x, one.at.y - two.at.y)
  // `baseShape` shrinks the two by `CONTACT` between them, so as much again is the play a drag is given.
  const reached = distance + CONTACT * 2
  // Between an oval's two radii only its rim can tell.
  const [wide, narrow] = [Math.max, Math.min].map((pick) => pick(one.radius.x, one.radius.y) + pick(two.radius.x, two.radius.y))
  if (centres - narrow! <= reached) return true
  if (centres - wide! > reached) return false
  return one.rim.some((from) => two.rim.some((to) => Math.hypot(from.x - to.x, from.y - to.y) <= reached))
}

/** The models of one unit that stand too far from the nearest other, or from any other. */
export function outOfCoherency(models: readonly (PlacedBase & { key: string })[]): string[] {
  if (models.length < 2) return []
  const bases = models.map(baseShape)
  return models.flatMap(({ key }, index) => {
    const others = bases.filter((_, other) => other !== index)
    const coherent =
      others.some((other) => basesWithin(bases[index]!, other, COHERENCY.nearest)) &&
      others.every((other) => basesWithin(bases[index]!, other, COHERENCY.all))
    return coherent ? [] : [key]
  })
}

/** What lies within `range` of an oval base's edge, about its middle: a wider oval would fall short of it between the axes. */
export function rangeOutline({ width, depth }: PlannedBase, range: number): Point[] {
  return Array.from({ length: 96 }, (_, index) => {
    const angle = (index / 96) * Math.PI * 2
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const outward = range / Math.hypot(depth * cos, width * sin)
    return { x: (width / 2) * cos + depth * cos * outward, y: (depth / 2) * sin + width * sin * outward }
  })
}

export type Measure = { from: Point; to: Point; length: number }

/** From edge to edge where an end lies on a base, or within `near` inches of one, else from the point itself. */
export function measure(from: Point, to: Point, bases: readonly PlacedBase[], near: number): Measure {
  const fromEdge = (point: Point, base: PlacedBase) => gapBetween(base, { at: point, base: POINT }).length
  // The one pressed, or of two that overlap the one with the nearer middle, else the nearest edge: a small base's middle can be nearer
  // than that of the large one beside it.
  const held = (point: Point) =>
    bases
      .filter((base) => covers(base, point, near))
      .map((base) => ({ base, away: fromEdge(point, base), middle: Math.hypot(base.at.x - point.x, base.at.y - point.y) }))
      .toSorted((a, b) => a.away - b.away || a.middle - b.middle)[0]?.base
  let [start, end] = [held(from), held(to)]
  // Within a single base only an end that leaves it has an edge to be measured from.
  if (start && start === end) {
    const [starts, stops] = [covers(start, from, 0), covers(start, to, 0)]
    if (starts === stops) start = end = undefined
    else if (starts) end = undefined
    else start = undefined
  }
  return gapBetween(start ?? { at: from, base: POINT }, end ?? { at: to, base: POINT })
}

const POINT: Pick<PlannedBase, 'width' | 'depth'> = { width: 0, depth: 0 }
type Footprint = { at: Point; base: Pick<PlannedBase, 'width' | 'depth'> }

/**
 * The gap between two bases is the widest strip that fits between them, which one direction settles: searching round both rims for the
 * closest pair instead stalls where a large base and a small one nearly touch. Nothing fits between two that overlap.
 */
function gapBetween(one: Footprint, two: Footprint): Measure {
  /** How far a base reaches from its middle towards (x, y), and the point of it that does. */
  const towards = ({ at, base }: Footprint, x: number, y: number) => {
    const [across, along] = [(base.width / 2) * x, (base.depth / 2) * y]
    const reached = Math.hypot(across, along)
    const scale = reached ? 1 / reached : 0
    return { reached, point: { x: at.x + (base.width / 2) * across * scale, y: at.y + (base.depth / 2) * along * scale } }
  }
  const strip = (angle: number) => {
    const [x, y] = [Math.cos(angle), Math.sin(angle)]
    return (two.at.x - one.at.x) * x + (two.at.y - one.at.y) * y - towards(one, x, y).reached - towards(two, -x, -y).reached
  }
  const step = (Math.PI * 2) / STRIP_SAMPLES
  const widest = Array.from({ length: STRIP_SAMPLES }, (_, index) => index * step).reduce((best, angle) =>
    strip(angle) > strip(best) ? angle : best,
  )
  // Strips narrow steadily either side of the widest, so each third dropped holds none as wide.
  let [low, high] = [widest - step, widest + step]
  for (let round = 0; round < 50; round++) {
    const third = (high - low) / 3
    if (strip(low + third) < strip(high - third)) low += third
    else high -= third
  }
  const angle = (low + high) / 2
  const length = strip(angle)
  const [x, y] = [Math.cos(angle), Math.sin(angle)]
  const from = towards(one, x, y).point
  return length > TOUCHING ? { from, to: towards(two, -x, -y).point, length } : { from, to: from, length: 0 }
}
const STRIP_SAMPLES = 72
/** What adding fractions leaves between two bases that touch, in inches. */
const TOUCHING = 1e-9

/** Whether the point lies on the base, or within about `near` inches of it. */
const covers = ({ at, base }: PlacedBase, point: Point, near: number) =>
  ((point.x - at.x) / (base.width / 2 + near)) ** 2 + ((point.y - at.y) / (base.depth / 2 + near)) ** 2 <= 1

type WallBlock = { from: Point; to: Point; along: Point; length: number; half: number; corners: Point[]; box: Box }

/** Whether a point lies inside a wall segment's block, the rectangle its square-capped stroke is drawn as. */
function inBlock(point: Point, { from, along, length, half }: WallBlock) {
  const dx = point.x - from.x
  const dy = point.y - from.y
  const at = dx * along.x + dy * along.y
  return at > 0 && at < length && Math.abs(dx * along.y - dy * along.x) < half
}

/**
 * The base is squashed into a circle to find where the centre line crosses it, and a corner of the block poking in between
 * two rim points still counts.
 */
function throughWall(base: BaseShape, wall: WallBlock) {
  if (apart(base.box, wall.box)) return false
  const squash = base.radius.x / base.radius.y
  const squashed = (point: Point) => ({ x: point.x, y: point.y * squash })
  return (
    pointToSegmentDistance(squashed(base.at), squashed(wall.from), squashed(wall.to)) < base.radius.x ||
    base.rim.some((point) => inBlock(point, wall)) ||
    wall.corners.some((corner) => within(corner, base))
  )
}

/** Footprints are open ground, so a base may stand anywhere inside one. */
export function clashes(models: readonly (PlacedBase & { key: string })[], walls: readonly Wall[]): Set<string> {
  const bases = models.map(baseShape)
  const segments = walls.flatMap((wall) =>
    wall.points.slice(1).flatMap((end, index): WallBlock[] => {
      const start = wall.points[index]!
      const span = Math.hypot(end.x - start.x, end.y - start.y)
      if (span === 0) return []
      const half = wall.thickness / 2 - CONTACT / 2
      const along = { x: (end.x - start.x) / span, y: (end.y - start.y) / span }
      // Walls are stroked with square caps and mitred joins, so each segment reaches half its thickness past its ends.
      const from = { x: start.x - along.x * half, y: start.y - along.y * half }
      const to = { x: end.x + along.x * half, y: end.y + along.y * half }
      const box = {
        minX: Math.min(from.x, to.x) - half,
        maxX: Math.max(from.x, to.x) + half,
        minY: Math.min(from.y, to.y) - half,
        maxY: Math.max(from.y, to.y) + half,
      }
      const side = { x: -along.y * half, y: along.x * half }
      const corners = [from, to].flatMap((tip) => [
        { x: tip.x + side.x, y: tip.y + side.y },
        { x: tip.x - side.x, y: tip.y - side.y },
      ])
      return [{ from, to, along, length: span + half * 2, half, corners, box }]
    }),
  )
  return new Set(
    models
      .filter((_, index) => {
        const base = bases[index]!
        return (
          bases.some((other, otherIndex) => otherIndex !== index && basesOverlap(base, other)) ||
          segments.some((wall) => throughWall(base, wall))
        )
      })
      .map((model) => model.key),
  )
}

/** `perRow` bases to a row, the rows stacked, centred on `centre`; rows run along x, or along y where `upright`. */
function formation(bases: readonly PlannedBase[], centre: Point, upright: boolean, perRow: number): Point[] {
  const cell = Math.max(...bases.map((base) => Math.max(base.width, base.depth))) + GAP
  const rows = Math.ceil(bases.length / perRow)
  return bases.map((_, index) => {
    const along = ((index % perRow) - (perRow - 1) / 2) * cell
    const across = (Math.floor(index / perRow) - (rows - 1) / 2) * cell
    return upright ? { x: centre.x + across, y: centre.y + along } : { x: centre.x + along, y: centre.y + across }
  })
}

const boxOf = (points: readonly Point[]): Box => {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}

/** Most footprints lie nowhere near a given spot, so their bounding box rules them out before their outline is walked. */
const offFootprint = (at: Point, base: PlannedBase, footprint: { points: readonly Point[]; box: Box }) => {
  const rim = reach(base)
  const { box, points } = footprint
  if (at.x + rim <= box.minX || at.x - rim >= box.maxX || at.y + rim <= box.minY || at.y - rim >= box.maxY) return true
  return (
    !pointInPolygon(at, points) &&
    points.every((point, index) => pointToSegmentDistance(at, point, points[(index + 1) % points.length]!) >= rim)
  )
}

/**
 * The free spot nearest the zone's middle, on a footprint only where there is no other room, else the zone's middle for the
 * player to move.
 */
export function autoPlace(
  bases: readonly PlannedBase[],
  zone: readonly Point[],
  placed: readonly PlacedBase[],
  footprints: readonly (readonly Point[])[] = [],
): Point[] {
  if (!bases.length) return []
  const xs = zone.map((point) => point.x)
  const ys = zone.map((point) => point.y)
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const upright = maxY - minY > maxX - minX
  const middle = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
  // Spots on a grid through the middle, so a zone only just deep enough for a base still has a row down its centre.
  const candidates: Point[] = []
  for (let x = middle.x - Math.floor((middle.x - minX) / STEP) * STEP; x <= maxX; x += STEP)
    for (let y = middle.y - Math.floor((middle.y - minY) / STEP) * STEP; y <= maxY; y += STEP) candidates.push({ x, y })
  candidates.sort((one, two) => Math.hypot(one.x - middle.x, one.y - middle.y) - Math.hypot(two.x - middle.x, two.y - middle.y))
  const clear = (at: Point, base: PlannedBase) =>
    placed.every((other) => Math.hypot(other.at.x - at.x, other.at.y - at.y) >= reach(other.base) + reach(base) + UNIT_GAP)
  const terrain = footprints.map((points) => ({ points, box: boxOf(points) }))
  const inBox = (at: Point, base: PlannedBase) =>
    at.x - base.width / 2 >= minX && at.x + base.width / 2 <= maxX && at.y - base.depth / 2 >= minY && at.y + base.depth / 2 <= maxY
  // The squarest block first, then longer rows for a zone too shallow for it.
  const block = Math.min(PER_ROW, Math.ceil(Math.sqrt(bases.length)))
  const shapes = Array.from({ length: Math.max(1, Math.min(PER_ROW, bases.length) - block + 1) }, (_, extra) => block + extra)
  for (const avoid of [terrain, []])
    for (const perRow of shapes)
      for (const candidate of candidates) {
        const spots = formation(bases, candidate, upright, perRow)
        const fits = spots.every((at, index) => {
          const base = bases[index]!
          // The cheap tests first: most spots fail on the zone's box or a unit already down.
          return (
            inBox(at, base) &&
            clear(at, base) &&
            avoid.every((footprint) => offFootprint(at, base, footprint)) &&
            whollyWithin(at, base, zone)
          )
        })
        if (fits) return spots
      }
  return formation(bases, middle, upright, block)
}

/** Where a model joins a unit already down: the first clear spot against one of its models, or over the last where there is none. */
export function besideUnit(
  unit: readonly PlacedBase[],
  base: PlannedBase,
  placed: readonly PlacedBase[],
  board: { width: number; height: number },
): Point {
  for (const near of unit.toReversed())
    for (let step = 0; step < 12; step++) {
      const angle = (step / 12) * Math.PI * 2
      const away = reach(near.base) + reach(base) + GAP
      const at = { x: near.at.x + Math.cos(angle) * away, y: near.at.y + Math.sin(angle) * away }
      const clear = placed.every((other) => Math.hypot(other.at.x - at.x, other.at.y - at.y) >= reach(other.base) + reach(base))
      if (clear && at.x >= 0 && at.x <= board.width && at.y >= 0 && at.y <= board.height) return at
    }
  const { x, y } = unit.at(-1)!.at
  return { x, y }
}

/**
 * Hand-traced footprints are trimmed to within `SHARED_EDGE` so sight is quick enough on a phone, and grown by as much so the
 * seam inside an area never stops it; one whose outline would then touch a base standing off it falls back to its plain then
 * traced outline, since `deploymentSight` lets an area that touches the base through.
 */
export function sightAreas(geometry: TerrainGeometry): (viewer: SightInput['viewer']) => Point[][][] {
  const areas = [...groupBy(geometry.areas, (area) => area.group ?? area.id).values()].map((footprints) => {
    const traced = footprints.map((footprint) => footprint.points)
    const plain = traced.map((points) => outlineWithin(points, SHARED_EDGE))
    return { traced, plain, wide: traced.length > 1 ? plain.map((outline) => grown(outline, SHARED_EDGE)) : plain }
  })
  return (viewer) =>
    areas.flatMap(({ traced, plain, wide }) => {
      if (traced.some((points) => baseTouches(viewer, points))) return []
      return [traced.map((points, index) => [wide[index]!, plain[index]!].find((outline) => !baseTouches(viewer, outline)) ?? points)]
    })
}

/** The outline with each edge moved `by` outwards and each corner where its two edges meet again, at most `4 × by` out. */
function grown(outline: readonly Point[], by: number): Point[] {
  const turn = Math.sign(outline.reduce((sum, a, index) => sum + cross(a, outline[(index + 1) % outline.length]!), 0))
  const outward = (from: Point, to: Point) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1
    return { x: ((to.y - from.y) / length) * turn, y: (-(to.x - from.x) / length) * turn }
  }
  return outline.map((corner, index) => {
    const before = outward(outline.at(index - 1)!, corner)
    const after = outward(corner, outline[(index + 1) % outline.length]!)
    const bisector = { x: before.x + after.x, y: before.y + after.y }
    const out = Math.min(by / Math.max(bisector.x * before.x + bisector.y * before.y, 1e-6), 4 * by)
    return { x: corner.x + bisector.x * out, y: corner.y + bisector.y * out }
  })
}

const cross = (one: Point, two: Point) => one.x * two.y - one.y * two.x

/** The fewest of a closed outline's points that keep every point of it within `tolerance` of the outline they make. */
function outlineWithin(points: readonly Point[], tolerance: number): Point[] {
  const at = (index: number) => points[index % points.length]!
  const kept = new Set<number>()
  // The farthest point between two kept ones stays while it lies beyond the tolerance, until none does.
  const keep = (from: number, to: number) => {
    let farthest = { index: -1, distance: tolerance }
    for (let index = from + 1; index < to; index++) {
      const distance = pointToSegmentDistance(at(index), at(from), at(to))
      if (distance > farthest.distance) farthest = { index, distance }
    }
    if (farthest.index < 0) return
    kept.add(farthest.index)
    keep(from, farthest.index)
    keep(farthest.index, to)
  }
  // Split the outline at its first point and the point farthest from it, then keep what each half needs.
  const opposite = points.reduce(
    (best, point, index) =>
      Math.hypot(point.x - at(0).x, point.y - at(0).y) > Math.hypot(at(best).x - at(0).x, at(best).y - at(0).y) ? index : best,
    0,
  )
  if (opposite === 0) return [...points]
  kept.add(0).add(opposite)
  keep(0, opposite)
  keep(opposite, points.length)
  return [...kept].toSorted((one, two) => one - two).map(at)
}

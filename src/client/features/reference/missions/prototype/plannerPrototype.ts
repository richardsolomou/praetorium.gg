/**
 * PROTOTYPE, throw away: deployment planner data and sight geometry for ticket
 * richardsolomou/richardsolomou-hedge#166. Rosters and bases are fake until the base-size research (#165) lands.
 * The real sight geometry belongs in `src/core` and needs `TERRAIN_GEOMETRY_VERSION` care; this file is a sketch.
 */
import type { Point, TerrainGeometry } from '../../../../../contracts/terrain'

const MM = 1 / 25.4

export type Base =
  | { shape: 'round'; diameter: number }
  | { shape: 'oval'; width: number; depth: number }
  | { shape: 'hull'; width: number; depth: number }

export type PrototypeUnit = {
  id: string
  name: string
  models: number
  base: Base
  /** True when the base is a guess, so the board can say so. */
  baseGuessed?: boolean
}

export type PrototypeRoster = { id: string; name: string; faction: string; points: number; units: PrototypeUnit[] }

const round = (mm: number): Base => ({ shape: 'round', diameter: mm })
const oval = (width: number, depth: number): Base => ({ shape: 'oval', width, depth })

/** Fake saved rosters. Unit names stand in for a real roster's picks; base sizes are guesses. */
export const prototypeRosters: PrototypeRoster[] = [
  {
    id: 'sample-marines',
    name: 'Strike force (sample)',
    faction: 'Space Marines',
    points: 2000,
    units: [
      { id: 'captain', name: 'Captain', models: 1, base: round(40) },
      { id: 'lieutenant', name: 'Lieutenant', models: 1, base: round(40) },
      { id: 'intercessors-1', name: 'Intercessor Squad', models: 10, base: round(32) },
      { id: 'intercessors-2', name: 'Intercessor Squad', models: 5, base: round(32) },
      { id: 'hellblasters', name: 'Hellblaster Squad', models: 5, base: round(32) },
      { id: 'terminators', name: 'Terminator Squad', models: 5, base: round(40) },
      { id: 'outriders', name: 'Outrider Squad', models: 3, base: oval(75, 42) },
      { id: 'redemptor', name: 'Redemptor Dreadnought', models: 1, base: round(90) },
      { id: 'gladiator', name: 'Gladiator Lancer', models: 1, base: { shape: 'hull', width: 140, depth: 90 }, baseGuessed: true },
      { id: 'scouts', name: 'Scout Squad', models: 5, base: round(28.5) },
    ],
  },
  {
    id: 'sample-necrons',
    name: 'Dynasty 1K (sample)',
    faction: 'Necrons',
    points: 1000,
    units: [
      { id: 'overlord', name: 'Overlord', models: 1, base: round(40) },
      { id: 'warriors', name: 'Necron Warriors', models: 20, base: round(32) },
      { id: 'immortals', name: 'Immortals', models: 5, base: round(32) },
      { id: 'heavy-destroyers', name: 'Lokhust Heavy Destroyers', models: 3, base: oval(60, 35) },
      { id: 'wraiths', name: 'Canoptek Wraiths', models: 3, base: round(50) },
      { id: 'unknown', name: 'Unit without a known base', models: 2, base: round(32), baseGuessed: true },
    ],
  },
]

/** A base's size on the board, in inches. */
export function baseSize(base: Base) {
  return base.shape === 'round'
    ? { width: base.diameter * MM, depth: base.diameter * MM }
    : { width: base.width * MM, depth: base.depth * MM }
}

export function baseLabel(base: Base) {
  return base.shape === 'round'
    ? `${base.diameter}mm`
    : base.shape === 'oval'
      ? `${base.width}×${base.depth}mm oval`
      : `${base.width}×${base.depth}mm hull`
}

export type PlacedModel = { id: string; unitId: string; index: number; position: Point }

/** Rows of up to five bases, 0.1″ apart, centred on a point; rows run along x, or along y when `upright`. */
export function formation(unit: PrototypeUnit, centre: Point, upright = false): PlacedModel[] {
  const { width, depth } = baseSize(unit.base)
  const perRow = Math.min(5, unit.models)
  const rows = Math.ceil(unit.models / perRow)
  const gap = 0.1
  return Array.from({ length: unit.models }, (_, index) => {
    const along = (index % perRow) - (perRow - 1) / 2
    const across = Math.floor(index / perRow) - (rows - 1) / 2
    return {
      id: `${unit.id}-${index}`,
      unitId: unit.id,
      index,
      position: upright
        ? { x: centre.x + across * (width + gap), y: centre.y + along * (depth + gap) }
        : { x: centre.x + along * (width + gap), y: centre.y + across * (depth + gap) },
    }
  })
}

/**
 * Where a new unit goes: the free spot nearest the zone's middle where every base is wholly in the zone and clear of
 * bases already down. Rows run along the zone's long side.
 */
export function autoPlace(unit: PrototypeUnit, zone: Point[], existing: { position: Point; radius: number }[]): PlacedModel[] {
  const xs = zone.map((point) => point.x)
  const ys = zone.map((point) => point.y)
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const upright = maxY - minY > maxX - minX
  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
  const { width, depth } = baseSize(unit.base)
  const radius = Math.max(width, depth) / 2
  const candidates: Point[] = []
  for (let x = minX; x <= maxX; x += 0.5) for (let y = minY; y <= maxY; y += 0.5) candidates.push({ x, y })
  candidates.sort((one, two) => Math.hypot(one.x - centre.x, one.y - centre.y) - Math.hypot(two.x - centre.x, two.y - centre.y))
  for (const candidate of candidates) {
    const models = formation(unit, candidate, upright)
    const fits = models.every(
      ({ position }) =>
        [
          position,
          { x: position.x - width / 2, y: position.y },
          { x: position.x + width / 2, y: position.y },
          { x: position.x, y: position.y - depth / 2 },
          { x: position.x, y: position.y + depth / 2 },
        ].every((point) => inside(point, zone)) &&
        existing.every((other) => Math.hypot(other.position.x - position.x, other.position.y - position.y) > other.radius + radius + 0.1),
    )
    if (fits) return models
  }
  return formation(unit, centre, upright)
}

type Footprint = { group: string; points: Point[]; box: { minX: number; minY: number; maxX: number; maxY: number } }

export function footprints(geometry: TerrainGeometry): Footprint[] {
  return geometry.areas.map((area) => ({
    group: area.group ?? area.id,
    points: area.points,
    box: {
      minX: Math.min(...area.points.map((point) => point.x)),
      minY: Math.min(...area.points.map((point) => point.y)),
      maxX: Math.max(...area.points.map((point) => point.x)),
      maxY: Math.max(...area.points.map((point) => point.y)),
    },
  }))
}

/** Every distance along a ray where it crosses a polygon's edge. */
function crossings(origin: Point, direction: Point, polygon: Point[]) {
  const hits: number[] = []
  for (let index = 0; index < polygon.length; index++) {
    const a = polygon[index]!
    const b = polygon[(index + 1) % polygon.length]!
    const ex = b.x - a.x
    const ey = b.y - a.y
    const denominator = direction.x * ey - direction.y * ex
    if (Math.abs(denominator) < 1e-12) continue
    const ox = a.x - origin.x
    const oy = a.y - origin.y
    const t = (ox * ey - oy * ex) / denominator
    const u = (ox * direction.y - oy * direction.x) / denominator
    if (t > 1e-9 && u >= 0 && u < 1) hits.push(t)
  }
  return hits.sort((one, two) => one - two)
}

function inside(point: Point, polygon: Point[]) {
  let within = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index]!
    const b = polygon[previous]!
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) within = !within
  }
  return within
}

/**
 * How far sight runs along one ray. Sight enters a footprint but not through it: the ray stops where it first leaves a
 * terrain area it entered. Footprints of one area count as one, so a joined ruin stops sight at its outer edge. The
 * area the viewer stands in never blocks.
 */
function sightAlong(origin: Point, direction: Point, prints: Footprint[], viewerGroups: Set<string>, limit: number) {
  const byGroup = new Map<string, [number, number][]>()
  for (const print of prints) {
    if (viewerGroups.has(print.group)) continue
    const hits = crossings(origin, direction, print.points)
    if (hits.length < 2) continue
    const intervals = byGroup.get(print.group) ?? []
    for (let index = 0; index + 1 < hits.length; index += 2) intervals.push([hits[index]!, hits[index + 1]!])
    byGroup.set(print.group, intervals)
  }
  let stop = limit
  for (const intervals of byGroup.values()) {
    intervals.sort((one, two) => one[0] - two[0])
    let [start, end] = intervals[0]!
    for (const [nextStart, nextEnd] of intervals.slice(1)) {
      if (nextStart > end + 0.05) break
      end = Math.max(end, nextEnd)
    }
    if (start < stop) stop = Math.min(stop, end)
  }
  return stop
}

function rayToEdge(origin: Point, direction: Point, board: { width: number; height: number }) {
  const tx = direction.x > 0 ? (board.width - origin.x) / direction.x : direction.x < 0 ? -origin.x / direction.x : Infinity
  const ty = direction.y > 0 ? (board.height - origin.y) / direction.y : direction.y < 0 ? -origin.y / direction.y : Infinity
  return Math.max(0, Math.min(tx, ty))
}

const RAYS = 540

/** The board area one point can see, as a polygon of ray ends. */
export function sightPolygon(origin: Point, geometry: TerrainGeometry, prints = footprints(geometry)): Point[] {
  const viewerGroups = new Set(prints.filter((print) => inside(origin, print.points)).map((print) => print.group))
  return Array.from({ length: RAYS }, (_, index) => {
    const angle = (index / RAYS) * Math.PI * 2
    const direction = { x: Math.cos(angle), y: Math.sin(angle) }
    const distance = sightAlong(origin, direction, prints, viewerGroups, rayToEdge(origin, direction, geometry.board))
    return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance }
  })
}

/** Sight from any part of a base: its centre and eight points round its edge. */
export function baseSight(position: Point, base: Base, geometry: TerrainGeometry): Point[][] {
  const prints = footprints(geometry)
  const { width, depth } = baseSize(base)
  const edge = Array.from({ length: 8 }, (_, index) => {
    const angle = (index / 8) * Math.PI * 2
    return { x: position.x + ((Math.cos(angle) * width) / 2) * 0.98, y: position.y + ((Math.sin(angle) * depth) / 2) * 0.98 }
  })
  return [position, ...edge].map((point) => sightPolygon(point, geometry, prints))
}

/** Share of the board one sight shade covers, by sampling a 1″ grid. */
export function visibleShare(polygons: Point[][], board: { width: number; height: number }) {
  let seen = 0
  let total = 0
  for (let x = 0.5; x < board.width; x += 1)
    for (let y = 0.5; y < board.height; y += 1) {
      total++
      if (polygons.some((polygon) => inside({ x, y }, polygon))) seen++
    }
  return seen / total
}

export function pointInZone(point: Point, zone: Point[]) {
  return inside(point, zone)
}

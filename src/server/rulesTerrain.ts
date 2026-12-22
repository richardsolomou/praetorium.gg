import fs from 'node:fs'
import path from 'node:path'
import { createHash, hash } from 'node:crypto'
import type { Point, TerrainGeometry, TerrainMeasurement } from '../contracts/terrain'
import { battlemasterCodedObjectiveHosts, type BattlemasterObjectiveCode } from './battlemasterObjectives'

type Footprint = { origin: Point; widthIn: number; heightIn: number; rotationDeg: number }
type Part = {
  id?: string
  name: string
  material: string
  hasRoof: boolean
  origin: Point
  rotationDeg: number
  mirroredX: boolean
  mirroredY: boolean
  boundsWidthIn: number
  boundsHeightIn: number
  outline: { points: Point[] } | null
  walls: { id?: string; points: Point[]; thicknessIn: number }[]
}
type Area = {
  id?: string
  name: string
  footprint: Footprint
  outline: { points: Point[] }
  parts: Part[]
}
type Layout = {
  layout?: {
    id?: string
    layoutKey?: string
    links?: { page?: string }
    board?: { widthIn?: number; heightIn?: number }
    chapterApprovedSlot?: { archetypeA: string; archetypeB: string; slotIndex: number }
    chapterApprovedDeploymentKey?: number
  }
  terrain?: Area[]
}

type LabelCorrection = {
  layoutId: string
  layoutKey: string
  areaName: string
  from: 'AB' | 'CD' | 'EF' | 'GH'
  to: 'AB' | 'CD' | 'EF' | 'GH'
}

/** Whether a correction file was written against the Battlemaster catalogue installed beside it. */
function matchesBattlemaster(directory: string, revision: string | undefined) {
  const { catalogKey } = JSON.parse(fs.readFileSync(path.join(directory, 'catalog.json'), 'utf8')) as { catalogKey?: string }
  return !!catalogKey && revision === hash('sha256', catalogKey)
}

function labelCorrection(directory: string, id: string, raw: Layout): LabelCorrection | null {
  const file = path.join(directory, 'terrain-labels.json')
  if (!fs.existsSync(file)) return null
  const document = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    format?: string
    battlemasterRevision?: string
    corrections?: LabelCorrection[]
  }
  if (
    document.format !== 'praetorium.terrain-label-corrections.v1' ||
    !matchesBattlemaster(directory, document.battlemasterRevision) ||
    !Array.isArray(document.corrections)
  )
    throw new Error('terrain label corrections do not match the Battlemaster source')
  const candidates = document.corrections.filter((entry) => entry.layoutId === id)
  if (!candidates.length) return null
  if (candidates.length !== 1 || candidates[0]?.layoutKey !== raw.layout?.layoutKey)
    throw new Error(`terrain label correction is stale for ${id}`)
  const correction = candidates[0]!
  if (
    !['AB', 'CD', 'EF', 'GH'].includes(correction.from) ||
    !['AB', 'CD', 'EF', 'GH'].includes(correction.to) ||
    raw.terrain?.filter((area) => area.name === correction.areaName).length !== 2 ||
    correction.areaName.match(new RegExp(`\\b${correction.from}\\b`, 'g'))?.length !== 1
  )
    throw new Error(`terrain label correction does not match ${id}`)
  return correction
}

/**
 * This layout's entries in a Praetorium file written against the Battlemaster catalogue beside it, each naming
 * one of its footprints by index and name; none where the file or the layout's entries are absent.
 */
function footprintEntries<T extends { layoutId: string; layoutKey: string; area: string; name: string }>(
  directory: string,
  fileName: string,
  format: string,
  id: string,
  raw: Layout,
): (T & { index: number })[] {
  return layoutEntries<T>(directory, fileName, format, id, raw).map((entry) => {
    if (entry.index < 0) throw new Error(`${fileName} does not match ${id}`)
    return entry
  })
}

/**
 * Like `footprintEntries`, but an entry may name no footprint (`area` and `name` both null) when it belongs to the
 * layout as a whole; its index is then -1.
 */
function layoutEntries<T extends { layoutId: string; layoutKey: string; area: string | null; name: string | null }>(
  directory: string,
  fileName: string,
  format: string,
  id: string,
  raw: Layout,
): (T & { index: number })[] {
  const file = path.join(directory, fileName)
  if (!fs.existsSync(file)) return []
  const document = JSON.parse(fs.readFileSync(file, 'utf8')) as { format?: string; battlemasterRevision?: string; entries?: T[] }
  if (document.format !== format || !matchesBattlemaster(directory, document.battlemasterRevision) || !Array.isArray(document.entries))
    throw new Error(`${fileName} does not match the Battlemaster source`)
  return document.entries
    .filter((entry) => entry.layoutId === id)
    .map((entry) => {
      if (entry.layoutKey !== raw.layout?.layoutKey) throw new Error(`${fileName} is stale for ${id}`)
      if (entry.area === null && entry.name === null) return { ...entry, index: -1 }
      const index = typeof entry.area === 'string' && /^area-[1-9]\d*$/.test(entry.area) ? Number(entry.area.slice(5)) - 1 : -1
      if (raw.terrain?.[index]?.name !== entry.name) throw new Error(`${fileName} does not match ${id}`)
      return { ...entry, index }
    })
}

type PrintedDistance = {
  layoutId: string
  layoutKey: string
  area: string | null
  name: string | null
  /** The board edge it runs from, in the landscape frame: left is x = 0, right x = width, top y = 0, bottom y = height. */
  edge: 'left' | 'right' | 'top' | 'bottom'
  /** The distance as the card prints it. */
  value: number
  /** Where along that edge the line runs: y for the left and right edges, x for the top and bottom. */
  at: number
}

/**
 * The distances the publisher's card prints on a layout, where a Praetorium file lists them; null for a layout it does
 * not list. The card prints one half of a point-symmetric board, so each distance comes with its twin through the
 * board's centre unless the card prints that too. A footprint's distances go to it and its twin's to the footprint
 * opposite; the rest, such as deployment depths, belong to the layout.
 */
function printedDistances(directory: string, id: string, raw: Layout, board: TerrainGeometry['board']) {
  const entries = layoutEntries<PrintedDistance>(directory, 'terrain-distances.json', 'praetorium.terrain-printed-distances.v1', id, raw)
  if (!entries.length) return null
  const line = ({ edge, value, at }: { edge: PrintedDistance['edge']; value: number; at: number }): TerrainMeasurement => {
    if (edge === 'left') return { from: { x: 0, y: at }, to: { x: value, y: at }, printed: true }
    if (edge === 'right') return { from: { x: board.width, y: at }, to: { x: board.width - value, y: at }, printed: true }
    if (edge === 'top') return { from: { x: at, y: 0 }, to: { x: at, y: value }, printed: true }
    return { from: { x: at, y: board.height }, to: { x: at, y: board.height - value }, printed: true }
  }
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
  const along = (edge: PrintedDistance['edge']) => (edge === 'left' || edge === 'right' ? board.width : board.height)
  const across = (edge: PrintedDistance['edge']) => (edge === 'left' || edge === 'right' ? board.height : board.width)
  for (const { edge, value, at } of entries)
    if (
      !(edge in opposite) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      value > along(edge) ||
      !Number.isFinite(at) ||
      at < 0 ||
      at > across(edge)
    )
      throw new Error(`terrain-distances.json does not match ${id}`)
  // The footprint whose middle lies opposite this one's through the board's centre.
  const middles = raw.terrain!.map((area) => {
    const points = area.outline.points.map((point) => boardPoint(point, board, area.footprint))
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / (points.length || 1),
      y: points.reduce((sum, point) => sum + point.y, 0) / (points.length || 1),
    }
  })
  const twinOf = (index: number) => {
    if (index < 0) return -1
    const twin = { x: board.width - middles[index]!.x, y: board.height - middles[index]!.y }
    const distances = middles.map((middle) => Math.hypot(middle.x - twin.x, middle.y - twin.y))
    const nearest = distances.indexOf(Math.min(...distances))
    return distances[nearest]! <= 1 ? nearest : -1
  }
  const printedAlready = (twin: { edge: PrintedDistance['edge']; value: number; at: number }) =>
    entries.some((entry) => entry.edge === twin.edge && entry.value === twin.value && Math.abs(entry.at - twin.at) <= 0.5)
  const areas = new Map<number, TerrainMeasurement[]>()
  const layout: TerrainMeasurement[] = []
  const add = (index: number, measurement: TerrainMeasurement) => {
    if (index < 0) layout.push(measurement)
    else areas.set(index, [...(areas.get(index) ?? []), measurement])
  }
  for (const entry of entries) {
    add(entry.index, line(entry))
    const twin = { edge: opposite[entry.edge], value: entry.value, at: across(entry.edge) - entry.at }
    if (!printedAlready(twin)) add(twinOf(entry.index), line(twin))
  }
  return { areas, layout }
}

/**
 * `raw` with footprints moved to where the printed map measures them, for layouts whose
 * Battlemaster placement disagrees with the publisher's.
 */
function correctPositions(directory: string, id: string, raw: Layout): Layout {
  const corrections = footprintEntries<{ layoutId: string; layoutKey: string; area: string; name: string; origin: Point }>(
    directory,
    'terrain-positions.json',
    'praetorium.terrain-position-corrections.v1',
    id,
    raw,
  )
  if (!corrections.length) return raw
  const terrain = [...raw.terrain!]
  for (const { index, origin } of corrections) {
    if (!Number.isFinite(origin?.x) || !Number.isFinite(origin?.y)) throw new Error(`terrain position correction does not match ${id}`)
    terrain[index] = { ...terrain[index]!, footprint: { ...terrain[index]!.footprint, origin } }
  }
  return { ...raw, terrain }
}

type ObjectiveHosts = ReturnType<typeof battlemasterCodedObjectiveHosts>

/**
 * `hosts` moved with the footprints a position correction moved. Battlemaster places each objective at its
 * footprint's centre, and a correction keeps the rotation, so the centre moves as far as the origin.
 */
function movedWithTerrain(hosts: ObjectiveHosts, served: Layout, raw: Layout): ObjectiveHosts {
  return hosts.map((host, index) => {
    const from = served.terrain![index]!.footprint.origin
    const to = raw.terrain![index]!.footprint.origin
    if (!host || (from.x === to.x && from.y === to.y)) return host
    // Battlemaster's y runs up the board and the board frame's down.
    return { ...host, position: { x: host.position.x + to.x - from.x, y: host.position.y - (to.y - from.y) } }
  })
}

/**
 * `hosts` with the marker roles the publisher's map prints where Battlemaster's objective layout codes another.
 * A Praetorium file names each corrected footprint, since an edit to Battlemaster's own file would not apply again
 * to the copy a catalogue release keeps of it.
 */
function correctObjectiveCodes(directory: string, id: string, raw: Layout, hosts: ObjectiveHosts | null): ObjectiveHosts | null {
  const corrections = footprintEntries<{ layoutId: string; layoutKey: string; area: string; name: string; from: string; to: string }>(
    directory,
    'terrain-objective-codes.json',
    'praetorium.terrain-objective-code-corrections.v1',
    id,
    raw,
  )
  if (!corrections.length) return hosts
  const corrected = [...(hosts ?? [])]
  for (const { index, from, to } of corrections) {
    const host = corrected[index]
    // The one correction the published maps need makes a marker a lone central one; a paired central marker (c1, c2)
    // is placed with its partner, so no correction makes one.
    if (!host || host.code !== from || to !== 'c') throw new Error(`terrain objective code correction does not match ${id}`)
    corrected[index] = { ...host, code: 'c', group: null, central: true }
  }
  return corrected
}

/** Objectives on the footprints a layout without a Chapter Approved objective layout names, each at its footprint's centre. */
function namedObjectives(directory: string, id: string, raw: Layout, board: TerrainGeometry['board']) {
  const objectives: (TerrainGeometry['areas'][number]['objective'] | undefined)[] = []
  for (const { index } of footprintEntries(directory, 'terrain-objectives.json', 'praetorium.terrain-objectives.v1', id, raw)) {
    const footprint = raw.terrain![index]!.footprint
    const centre = { x: footprint.widthIn / 2, y: footprint.heightIn / 2 }
    objectives[index] = { position: boardPoint(centre, board, footprint), group: null }
  }
  return objectives
}

/** Each footprint's terrain area group, keyed by footprint index; footprints that are a terrain area on their own are absent. */
function terrainAreaGroups(directory: string, id: string, raw: Layout): Map<number, string> {
  const groups = new Map<number, string>()
  const file = path.join(directory, 'terrain-areas.json')
  if (!fs.existsSync(file)) return groups
  const document = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    format?: string
    battlemasterRevision?: string
    layouts?: { layoutId: string; layoutKey: string; groups: { id: string; name: string }[][] }[]
  }
  if (
    document.format !== 'praetorium.terrain-area-groups.v1' ||
    !matchesBattlemaster(directory, document.battlemasterRevision) ||
    !Array.isArray(document.layouts)
  )
    throw new Error('terrain area groups do not match the Battlemaster source')
  const entries = document.layouts.filter((entry) => entry.layoutId === id)
  if (!entries.length) return groups
  if (entries.length !== 1 || entries[0]!.layoutKey !== raw.layout?.layoutKey) throw new Error(`terrain area groups are stale for ${id}`)
  for (const members of entries[0]!.groups) {
    const indexes = members.map((member) => (/^area-[1-9]\d*$/.test(member.id) ? Number(member.id.slice(5)) - 1 : -1))
    if (
      members.length < 2 ||
      indexes.some((index, at) => raw.terrain?.[index]?.name !== members[at]!.name || groups.has(index) || indexes.indexOf(index) !== at)
    )
      throw new Error(`terrain area groups do not match ${id}`)
    for (const index of indexes) groups.set(index, members[0]!.id)
  }
  return groups
}

type BattlemasterLayoutGeometry = {
  geometry: TerrainGeometry
  objectiveCodes: ReadonlyMap<string, BattlemasterObjectiveCode>
}

const geometries = new Map<string, { source: string; layout: BattlemasterLayoutGeometry | null }>()

export function battlemasterGeometry(directory: string, id: string): TerrainGeometry | null {
  return battlemasterLayoutGeometry(directory, id)?.geometry ?? null
}

/**
 * A layout's geometry, shared by every rules load that reads it while its source files are unchanged.
 *
 * Every rules version reads the same Battlemaster directory, and geometry is most of a version's terrain data.
 * Callers must not modify the result.
 */
export function battlemasterLayoutGeometry(directory: string, id: string): BattlemasterLayoutGeometry | null {
  if (!/^terrain-[0-9a-f-]+$/.test(id)) return null
  const file = path.join(directory, 'layouts', `${id}.json`)
  if (!fs.existsSync(file)) return null
  const liteFile = path.join(directory, 'layouts', `${id}.lite.json`)
  const source = createHash('sha256')
  for (const input of [
    file,
    liteFile,
    path.join(directory, 'terrain-labels.json'),
    path.join(directory, 'terrain-areas.json'),
    path.join(directory, 'terrain-positions.json'),
    path.join(directory, 'terrain-distances.json'),
    path.join(directory, 'terrain-objectives.json'),
    path.join(directory, 'terrain-objective-codes.json'),
    path.join(directory, 'catalog.json'),
  ])
    source.update(fs.existsSync(input) ? fs.readFileSync(input) : '').update('\0')
  const fingerprint = source.digest('hex')
  const cached = geometries.get(file)
  if (cached?.source === fingerprint) return cached.layout
  const layout = readGeometry(directory, id, file, liteFile)
  geometries.set(file, { source: fingerprint, layout })
  return layout
}

function readGeometry(directory: string, id: string, file: string, liteFile: string): BattlemasterLayoutGeometry | null {
  const served = JSON.parse(fs.readFileSync(file, 'utf8')) as Layout
  if (!served.terrain?.length || !matches(served.layout, id)) return null
  const raw = correctPositions(directory, id, served)
  const board = { width: served.layout?.board?.widthIn ?? 60, height: served.layout?.board?.heightIn ?? 44 }
  const at = (point: Point, area: Footprint, part?: Part) => boardPoint(point, board, area, part)
  const correction = labelCorrection(directory, id, raw)
  const groups = terrainAreaGroups(directory, id, raw)
  const hosts = correctObjectiveCodes(
    directory,
    id,
    raw,
    fs.existsSync(liteFile)
      ? movedWithTerrain(battlemasterCodedObjectiveHosts(served, JSON.parse(fs.readFileSync(liteFile, 'utf8')), id), served, raw)
      : null,
  )
  const objectives = hosts ? null : namedObjectives(directory, id, raw, board)
  const objectiveCodes = new Map<string, BattlemasterObjectiveCode>()
  const printed = printedDistances(directory, id, raw, board)
  const geometry: TerrainGeometry = {
    board,
    ...(printed ? { measurements: printed.layout } : {}),
    areas: raw.terrain!.map((area, index) => {
      const areaId = area.id ?? `area-${index + 1}`
      const host = hosts?.[index]
      if (host) objectiveCodes.set(areaId, host.code)
      const points = area.outline.points.map((point) => at(point, area.footprint))
      const name = area.name === correction?.areaName ? area.name.replace(new RegExp(`\\b${correction.from}\\b`), correction.to) : area.name
      const letters = name.match(/\b(?:AB|CD|EF|GH)\b/g) ?? []
      return {
        id: areaId,
        name,
        points,
        markers: letters.flatMap((label) => {
          const partLabel = area.name === correction?.areaName && label === correction.to ? correction.from : label
          const parts = area.parts.filter((part) => part.name === partLabel || (partLabel === 'CD' && part.name === 'CO'))
          const part = parts.length === 1 ? parts[0] : undefined
          const partPoints = part?.outline?.points ?? part?.walls.flatMap((wall) => wall.points) ?? []
          if (!part || !partPoints.length) return []
          const centre = {
            x: (Math.min(...partPoints.map((point) => point.x)) + Math.max(...partPoints.map((point) => point.x))) / 2,
            y: (Math.min(...partPoints.map((point) => point.y)) + Math.max(...partPoints.map((point) => point.y))) / 2,
          }
          return [{ label, position: at(centre, area.footprint, part) }]
        }),
        objective: host ? { position: host.position, group: host.group, central: host.central } : (objectives?.[index] ?? null),
        group: groups.get(index) ?? null,
        measurements: printed ? (printed.areas.get(index) ?? []) : placementMeasurements(area, board),
        parts: area.parts.map((part, partIndex) => ({
          id: part.id ?? `area-${index + 1}-part-${partIndex + 1}`,
          name: part.name,
          material: part.material,
          roof: part.outline?.points.map((point) => at(point, area.footprint, part)) ?? null,
          walls: part.walls.map((wall, wallIndex) => ({
            id: wall.id ?? `area-${index + 1}-part-${partIndex + 1}-wall-${wallIndex + 1}`,
            points: wall.points.map((point) => at(point, area.footprint, part)),
            thickness: wall.thicknessIn,
          })),
        })),
      }
    }),
  }
  return { geometry, objectiveCodes }
}

function placementMeasurements(area: Area, board: TerrainGeometry['board']): TerrainGeometry['areas'][number]['measurements'] {
  if (!area.outline.points.length) return []
  const footprint = area.footprint
  const corners = [
    { x: 0, y: 0 },
    { x: footprint.widthIn, y: 0 },
    { x: footprint.widthIn, y: footprint.heightIn },
    { x: 0, y: footprint.heightIn },
  ]
    .flatMap((corner) => {
      const point = area.outline.points.reduce((nearest, candidate) =>
        Math.hypot(candidate.x - corner.x, candidate.y - corner.y) < Math.hypot(nearest.x - corner.x, nearest.y - corner.y)
          ? candidate
          : nearest,
      )
      return Math.hypot(point.x - corner.x, point.y - corner.y) <= 0.01 ? [boardPoint(point, board, footprint)] : []
    })
    .filter((point) => point.x >= 0 && point.x <= board.width && point.y >= 0 && point.y <= board.height)
  if (!corners.length) return []

  // Each distance runs from the board edge nearest that coordinate, so a piece across the centre line measures its two
  // halves from opposite edges, as the printed maps do.
  const edge = { x: (x: number) => (x < board.width / 2 ? 0 : board.width), y: (y: number) => (y < board.height / 2 ? 0 : board.height) }
  const distance = (point: Point, along: 'x' | 'y') => Math.abs(point[along] - edge[along](point[along]))
  // The printed maps measure the corner whose distances sit on the inch grid, then the one nearer its edges.
  const cornerMiss = (point: Point) => gridMiss(distance(point, 'x')) + gridMiss(distance(point, 'y'))
  const fromEdges = (point: Point) => distance(point, 'x') + distance(point, 'y')
  const anchor = corners.reduce((best, corner) => {
    const miss = cornerMiss(corner) - cornerMiss(best)
    return miss < -0.05 || (miss <= 0.05 && fromEdges(corner) < fromEdges(best)) ? corner : best
  })
  const measured: { point: Point; along: 'x' | 'y' }[] = [
    { point: anchor, along: 'x' },
    { point: anchor, along: 'y' },
  ]
  const tilted = Math.abs((((footprint.rotationDeg % 90) + 90) % 90) - 45) < 44.99
  if (tilted) {
    // A second corner pins the turn. The printed maps give it the shortest whole inch to an edge, and only along a line
    // at least 2″ from the anchor's, since a line closer to it barely moves as the piece turns.
    const second = corners
      .filter((corner) => corner !== anchor)
      .flatMap((point) => [
        { point, along: 'x' as const, lever: Math.abs(point.y - anchor.y) },
        { point, along: 'y' as const, lever: Math.abs(point.x - anchor.x) },
      ])
      .filter(({ point, along, lever }) => lever >= 2 && gridMiss(distance(point, along)) <= 0.1)
      .sort(
        (left, right) =>
          Math.round(gridMiss(distance(left.point, left.along)) * 10) - Math.round(gridMiss(distance(right.point, right.along)) * 10) ||
          distance(left.point, left.along) - distance(right.point, right.along),
      )[0]
    if (second) measured.push(second)
  }
  // Battlemaster traces a corner up to a tenth of an inch off the printed one, so each line ends on the printed distance.
  const printed = (point: Point, along: 'x' | 'y') => {
    const length = distance(point, along)
    const miss = gridMiss(length)
    if (miss >= 2) return undefined
    return miss < 1 ? Math.round(length) : Math.round(length * 4) / 4
  }
  const snap = (point: Point, along: 'x' | 'y') => {
    const length = printed(point, along)
    const from = edge[along](point[along])
    return length === undefined ? point[along] : from === 0 ? length : from - length
  }
  // The printed maps leave a distance off the grid to the drawing, so a piece Battlemaster traces off it shows fewer.
  return measured.flatMap(({ point, along }) => {
    if (!printed(point, along)) return []
    const to = { x: snap(point, 'x'), y: snap(point, 'y') }
    return [{ from: along === 'x' ? { x: edge.x(point.x), y: to.y } : { x: to.x, y: edge.y(point.y) }, to }]
  })
}

/** How far a distance misses the inch grid: whole inches within a tenth, then the quarter inches 11.5″ pieces print. */
function gridMiss(value: number) {
  const whole = Math.abs(value - Math.round(value))
  if (whole <= 0.1) return whole
  const quarter = Math.abs(value * 4 - Math.round(value * 4)) / 4
  return quarter <= 0.02 ? 1 + quarter : 2 + whole
}

function matches(layout: Layout['layout'], id: string) {
  if (layout?.id === id) return true
  return Boolean(layout?.links?.page && URL.parse(layout.links.page)?.pathname.endsWith(`/${id}`))
}

function boardPoint(point: Point, board: TerrainGeometry['board'], area: Footprint, part?: Part): Point {
  let placed = point
  if (part) {
    placed = {
      x: part.mirroredX ? part.boundsWidthIn - placed.x : placed.x,
      y: part.mirroredY ? part.boundsHeightIn - placed.y : placed.y,
    }
    placed = rotate(placed, part.rotationDeg)
    placed = { x: placed.x + part.origin.x, y: placed.y + part.origin.y }
  }
  placed = rotate(placed, area.rotationDeg)
  placed = { x: placed.x + area.origin.x, y: placed.y + area.origin.y }
  return { x: Math.round((placed.x + board.width / 2) * 1000) / 1000, y: Math.round((board.height / 2 - placed.y) * 1000) / 1000 }
}

function rotate(point: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180
  return { x: point.x * Math.cos(radians) - point.y * Math.sin(radians), y: point.x * Math.sin(radians) + point.y * Math.cos(radians) }
}

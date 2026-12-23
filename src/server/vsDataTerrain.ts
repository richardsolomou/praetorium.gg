import { containsPoint, placeLayout, type PlacedArea } from 'vs-data/terrain'
import type { Point, TerrainGeometry, TerrainMeasurement } from '../contracts/terrain'
import { groupBy } from '../core/collections'
import type { VsDataTerrain } from '../shared/vsData'

export type VsDataLayout = Extract<VsDataTerrain, { kind: 'terrain-layout' }>
export type VsDataDeploymentMap = Extract<VsDataTerrain, { kind: 'deployment-map' }>

/** The letters the Chapter Approved kit's pieces are named by, which a layout's card keys them with. */
export const KIT_LETTERS = ['AB', 'CD', 'EF', 'GH']
const LETTERS_IN_NAME = new RegExp(`\\b(?:${KIT_LETTERS.join('|')})\\b`, 'g')

/**
 * A VS Data layout's geometry in the board frame. A saved battle names an objective by its terrain key (an area's ID, or
 * `group-<group>` for a marker footprints share), so each VS Data objective ID keeps the key it is saved under: a
 * `group-…` ID becomes that group on every host, and any other names the one host it is saved against.
 */
export function vsDataGeometry(record: VsDataLayout): TerrainGeometry {
  // `placeLayout` reads only the board, the footprints, their outlines and their parts, which the record carries whole.
  const placed = placeLayout(record as Parameters<typeof placeLayout>[0])
  const hosts = groupBy(
    placed.areas.flatMap((area) => (area.objective ? [{ area: area.id, ...area.objective }] : [])),
    (objective) => objective.id,
  )
  const objectiveOf = (area: PlacedArea): TerrainGeometry['areas'][number]['objective'] => {
    if (!area.objective) return null
    const { id, at } = area.objective
    if (id.startsWith('group-')) return { position: at, group: id.slice('group-'.length) }
    const shared = hosts.get(id) ?? []
    // One marker straddling footprints is drawn once, at its hosts' mean, on the footprint its ID names.
    const owner = shared.find((host) => host.area === id) ?? shared[0]
    if (owner?.area !== area.id) return null
    return { position: round(mean(shared.map((host) => host.at))), group: null }
  }
  // A publisher's map prints each length to one footprint and draws its pair turned half round; VS Data marks the pair's
  // length approximate, but it is the printed one, so both are drawn as the card's.
  const printed = (area: PlacedArea) => (area.measurements ?? []).map(({ from, to }): TerrainMeasurement => ({ from, to, printed: true }))
  return {
    board: placed.board,
    areas: placed.areas.map((area, index) => ({
      id: area.id,
      name: area.name ?? areaName(area),
      points: area.outline,
      markers: area.parts.flatMap((part) =>
        [...new Set(part.name.match(LETTERS_IN_NAME) ?? [])].flatMap((label) => {
          const points = part.walls.flatMap((wall) => wall.points)
          return points.length ? [{ label, position: round(boxCentre(points)) }] : []
        }),
      ),
      objective: objectiveOf(area),
      group: area.group,
      // The pieces the publisher's card measures keep its distances; every other piece gets the ones its position gives.
      measurements: area.measurements?.length
        ? printed(area)
        : placementMeasurements(area, record.areas[index]!.footprint.rotation, placed.board),
      parts: area.parts.map((part) => ({ id: part.id, name: part.name, material: part.density, roof: part.roof, walls: part.walls })),
    })),
  }
}

/** A deployment map's zones and attacker territory, coloured as every Praetorium deployment is. */
export function vsDataZones(record: VsDataDeploymentMap) {
  return {
    zones: record.zones.map((zone) => ({
      player: zone.role,
      name: `${zone.role === 'attacker' ? 'Attacker' : 'Defender'} Deployment`,
      colour: zone.role === 'attacker' ? '#ef4444' : '#3b82f6',
      points: zone.points,
    })),
    attackerTerritory: record.territories.find((territory) => territory.role === 'attacker')?.points ?? null,
    objectives: record.objectives.map((objective) => objective.at),
  }
}

/**
 * How deep each deployment zone runs, as the publisher's maps print it. From each board corner inside a zone, along each
 * edge to where the zone leaves it, drawn an inch in; a zone that runs the whole edge has no depth there. And a straight
 * side running in from an edge to where the zone's boundary curves, as Search and Destroy's quarters stop at the centre
 * circle, is measured along itself. VS Data's zones are as deep as the lengths their maps print, so these are printed.
 */
export function zoneDepths(zones: readonly { points: Point[] }[], board: TerrainGeometry['board']): TerrainMeasurement[] {
  const { width, height } = board
  const onEdge = (point: Point) => near(point.x, 0) || near(point.x, width) || near(point.y, 0) || near(point.y, height)
  return zones.flatMap(({ points }) => {
    const fromCorners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ].flatMap((corner) => {
      const inward = { x: corner.x === 0 ? 1 : -1, y: corner.y === 0 ? 1 : -1 }
      if (!containsPoint(points, { x: corner.x + inward.x / 2, y: corner.y + inward.y / 2 })) return []
      const xEnd = edgeEnd(points, 'x', corner, inward.x, width)
      const yEnd = edgeEnd(points, 'y', corner, inward.y, height)
      const xLevel = corner.y + inward.y
      const yLevel = corner.x + inward.x
      return [
        ...(xEnd === null ? [] : [{ from: { x: corner.x, y: xLevel }, to: { x: xEnd, y: xLevel }, printed: true }]),
        ...(yEnd === null ? [] : [{ from: { x: yLevel, y: corner.y }, to: { x: yLevel, y: yEnd }, printed: true }]),
      ]
    })
    const toCurves = points.flatMap((point, index) => {
      if (!onEdge(point)) return []
      const before = points[(index + points.length - 1) % points.length]!
      const after = points[(index + 1) % points.length]!
      return [
        [after, points[(index + 2) % points.length]!],
        [before, points[(index + points.length - 2) % points.length]!],
      ].flatMap(([end, beyond]) => {
        // The side runs straight in from the edge (square to it), stops short of the board's other edges, and the zone's
        // boundary turns off the board's axes where it stops.
        const square = near(point.x, 0) || near(point.x, width) ? near(end!.y, point.y) : near(end!.x, point.x)
        const curves = !near(beyond!.x, end!.x) && !near(beyond!.y, end!.y)
        return square && curves && !onEdge(end!) ? [{ from: point, to: end!, printed: true }] : []
      })
    })
    return [...fromCorners, ...toCurves]
  })
}

/** Where a zone leaves the board edge through `corner` along `axis`, heading by `step`; null when it runs the whole edge. */
function edgeEnd(points: Point[], axis: 'x' | 'y', corner: Point, step: number, length: number) {
  const other = axis === 'x' ? 'y' : 'x'
  const onLine = (point: Point) => near(point[other], corner[other])
  // The zone leaves the edge at its nearest vertex on the edge whose boundary turns off it.
  const ends = points.flatMap((point, index) => {
    const before = points[(index + points.length - 1) % points.length]!
    const after = points[(index + 1) % points.length]!
    const distance = (point[axis] - corner[axis]) * step
    return onLine(point) && distance > EDGE && !(onLine(before) && onLine(after)) ? [distance] : []
  })
  if (!ends.length) return null
  const distance = Math.min(...ends)
  return distance >= length - EDGE ? null : corner[axis] + distance * step
}

const EDGE = 0.01
const near = (a: number, b: number) => Math.abs(a - b) < EDGE

/** Names a footprint after its pieces, as "Ruin AB and Ruin corner". */
// A part without walls is one VS Data placed but could not match to a kit piece, so the board draws nothing it could name.
function areaName(area: PlacedArea) {
  const names = [...new Set(area.parts.filter((part) => part.walls.length).map((part) => part.name))]
  if (!names.length) return 'Terrain area'
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * The distances that put a footprint down: from the edges nearest one corner, and for a tilted piece a second corner
 * that pins its turn, each ending on the whole or quarter inch the printed maps give.
 */
function placementMeasurements(area: PlacedArea, rotation: number, board: TerrainGeometry['board']): TerrainMeasurement[] {
  // Only a footprint corner its outline reaches is a corner a player can measure to. The outline is traced from the map,
  // so it may pass a few hundredths of an inch off the corner; the footprint's own corner is the exact one.
  const corners = area.corners.filter(
    (corner) =>
      area.outline.some((point) => Math.hypot(point.x - corner.x, point.y - corner.y) <= 0.25) &&
      corner.x >= 0 &&
      corner.x <= board.width &&
      corner.y >= 0 &&
      corner.y <= board.height,
  )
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
  const tilted = Math.abs((((rotation % 90) + 90) % 90) - 45) < 44.99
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
  // A traced corner can sit a little off the printed one, so each line ends on the printed distance.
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
  // The printed maps leave a distance off the grid to the drawing, so a piece traced off it shows fewer.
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

const mean = (points: Point[]): Point => ({
  x: points.reduce((total, point) => total + point.x, 0) / points.length,
  y: points.reduce((total, point) => total + point.y, 0) / points.length,
})
const boxCentre = (points: Point[]): Point => ({
  x: (Math.min(...points.map((point) => point.x)) + Math.max(...points.map((point) => point.x))) / 2,
  y: (Math.min(...points.map((point) => point.y)) + Math.max(...points.map((point) => point.y))) / 2,
})
const round = (point: Point): Point => ({ x: Math.round(point.x * 1000) / 1000 + 0, y: Math.round(point.y * 1000) / 1000 + 0 })

import fs from 'node:fs'
import path from 'node:path'
import { groupBy } from '../src/core/collections'
import { missionTerrain } from '../src/server/missionTerrain'
import { battlemasterGeometry } from '../src/server/rulesTerrain'
import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { catalogueDataDirectory } from './lib/catalogueFiles'

const directory = catalogueDataDirectory()
const missionPacks = readVsDataRelease(directory)?.missionPacks ?? []
const layouts = missionTerrain(missionPacks, path.join(directory, 'battlemaster')).terrainLayouts
const available = layouts.filter((layout) => layout.geometry).length
const labelled = layouts.filter((layout) => layout.geometry?.areas.some((area) => area.markers.length)).length
const labels = ['AB', 'CD', 'EF', 'GH']
const unbalanced = layouts.flatMap((layout) => {
  if (!layout.geometry) return []
  const markers = layout.geometry.areas.flatMap((area) => area.markers)
  if (!markers.length || labels.every((label) => markers.filter((marker) => marker.label === label).length === 2)) return []
  return [layout.id]
})

const objectiveSources = path.join(directory, 'battlemaster', 'layouts')
if (fs.existsSync(objectiveSources) && fs.readdirSync(objectiveSources).some((file) => file.endsWith('.lite.json'))) {
  const catalog = JSON.parse(fs.readFileSync(path.join(directory, 'battlemaster', 'catalog.json'), 'utf8')) as {
    layouts: { id: string }[]
  }
  if (catalog.layouts.some(({ id }) => !fs.existsSync(path.join(objectiveSources, `${id}.lite.json`))))
    throw new Error('layout-specific objective sources are incomplete')
  const objectiveLayouts = layouts.filter((layout) => layout.geometry?.areas.some((area) => area.objective)).length
  console.log(`layout-specific objectives: ${objectiveLayouts}/${available} layouts`)
  if (objectiveLayouts !== available) throw new Error('terrain layouts have missing source objectives')
}

// A layout whose objective setup VS Data publishes places no objectives when its deployment no longer matches the one
// Battlemaster draws, as when one source moves to a layout revision before the other.
const withSetups = new Set(missionPacks.flatMap((pack) => pack.layouts.flatMap((layout) => (layout.objectiveSetup ? [layout.id] : []))))
const unplaced = layouts.filter((layout) => layout.geometry && withSetups.has(layout.id) && !layout.objectives).map((layout) => layout.id)
console.log(`placed objective setups: ${withSetups.size - unplaced.length}/${withSetups.size} layouts`)
if (unplaced.length) throw new Error(`terrain layouts place none of their objectives: ${unplaced.join(', ')}`)

const areaGroups = path.join(directory, 'battlemaster', 'terrain-areas.json')
if (fs.existsSync(areaGroups)) {
  const listed = new Set(
    (JSON.parse(fs.readFileSync(areaGroups, 'utf8')) as { layouts: { layoutId: string }[] }).layouts.map(({ layoutId }) => layoutId),
  )
  const catalog = JSON.parse(fs.readFileSync(path.join(directory, 'battlemaster', 'catalog.json'), 'utf8')) as { layouts: { id: string }[] }
  const unlisted = catalog.layouts.filter(({ id }) => !listed.has(id)).map(({ id }) => id)
  const grouped = layouts.filter((layout) => layout.geometry?.areas.some((area) => area.group)).length
  console.log(`terrain area groups: ${grouped}/${available} layouts`)
  if (unlisted.length) throw new Error(`terrain area groups omit layouts: ${unlisted.join(', ')}`)
}

// The Event Companion cards' printed distances must end on the piece they measure, so a position correction that
// moves a piece off its printed corner fails here rather than on the card a player reads.
const printedFile = path.join(directory, 'battlemaster', 'terrain-distances.json')
if (fs.existsSync(printedFile)) {
  type Line = { from: { x: number; y: number }; to: { x: number; y: number } }
  const entries = (
    JSON.parse(fs.readFileSync(printedFile, 'utf8')) as {
      entries: { layoutId: string; area: string | null; edge: 'left' | 'right' | 'top' | 'bottom'; value: number; at: number }[]
    }
  ).entries
  const key = ({ from, to }: Line) => [from.x, from.y, to.x, to.y].map((value) => value.toFixed(4)).join()
  // Ends the card prints partway along a side the line runs along. This generator's card corner is 18″ down, where its
  // footprint's straight side runs on to 17″.
  const alongSide = new Set(['terrain-1ac3966f-8490-4c43-83c5-9fedeef94d98 area-2 top 18'])
  const failures: string[] = []
  let twins = 0
  let near = 0
  for (const [id, listed] of groupBy(entries, (entry) => entry.layoutId)) {
    const geometry = battlemasterGeometry(path.join(directory, 'battlemaster'), id)
    if (!geometry) {
      failures.push(`${id}: no geometry`)
      continue
    }
    const { width, height } = geometry.board
    const line = ({ edge, value, at }: (typeof listed)[number]): Line =>
      edge === 'left'
        ? { from: { x: 0, y: at }, to: { x: value, y: at } }
        : edge === 'right'
          ? { from: { x: width, y: at }, to: { x: width - value, y: at } }
          : edge === 'top'
            ? { from: { x: at, y: 0 }, to: { x: at, y: value } }
            : { from: { x: at, y: height }, to: { x: at, y: height - value } }
    // How far a point is from a footprint's outline: a corner, or partway along a side.
    const gap = (point: Line['to'], index: number) => {
      const points = geometry.areas[index]!.points
      return Math.min(
        ...points.map((start, at) => {
          const end = points[(at + 1) % points.length]!
          const dx = end.x - start.x
          const dy = end.y - start.y
          const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)))
          return Math.hypot(start.x + t * dx - point.x, start.y + t * dy - point.y)
        }),
      )
    }
    // Inside the footprint or on its outline, allowing for the 0.002″ the cards' ends sit off Battlemaster's outlines.
    const covers = (point: Line['to'], index: number) => {
      const points = geometry.areas[index]!.points
      let inside = false
      for (let at = 0, before = points.length - 1; at < points.length; before = at++) {
        const a = points[at]!
        const b = points[before]!
        if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
      }
      return inside || gap(point, index) <= 0.05
    }
    const off = (what: string, { from, to }: Line, index: number, source: (typeof listed)[number]) => {
      // To the hundredth of an inch, so float noise on a piece that sits exactly at the limit doesn't count.
      const distance = Math.round(gap(to, index) * 100) / 100
      if (distance > 0.1) near++
      if (distance > 0.25) failures.push(`${id} area-${index + 1}: ${what} ends ${distance.toFixed(2)}″ off the piece`)
      if (alongSide.has(`${id} ${source.area} ${source.edge} ${source.value}`)) return
      // An end on the outline is not enough: a piece moved along the line keeps the old end on one of its sides. So a line
      // that runs into or along the piece before its end must leave the piece there, as one run along a side to the far
      // corner does. The most a card's line runs into its piece today is 0.27″.
      const length = Math.hypot(to.x - from.x, to.y - from.y)
      const back = (inches: number) => ({ x: to.x + ((from.x - to.x) / length) * inches, y: to.y + ((from.y - to.y) / length) * inches })
      let run = 0
      while (run + 0.01 <= length && covers(back(run + 0.01), index)) run += 0.01
      if (run > 0.4 && covers(back(-0.3), index))
        failures.push(`${id} area-${index + 1}: ${what} runs ${run.toFixed(2)}″ into the piece before its end`)
    }
    const printed = new Map(listed.map((entry) => [key(line(entry)), entry]))
    const drawn = [
      ...(geometry.measurements ?? []).map((measurement) => ({ measurement, index: -1 })),
      ...geometry.areas.flatMap((area, index) => area.measurements.map((measurement) => ({ measurement, index }))),
    ]
    for (const entry of listed) {
      const index = entry.area ? Number(entry.area.slice(5)) - 1 : -1
      const found = drawn.find((candidate) => candidate.index === index && key(candidate.measurement) === key(line(entry)))
      if (!found) failures.push(`${id}: ${entry.area ?? 'layout'} ${entry.edge} ${entry.value}″ at ${entry.at} is not drawn`)
      else if (index >= 0) off(`printed ${entry.edge} ${entry.value}″`, found.measurement, index, entry)
    }
    // A twin is the line through the board's centre from a printed one, drawn on the footprint opposite its source's.
    for (const { measurement, index } of drawn) {
      if (printed.has(key(measurement))) continue
      twins++
      const mirror = (point: Line['to']) => ({ x: width - point.x, y: height - point.y })
      const source = printed.get(key({ from: mirror(measurement.from), to: mirror(measurement.to) }))
      if (!source) failures.push(`${id}: a drawn distance matches no printed one`)
      else if (source.area && index < 0)
        failures.push(`${id}: the twin of ${source.area} ${source.edge} ${source.value}″ has no opposite piece`)
      else if (index >= 0) off(`twin of ${source.edge} ${source.value}″`, measurement, index, source)
    }
  }
  console.log(`printed distances: ${entries.length} entries and ${twins} twins, ${near} ends over 0.1″ off their piece`)
  if (failures.length) throw new Error(`printed distances do not match their pieces:\n${failures.join('\n')}`)
}

console.log(`terrain geometry: ${available}/${layouts.length} layouts`)
console.log(`terrain marker labels: ${labelled}/${layouts.length} layouts`)
if (!available) throw new Error('no terrain layout has exact geometry')
if (fs.existsSync(path.join(directory, 'battlemaster', 'terrain-labels.json')) && labelled !== available)
  throw new Error('source-pinned terrain label corrections are incomplete')
if (unbalanced.length) throw new Error(`terrain layouts have unbalanced reference markers: ${unbalanced.join(', ')}`)

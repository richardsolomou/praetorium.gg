import fs from 'node:fs'
import path from 'node:path'
import { missionTerrain } from '../src/server/missionTerrain'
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

console.log(`terrain geometry: ${available}/${layouts.length} layouts`)
console.log(`terrain marker labels: ${labelled}/${layouts.length} layouts`)
if (!available) throw new Error('no terrain layout has exact geometry')
if (fs.existsSync(path.join(directory, 'battlemaster', 'terrain-labels.json')) && labelled !== available)
  throw new Error('source-pinned terrain label corrections are incomplete')
if (unbalanced.length) throw new Error(`terrain layouts have unbalanced reference markers: ${unbalanced.join(', ')}`)

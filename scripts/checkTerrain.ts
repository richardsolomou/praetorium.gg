import { combatPatrolTerrain } from '../src/server/combatPatrolTerrain'
import { missionTerrain } from '../src/server/missionTerrain'
import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { catalogueDataDirectory } from './lib/catalogueFiles'

// Every battlefield the current mission packs list must draw from the release's terrain records, so a release that drops
// or renames a layout, or moves its objectives off the setup the pack publishes, fails here rather than on a player's map.
const release = readVsDataRelease(catalogueDataDirectory())
const missionPacks = release?.missionPacks ?? []
const terrain = release?.terrain ?? []
const missions = missionTerrain(missionPacks, terrain)
const patrol = combatPatrolTerrain(missionPacks, terrain)
const layouts = [...missions.terrainLayouts, ...patrol.terrainLayouts]
const deployments = [...missions.deployments, ...patrol.deployments]

const undrawn = layouts.filter((layout) => !layout.geometry).map((layout) => layout.id)
const unzoned = deployments.filter((deployment) => deployment.zones.length !== 2 || !deployment.attackerTerritory).map(({ id }) => id)
const withSetups = new Set(missionPacks.flatMap((pack) => pack.layouts.flatMap((layout) => (layout.objectiveSetup ? [layout.id] : []))))
const unplaced = layouts.filter((layout) => withSetups.has(layout.id) && !layout.objectives).map((layout) => layout.id)
const labelled = missions.terrainLayouts.filter((layout) => layout.geometry?.areas.some((area) => area.markers.length)).length

console.log(`terrain geometry: ${layouts.length - undrawn.length}/${layouts.length} layouts`)
console.log(`deployment zones: ${deployments.length - unzoned.length}/${deployments.length} deployments`)
console.log(`placed objective setups: ${withSetups.size - unplaced.length}/${withSetups.size} layouts`)
console.log(`terrain marker labels: ${labelled}/${missions.terrainLayouts.length} layouts`)
if (!layouts.length) throw new Error('no mission pack lists a terrain layout')
if (undrawn.length) throw new Error(`terrain layouts have no geometry: ${undrawn.join(', ')}`)
if (unzoned.length) throw new Error(`deployments have no zones or territory: ${unzoned.join(', ')}`)
if (unplaced.length) throw new Error(`terrain layouts place none of their objectives: ${unplaced.join(', ')}`)

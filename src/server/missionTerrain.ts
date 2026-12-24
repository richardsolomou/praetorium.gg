import { routeSlug } from '../core/slug'
import { compareText } from '../core/text'
import { byId, countBy } from '../core/collections'
import type { Deployment, MissionObjective, ObjectivePlayer, TerrainGeometry, TerrainLayout } from '../contracts/terrain'
import type { VsDataMissionPack, VsDataTerrain } from '../shared/vsData'
import { objectiveTerrainMarkers, pointInPolygon } from '../shared/terrainObjectives'
import { KIT_LETTERS, vsDataGeometry, vsDataZones, zoneDepths, type VsDataDeploymentMap, type VsDataLayout } from './vsDataTerrain'

/**
 * Sorts a layout's markers into the setup the pack publishes for it: a marker in a deployment zone is that player's home,
 * the ones nearest the board's centre are central, and the rest are expansions owned by the territory they stand in.
 * Null when the markers cannot be read as that setup.
 */
function missionObjectives(
  setup: VsDataMissionPack['layouts'][number]['objectiveSetup'],
  geometry: TerrainGeometry,
  deployment: Deployment,
): MissionObjective[] | null {
  const territory = deployment.attackerTerritory
  if (!setup || !territory) return null
  const { width, height } = geometry.board
  const markers = objectiveTerrainMarkers(geometry)
  if (markers.some(({ position }) => position.x < 0 || position.x > width || position.y < 0 || position.y > height)) return null
  const homes = markers.map(({ position }) => {
    const zones = deployment.zones.filter((zone) => pointInPolygon(position, zone.points))
    return zones.length === 1 ? zones[0]!.player : null
  })
  const fromCentre = (index: number) => Math.hypot(markers[index]!.position.x - width / 2, markers[index]!.position.y - height / 2)
  const central = new Set(
    markers
      .flatMap((_, index) => (homes[index] ? [] : [index]))
      .sort((left, right) => fromCentre(left) - fromCentre(right))
      .slice(0, setup.central),
  )
  const objectives = markers.map(({ key: id, position }, index): MissionObjective => {
    const home = homes[index]
    if (home === 'attacker' || home === 'defender') return { id, position, type: 'home', player: home }
    if (central.has(index)) return { id, position, type: 'central' }
    // The player's territory identifies their expansion marker. Control is decided during play.
    return { id, position, type: 'expansion', player: pointInPolygon(position, territory) ? 'attacker' : 'defender' }
  })
  const matches = (type: 'home' | 'expansion', owners: ObjectivePlayer[]) =>
    objectives
      .flatMap((objective) => (objective.type === type ? [objective.player] : []))
      .sort()
      .join() === [...owners].sort().join()
  return matches('home', setup.home) &&
    matches('expansion', setup.expansion) &&
    objectives.filter((objective) => objective.type === 'central').length === setup.central
    ? objectives
    : null
}

/** Marks each objective's footprints central or not, as the layout's setup sorts it. */
function withCentral(geometry: TerrainGeometry, objectives: readonly MissionObjective[]): TerrainGeometry {
  const central = new Set(objectives.flatMap((objective) => (objective.type === 'central' ? [objective.id] : [])))
  return {
    ...geometry,
    areas: geometry.areas.map((area) => {
      if (!area.objective) return area
      const key = area.objective.group ? `group-${area.objective.group}` : area.id
      return { ...area, objective: { ...area.objective, central: central.has(key) } }
    }),
  }
}

/** The kit letters that do not mark exactly two of a battlefield's pieces, each with how many it marks. */
export function unpairedKitLetters(geometry: TerrainGeometry) {
  const marked = countBy(
    geometry.areas.flatMap((area) => area.markers),
    (marker) => marker.label,
  )
  return KIT_LETTERS.map((letter) => ({ letter, pieces: marked.get(letter) ?? 0 })).filter(({ pieces }) => pieces !== 2)
}

/** Each mission pack's deployments and layouts, by their VS Data IDs, drawn from VS Data's terrain records. */
export function missionTerrain(packs: readonly VsDataMissionPack[], records: readonly VsDataTerrain[]) {
  const deployments: Deployment[] = []
  const terrainLayouts: TerrainLayout[] = []
  const layoutRecords = new Map(
    records.flatMap((record): [string, VsDataLayout][] => (record.kind === 'terrain-layout' ? [[record.id, record]] : [])),
  )
  const deploymentRecords = new Map(
    records.flatMap((record): [string, VsDataDeploymentMap][] => (record.kind === 'deployment-map' ? [[record.id, record]] : [])),
  )
  // Combat Patrol's battlefields are its own (`combatPatrolTerrain`).
  for (const pack of packs.filter((candidate) => candidate.dispositions.length)) {
    for (const { id, name } of pack.deployments) {
      const record = deploymentRecords.get(id)
      deployments.push({
        id,
        name,
        description: null,
        ...(record ? vsDataZones(record) : { zones: [], attackerTerritory: null, objectives: [] }),
      })
    }
    const deploymentsById = byId(deployments)
    const hasObjectiveSetups = pack.hasObjectiveSetups || pack.layouts.some((layout) => layout.objectiveSetup)
    for (const layout of pack.layouts) {
      const match = /^(.+) \/ (.+) - Layout ([ABC])$/.exec(layout.name)
      if (!match) continue
      const left = routeSlug(match[1]!)
      const right = routeSlug(match[2]!)
      const variant = match[3]!.charCodeAt(0) - 64
      const record = layoutRecords.get(layout.id)
      const deploymentId = layout.deployments.length === 1 ? layout.deployments[0]! : null
      const deployment = deploymentId ? deploymentsById.get(deploymentId) : undefined
      let geometry = record ? vsDataGeometry(record) : null
      const objectives = geometry && deployment?.zones.length ? missionObjectives(layout.objectiveSetup, geometry, deployment) : null
      if (geometry && objectives) geometry = withCentral(geometry, objectives)
      // The layout's card prints how deep its deployment zones run, which VS Data keeps as the zones themselves.
      if (geometry && deployment?.zones.length) geometry = { ...geometry, measurements: zoneDepths(deployment.zones, geometry.board) }
      // The kit letters key the pieces to the instructions only when each letter marks the pair of pieces it names.
      if (geometry && unpairedKitLetters(geometry).length)
        geometry = { ...geometry, areas: geometry.areas.map((area) => ({ ...area, markers: [] })) }
      terrainLayouts.push({
        id: layout.id,
        name: layout.name,
        description: null,
        matchupId: `${left}-vs-${right}`,
        variant,
        deploymentId,
        pieces: [],
        geometry,
        ...(hasObjectiveSetups ? { objectives } : {}),
        ...(objectives && layout.objectiveSetup ? { objectiveSource: layout.objectiveSetup.source } : {}),
      })
    }
  }
  return {
    deployments: deployments.sort((a, b) => compareText(a.name, b.name)),
    terrainLayouts: terrainLayouts.sort((a, b) => compareText(a.name, b.name)),
  }
}

import { routeSlug } from '../core/slug'
import { compareText } from '../core/text'
import { byId, countBy } from '../core/collections'
import type { Deployment, MissionObjective, ObjectivePlayer, TerrainGeometry, TerrainLayout } from '../contracts/terrain'
import { terrainMatchupIds } from '../contracts/terrainReference'
import type { VsDataMissionPack, VsDataTerrain } from '../shared/vsData'
import { objectiveTerrainMarkers, pointInPolygon } from '../shared/terrainObjectives'
import { KIT_LETTERS, vsDataGeometry, vsDataZones, zoneDepths, type VsDataDeploymentMap, type VsDataLayout } from './vsDataTerrain'

type ObjectiveSetup = NonNullable<VsDataMissionPack['layouts'][number]['objectiveSetup']>

function missionObjectives(setup: ObjectiveSetup, geometry: TerrainGeometry, record: VsDataLayout, deployment: Deployment | undefined) {
  const { width, height } = geometry.board
  const markers = objectiveTerrainMarkers(geometry)
  if (markers.some(({ position }) => position.x < 0 || position.x > width || position.y < 0 || position.y > height)) return null
  const assigned = setup.markers
  const areas = byId(record.areas)
  const objectives = assigned
    ? markers.flatMap(({ key: id, position }): MissionObjective[] => {
        // The published marker ID can differ from the terrain key a saved battle holds for its host.
        const markerId = areas.get(id)?.objective?.id ?? id
        const role = Object.hasOwn(assigned, markerId) ? assigned[markerId] : undefined
        return role ? [{ id, position, ...role }] : []
      })
    : legacyMissionObjectives(setup, markers, geometry.board, deployment)
  if (!objectives || objectives.length !== markers.length || (assigned && Object.keys(assigned).length !== markers.length)) return null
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

/**
 * A marker in a deployment zone is that player's home, the ones nearest the board's centre are central, and the rest
 * are expansions owned by the territory they stand in; null when the markers cannot be read as that setup.
 */
function legacyMissionObjectives(
  setup: ObjectiveSetup,
  markers: ReturnType<typeof objectiveTerrainMarkers>,
  { width, height }: TerrainGeometry['board'],
  deployment: Deployment | undefined,
): MissionObjective[] | null {
  const territory = deployment?.attackerTerritory
  if (!deployment?.zones.length || !territory) return null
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
  return markers.map(({ key: id, position }, index): MissionObjective => {
    const home = homes[index]
    if (home === 'attacker' || home === 'defender') return { id, position, type: 'home', player: home }
    if (central.has(index)) return { id, position, type: 'central' }
    // Control is decided during play.
    return { id, position, type: 'expansion', player: pointInPolygon(position, territory) ? 'attacker' : 'defender' }
  })
}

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

/** Each with how many pieces it marks. */
export function unpairedKitLetters(geometry: TerrainGeometry) {
  const marked = countBy(
    geometry.areas.flatMap((area) => area.markers),
    (marker) => marker.label,
  )
  return KIT_LETTERS.map((letter) => ({ letter, pieces: marked.get(letter) ?? 0 })).filter(({ pieces }) => pieces !== 2)
}

function matchupsByLayout(pack: VsDataMissionPack) {
  // The battle API takes the disposition slugs exposed by vsDataMissions.
  const slugs = new Map(pack.dispositions.map(({ id, name }) => [id, routeSlug(name)]))
  const result = new Map<string, string | null>()
  for (const { pairings } of pack.primaries) {
    for (const { friendly, opposition, layouts } of pairings) {
      const left = slugs.get(friendly)
      const right = slugs.get(opposition)
      const matchup = left && right ? terrainMatchupIds([left, right])[0]! : null
      for (const id of layouts) result.set(id, result.has(id) && result.get(id) !== matchup ? null : matchup)
    }
  }
  return result
}

function legacyLayoutLabel(name: string) {
  const match = /^(.+) \/ (.+) - Layout ([ABC])$/.exec(name)
  return (
    match && {
      matchupId: terrainMatchupIds([routeSlug(match[1]!), routeSlug(match[2]!)])[0]!,
      variant: match[3]!.charCodeAt(0) - 64,
    }
  )
}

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
    const matchups = matchupsByLayout(pack)
    const hasObjectiveSetups = pack.hasObjectiveSetups || pack.layouts.some((layout) => layout.objectiveSetup)
    for (const layout of pack.layouts) {
      const matchup = matchups.get(layout.id)
      // An unreadable or conflicting pairing is reported as a missing layout by terrainLosses.
      if (matchup === null) continue
      const legacy = layout.variant === undefined || !matchup ? legacyLayoutLabel(layout.name) : null
      const matchupId = matchup ?? legacy?.matchupId
      if (!matchupId) continue
      const variant = layout.variant ?? legacy?.variant ?? null
      const record = layoutRecords.get(layout.id)
      const deploymentId = layout.deployments.length === 1 ? layout.deployments[0]! : null
      const deployment = deploymentId ? deploymentsById.get(deploymentId) : undefined
      let geometry = record ? vsDataGeometry(record) : null
      const objectives =
        geometry && record && layout.objectiveSetup ? missionObjectives(layout.objectiveSetup, geometry, record, deployment) : null
      if (geometry && objectives) geometry = withCentral(geometry, objectives)
      // The layout's card prints how deep its deployment zones run, which VS Data keeps only as the zones themselves.
      if (geometry && deployment?.zones.length) geometry = { ...geometry, measurements: zoneDepths(deployment.zones, geometry.board) }
      // The kit letters key the pieces to the instructions only when each letter marks the pair of pieces it names.
      if (geometry && unpairedKitLetters(geometry).length)
        geometry = { ...geometry, areas: geometry.areas.map((area) => ({ ...area, markers: [] })) }
      terrainLayouts.push({
        id: layout.id,
        name: layout.name,
        description: null,
        matchupId,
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
    terrainLayouts: terrainLayouts.sort(
      (a, b) =>
        compareText(a.matchupId, b.matchupId) ||
        (a.variant ?? Number.MAX_SAFE_INTEGER) - (b.variant ?? Number.MAX_SAFE_INTEGER) ||
        compareText(a.name, b.name),
    ),
  }
}

import { COMBAT_PATROL_MATCHUP_ID, COMBAT_PATROL_PACK_ID, type Deployment, type TerrainLayout } from '../contracts/terrain'
import { compareText } from '../core/text'
import type { VsDataMissionPack, VsDataTerrain } from '../shared/vsData'
import { vsDataGeometry, vsDataZones } from './vsDataTerrain'

const BOARD = { width: 44, height: 30 }

/** The Combat Patrol battlefields: the pack's deployments and mission layouts, drawn from VS Data's terrain records. */
export function combatPatrolTerrain(packs: readonly VsDataMissionPack[], records: readonly VsDataTerrain[]) {
  const pack = packs.find((candidate) => candidate.id === COMBAT_PATROL_PACK_ID)
  if (!pack) return { deployments: [], terrainLayouts: [] }
  const onBoard = (record: VsDataTerrain) => record.board.width === BOARD.width && record.board.height === BOARD.height

  const deployments = pack.deployments.flatMap(({ id, name }): Deployment[] => {
    const record = records.find((candidate) => candidate.kind === 'deployment-map' && candidate.id === id)
    if (record?.kind !== 'deployment-map' || !onBoard(record) || record.zones.length !== 2) return []
    return [{ id, name, description: null, ...vsDataZones(record) }]
  })
  const terrainLayouts = pack.layouts.flatMap(({ id, name, deployments: permitted }): TerrainLayout[] => {
    const letter = /^Mission Layout ([ABC])$/.exec(name)?.[1]
    const deployment = permitted.length === 1 ? deployments.find((entry) => entry.id === permitted[0]) : undefined
    if (!letter || !deployment) return []
    const record = records.find((candidate) => candidate.kind === 'terrain-layout' && candidate.id === id)
    const geometry = record?.kind === 'terrain-layout' && onBoard(record) ? vsDataGeometry(record) : null
    return [
      {
        id,
        name,
        description: null,
        matchupId: COMBAT_PATROL_MATCHUP_ID,
        variant: letter.charCodeAt(0) - 64,
        deploymentId: deployment.id,
        pieces: [],
        // The pack's maps letter a kit's pieces differently from the pieces' own AB to GH names.
        geometry: geometry && { ...geometry, areas: geometry.areas.map((area) => ({ ...area, markers: [] })) },
      },
    ]
  })
  return { deployments, terrainLayouts: terrainLayouts.sort((a, b) => compareText(a.name, b.name)) }
}

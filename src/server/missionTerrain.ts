import fs from 'node:fs'
import path from 'node:path'
import { routeSlug } from '../core/slug'
import { compareText, joinKey } from '../core/text'
import { byId, countBy } from '../core/collections'
import type { Deployment, MissionObjective, ObjectivePlayer, Point, TerrainLayout } from '../contracts/terrain'
import type { VsDataMissionPack } from '../shared/vsData'
import { objectiveTerrainMarkers, pointInPolygon } from '../shared/terrainObjectives'
import { battlemasterLayoutGeometry } from './rulesTerrain'

type BattlemasterCatalog = { layouts?: { id?: string }[] }
type BattlemasterSlot = { archetypeA?: string; archetypeB?: string; slotIndex?: number }
type BattlemasterLayout = {
  layout?: { chapterApprovedSlot?: BattlemasterSlot }
  deployment?: {
    name?: string
    board?: { widthIn?: number; heightIn?: number }
    zones?: { role?: string; points?: Point[] }[]
    territories?: { role?: string; points?: Point[] }[]
    objectives?: { center?: Point }[]
  }
}

function battlemasterSlots(directory: string) {
  const file = path.join(directory, 'catalog.json')
  const slots = new Map<string, { id: string; deployment: Deployment | null } | null>()
  const deployments = new Map<string, Deployment | null>()
  if (!fs.existsSync(file)) return { slots, deployments }
  const catalog = JSON.parse(fs.readFileSync(file, 'utf8')) as BattlemasterCatalog
  for (const { id } of catalog.layouts ?? []) {
    if (!id?.match(/^terrain-[0-9a-f-]+$/)) continue
    const detailFile = path.join(directory, 'layouts', `${id}.json`)
    if (!fs.existsSync(detailFile)) continue
    const detail = JSON.parse(fs.readFileSync(detailFile, 'utf8')) as BattlemasterLayout
    const slot = detail.layout?.chapterApprovedSlot
    if (!slot?.archetypeA || !slot.archetypeB || ![1, 2, 3].includes(slot.slotIndex ?? 0)) continue
    const key = [...[slot.archetypeA, slot.archetypeB].sort(), slot.slotIndex].join('|')
    let slotDeployment: Deployment | null = null
    const deployment = detail.deployment
    if (deployment?.name && deployment.board?.widthIn === 60 && deployment.board.heightIn === 44) {
      const zones =
        deployment.zones?.flatMap((zone) =>
          (zone.role === 'attacker' || zone.role === 'defender') && zone.points?.length && zone.points.every(validPoint)
            ? [
                {
                  player: zone.role,
                  name: `${zone.role === 'attacker' ? 'Attacker' : 'Defender'} Deployment`,
                  colour: zone.role === 'attacker' ? '#ef4444' : '#3b82f6',
                  points: zone.points.map(boardPoint),
                },
              ]
            : [],
        ) ?? []
      const objectives =
        deployment.objectives?.flatMap((objective) =>
          objective.center && validPoint(objective.center) ? [boardPoint(objective.center)] : [],
        ) ?? []
      const territory = deployment.territories?.length === 1 ? deployment.territories[0] : undefined
      const territoryPoints = territory?.role === 'attacker' ? (territory.points ?? []) : []
      const attackerTerritory = territoryPoints.length >= 3 && territoryPoints.every(validPoint) ? territoryPoints.map(boardPoint) : null
      if (zones.length === 2) {
        slotDeployment = { id: '', name: deployment.name, description: null, zones, attackerTerritory, objectives }
      }
      if (slotDeployment && objectives.length === 5) {
        const deploymentKey = joinKey(deployment.name)
        const previous = deployments.get(deploymentKey)
        deployments.set(
          deploymentKey,
          previous === undefined || JSON.stringify(previous) === JSON.stringify(slotDeployment) ? slotDeployment : null,
        )
      }
    }
    slots.set(key, slots.has(key) ? null : { id, deployment: slotDeployment })
  }
  return { slots, deployments }
}

const validPoint = (point: Point) => Number.isFinite(point.x) && Number.isFinite(point.y)
const boardPoint = (point: Point): Point => ({ x: point.x + 30, y: 22 - point.y })

function missionObjectives(
  setup: VsDataMissionPack['layouts'][number]['objectiveSetup'],
  source: ReturnType<typeof battlemasterLayoutGeometry>,
  deployment: Deployment | null,
): MissionObjective[] | null {
  if (!setup || !source?.objectiveCodes.size || !deployment?.attackerTerritory) return null
  const codes = countBy(source.objectiveCodes.values(), (code) => code)
  // Both footprints must be present to locate the shared central marker.
  if ((codes.has('c1') || codes.has('c2')) && (codes.get('c1') !== 1 || codes.get('c2') !== 1)) return null
  const territory = deployment.attackerTerritory
  const { width, height } = source.geometry.board
  // The Battlemaster lite marker coordinates use the 60 by 44 inch board frame.
  if (width !== 60 || height !== 44) return null
  const markers = objectiveTerrainMarkers(source.geometry)
  const objectives: MissionObjective[] = []
  for (const { key: id, position, central } of markers) {
    if (position.x < 0 || position.x > width || position.y < 0 || position.y > height) return null
    if (central) {
      objectives.push({ id, position, type: 'central' })
      continue
    }
    const code = source.objectiveCodes.get(id)
    if (code === 'n') {
      // The player's territory identifies their expansion marker. Control is decided during play.
      objectives.push({ id, position, type: 'expansion', player: pointInPolygon(position, territory) ? 'attacker' : 'defender' })
      continue
    }
    const zones = deployment.zones.filter((zone) => pointInPolygon(position, zone.points))
    const player = zones.length === 1 ? zones[0]?.player : undefined
    if (!code?.startsWith('h') || (player !== 'attacker' && player !== 'defender')) return null
    objectives.push({ id, position, type: 'home', player })
  }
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

/** Each mission pack's deployments and layouts, by their VS Data IDs, drawn with Battlemaster's geometry for their names. */
export function missionTerrain(packs: readonly VsDataMissionPack[], battlemasterDirectory: string) {
  const deployments: Deployment[] = []
  const terrainLayouts: TerrainLayout[] = []
  const battlemaster = battlemasterSlots(battlemasterDirectory)
  // Combat Patrol's battlefields are its own (`combatPatrolTerrain`).
  for (const pack of packs.filter((candidate) => candidate.dispositions.length)) {
    for (const { id, name } of pack.deployments) {
      const geometry = battlemaster.deployments.get(joinKey(name))
      deployments.push({
        id,
        name,
        description: null,
        zones: geometry?.zones ?? [],
        attackerTerritory: geometry?.attackerTerritory ?? null,
        objectives: geometry?.objectives ?? [],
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
      const slot = battlemaster.slots.get([...[left, right].sort(), variant].join('|'))
      const battlefield = slot ? battlemasterLayoutGeometry(battlemasterDirectory, slot.id) : null
      const source = battlefield?.geometry ?? null
      const deploymentId = layout.deployments.length === 1 ? layout.deployments[0]! : null
      const name = deploymentId ? deploymentsById.get(deploymentId)?.name : undefined
      const slotDeployment = slot?.deployment
      const deployment = name && slotDeployment && joinKey(name) === joinKey(slotDeployment.name) ? slotDeployment : null
      const objectives = missionObjectives(layout.objectiveSetup, battlefield, deployment)
      const markers = source?.areas.flatMap((area) => area.markers) ?? []
      const geometry =
        source && ['AB', 'CD', 'EF', 'GH'].some((label) => markers.filter((marker) => marker.label === label).length !== 2)
          ? { ...source, areas: source.areas.map((area) => ({ ...area, markers: [] })) }
          : source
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

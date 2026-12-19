import { toBase64Url } from '../core/base64'
import { canonicalJson, compareText } from '../core/text'
import type { Deployment, TerrainGeometry, TerrainLayout, TerrainTemplate } from '../contracts/terrain'

/** Each value as its canonical JSON, in a fixed order, for collections whose order means nothing. */
const unordered = <T>(values: readonly T[]) => values.map((value) => canonicalJson(value)).toSorted(compareText)

/**
 * Every terrain area as drawn, grouped as the layout groups them, with no ID, name, label or measurement. A group's
 * footprints, and the objectives sharing a marker, are told apart by what they hold rather than by their source IDs.
 */
function terrain(geometry: TerrainGeometry) {
  const sharing = new Map<string, unknown[]>()
  for (const { objective } of geometry.areas)
    if (objective?.group) sharing.set(objective.group, [...(sharing.get(objective.group) ?? []), objective.position])
  const areas = new Map<string, string[]>()
  geometry.areas.forEach((area, index) => {
    const drawn = canonicalJson({
      points: area.points,
      objective: area.objective
        ? {
            position: area.objective.position,
            central: Boolean(area.objective.central),
            sharedWith: area.objective.group ? unordered(sharing.get(area.objective.group)!) : null,
          }
        : null,
      parts: unordered(
        area.parts.map((part) => ({
          material: part.material,
          roof: part.roof,
          walls: unordered(part.walls.map((wall) => ({ points: wall.points, thickness: wall.thickness }))),
        })),
      ),
    })
    const group = area.group === null ? `area:${index}` : `group:${area.group}`
    areas.set(group, [...(areas.get(group) ?? []), drawn])
  })
  return { board: geometry.board, areas: unordered([...areas.values()].map((group) => group.toSorted(compareText))) }
}

/** A layout without exact geometry is drawn from its pieces and the templates they name. */
function sketch(layout: TerrainLayout, templates: readonly TerrainTemplate[]) {
  const shape = (templateId: string) => {
    const template = templates.find((each) => each.id === templateId)
    return template
      ? {
          kind: template.kind,
          points: template.points,
          features: unordered(
            template.features.map((feature) => ({
              points: templates.find((each) => each.id === feature.templateId)?.points ?? null,
              position: feature.position,
              rotation: feature.rotation,
              mirror: feature.mirror,
            })),
          ),
        }
      : null
  }
  const piece = (each: TerrainLayout['pieces'][number]): unknown => ({
    type: each.type,
    shape: shape(each.templateId),
    position: each.position,
    rotation: each.rotation,
    mirror: each.mirror,
    within: unordered(layout.pieces.filter((child) => child.parentAreaId === each.id).map(piece)),
  })
  return unordered(layout.pieces.filter((each) => !each.parentAreaId).map(piece))
}

/**
 * The battlefield a deployment plan's models stand on, as the planner draws it: the board, its terrain, the confirmed
 * objectives, and the deployment's zones, territory and markers. Names, IDs, sources and measurements are left out,
 * so only a change to the board itself changes it.
 */
function plannedBattlefield(layout: TerrainLayout, deployment: Deployment | undefined, templates: readonly TerrainTemplate[]) {
  return {
    terrain: layout.geometry ? terrain(layout.geometry) : { sketch: sketch(layout, templates) },
    objectives: layout.objectives
      ? unordered(
          layout.objectives.map((objective) => ({
            type: objective.type,
            player: objective.type === 'central' ? null : objective.player,
            position: objective.position,
          })),
        )
      : null,
    deployment: deployment
      ? {
          zones: unordered(deployment.zones.map((zone) => ({ player: zone.player, points: zone.points }))),
          attackerTerritory: deployment.attackerTerritory,
          objectives: unordered(deployment.objectives),
        }
      : null,
  }
}

/**
 * A fingerprint of the battlefield a deployment plan was placed on (`plannedBattlefield`), which the device that drew it
 * and the server compute alike, so a plan reopened on a revised layout can tell. Unpadded base64url SHA-256. Saved
 * plans and `LEGACY_PLAN_BATTLEFIELDS` hold these, so changing what it covers reads every saved plan as stale.
 */
export async function battlefieldDigest(layout: TerrainLayout, deployment: Deployment | undefined, templates: readonly TerrainTemplate[]) {
  const bytes = new TextEncoder().encode(canonicalJson(plannedBattlefield(layout, deployment, templates)))
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}

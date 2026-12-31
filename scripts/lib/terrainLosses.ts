import { COMBAT_PATROL_MATCHUP_ID, COMBAT_PATROL_PACK_ID, type TerrainGeometry, type TerrainLayout } from '../../src/contracts/terrain'
import { terrainLayoutLabel, terrainMatchupIds } from '../../src/contracts/terrainReference'
import { byId, countBy } from '../../src/core/collections'
import { segmentDistance } from '../../src/core/deploymentSight'
import { routeSlug } from '../../src/core/slug'
import { combatPatrolTerrain } from '../../src/server/combatPatrolTerrain'
import { COLOSSEUMS, kotcTerrain } from '../../src/server/kotcTerrain'
import { missionTerrain, unpairedKitLetters } from '../../src/server/missionTerrain'
import { vsDataGeometry, type VsDataLayout } from '../../src/server/vsDataTerrain'
import type { VsDataMissionPack, VsDataSummariesFile } from '../../src/shared/vsData'

/**
 * Their cards print no distance to them or the piece opposite, each looked up on its page (richardsolomou/vs-data-tools#559), so
 * they draw worked-out ones.
 */
const UNMEASURED = new Set([
  'chapter-approved-2026-2027.disruption-disruption-layout-a area-4',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-b area-1',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-b area-9',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-c area-15',
  'chapter-approved-2026-2027.purge-the-foe-reconnaissance-layout-b area-6',
  'chapter-approved-2026-2027.purge-the-foe-reconnaissance-layout-b area-14',
  'chapter-approved-2026-2027.reconnaissance-reconnaissance-layout-b area-3',
])

/** A card prints whole inches, so its distance can end this far from the traced piece. */
const WHOLE_INCH_MISS = 0.5

/**
 * The loaders leave out what they cannot read, so what should be there comes from the mission packs, their matchups and the
 * pieces their other layouts place.
 */
export function terrainLosses({ missionPacks, terrain }: Pick<VsDataSummariesFile, 'missionPacks' | 'terrain'>): string[] {
  const missions = missionTerrain(missionPacks, terrain)
  const patrol = combatPatrolTerrain(missionPacks, terrain)
  const colosseums = new Set(
    kotcTerrain(terrain).flatMap(({ deployment, layout }) =>
      layout.geometry?.areas.length && deployment.zones.length === 2 ? [layout.id] : [],
    ),
  )
  const layouts = byId([...missions.terrainLayouts, ...patrol.terrainLayouts])
  const deployments = byId([...missions.deployments, ...patrol.deployments])
  const records = byId(terrain.filter((record): record is VsDataLayout => record.kind === 'terrain-layout'))

  return [
    ...(missionPacks.some(isChapterApproved) ? [] : ['no mission pack lists the Chapter Approved force dispositions']),
    ...(missionPacks.some(({ id }) => id === COMBAT_PATROL_PACK_ID) ? [] : [`no mission pack is ${COMBAT_PATROL_PACK_ID}`]),
    ...COLOSSEUMS.filter((id) => !colosseums.has(id)).map((id) => `${id}: no pieces and deployment zones are drawn`),
    ...missionPacks.flatMap((pack) => [
      ...unlistedLayouts(
        pack,
        pack.layouts.flatMap(({ id }) => layouts.get(id) ?? []),
      ),
      ...pack.deployments.flatMap(({ id }) => {
        const deployment = deployments.get(id)
        return deployment?.zones.length === 2 && deployment.attackerTerritory ? [] : [`${id}: no deployment zones and territory are drawn`]
      }),
      ...missingPieces(pack.layouts.flatMap(({ id }) => layouts.get(id) ?? [])),
      ...pack.layouts.flatMap(({ id }) => {
        const layout = layouts.get(id)
        if (!layout?.geometry) return [`${id}: no battlefield is drawn`]
        const { geometry } = layout
        const distances = geometry.areas.flatMap((area) => cardDistanceLosses(id, area))
        if (!isChapterApproved(pack)) return distances
        return [
          ...(layout.objectives ? [] : [`${id}: its objectives do not make the setup the mission pack publishes`]),
          // Read from the record, since the loader drops every letter of a layout once one of them is unpaired.
          ...unpairedKitLetters(vsDataGeometry(records.get(id)!)).map(
            ({ letter, pieces }) => `${id}: kit letter ${letter} marks ${pieces} of its 2 pieces`,
          ),
          ...distances,
        ]
      }),
    ]),
  ]
}

const isChapterApproved = (pack: VsDataMissionPack) => pack.dispositions.length > 0

/** A, B and C for each pair of force dispositions. */
function unlistedLayouts(pack: VsDataMissionPack, layouts: TerrainLayout[]) {
  const variants = [1, 2, 3]
  const held = new Set(layouts.map(({ matchupId, variant }) => `${matchupId}:${variant}`))
  const expected = isChapterApproved(pack)
    ? pack.dispositions.flatMap(({ name: first }, index) =>
        pack.dispositions.slice(index).map(({ name: second }) => ({
          matchups: terrainMatchupIds([routeSlug(first), routeSlug(second)]),
          label: `${first} / ${second}`,
        })),
      )
    : pack.id === COMBAT_PATROL_PACK_ID
      ? [{ matchups: [COMBAT_PATROL_MATCHUP_ID], label: 'Combat Patrol' }]
      : []
  return expected.flatMap(({ matchups, label }) =>
    variants
      .filter((variant) => !matchups.some((matchup) => held.has(`${matchup}:${variant}`)))
      .map((variant) => `${pack.id}: no Layout ${terrainLayoutLabel(variant, 0)} for ${label}`),
  )
}

/** A pack's layouts are all set with one kit. */
function missingPieces(layouts: TerrainLayout[]) {
  const kits = layouts.flatMap(({ id, geometry }) =>
    geometry
      ? [
          {
            id,
            pieces: countBy(
              geometry.areas.flatMap((area) => area.parts),
              (part) => part.name,
            ),
          },
        ]
      : [],
  )
  return [...new Set(kits.flatMap(({ pieces }) => [...pieces.keys()]))].flatMap((name) => {
    const counts = kits.map(({ pieces }) => pieces.get(name) ?? 0).sort((left, right) => left - right)
    const usual = counts[Math.floor(counts.length / 2)]!
    return kits.flatMap(({ id, pieces }) => {
      const placed = pieces.get(name) ?? 0
      return placed < usual ? [`${id}: places ${placed} of the kit's ${usual} ${name} pieces`] : []
    })
  })
}

function cardDistanceLosses(id: string, area: TerrainGeometry['areas'][number]) {
  const printed = area.measurements.filter((measurement) => measurement.printed)
  if (!printed.length) return UNMEASURED.has(`${id} ${area.id}`) ? [] : [`${id}: no card distance places ${area.id} (${area.name})`]
  return printed.flatMap(({ from, to }) => {
    const off = Math.min(...area.points.map((point, index) => segmentDistance(to, point, area.points[(index + 1) % area.points.length]!)))
    if (off <= WHOLE_INCH_MISS) return []
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    return [`${id}: the ${length.toFixed(0)}″ card distance of ${area.id} (${area.name}) ends ${off.toFixed(2)}″ off the piece`]
  })
}

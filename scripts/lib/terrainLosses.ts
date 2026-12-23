import { COMBAT_PATROL_PACK_ID, type TerrainGeometry, type TerrainLayout } from '../../src/contracts/terrain'
import { byId, countBy } from '../../src/core/collections'
import { segmentDistance } from '../../src/core/deploymentSight'
import { combatPatrolTerrain } from '../../src/server/combatPatrolTerrain'
import { COLOSSEUMS, kotcTerrain } from '../../src/server/kotcTerrain'
import { missionTerrain, unpairedKitLetters } from '../../src/server/missionTerrain'
import { vsDataGeometry, type VsDataLayout } from '../../src/server/vsDataTerrain'
import type { VsDataMissionPack, VsDataSummariesFile } from '../../src/shared/vsData'

/**
 * Chapter Approved pieces VS Data has read no card distance for yet (richardsolomou/vs-data-tools#559), which draw
 * worked-out ones. A release may fill any of them in; drop its line here once one has.
 */
const UNMEASURED = new Set([
  'chapter-approved-2026-2027.disruption-disruption-layout-a area-4',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-b area-1',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-b area-9',
  'chapter-approved-2026-2027.disruption-reconnaissance-layout-c area-15',
  'chapter-approved-2026-2027.purge-the-foe-reconnaissance-layout-b area-6',
  'chapter-approved-2026-2027.purge-the-foe-reconnaissance-layout-b area-14',
  'chapter-approved-2026-2027.purge-the-foe-reconnaissance-layout-c area-1',
  'chapter-approved-2026-2027.reconnaissance-reconnaissance-layout-b area-3',
])

/** A card prints whole inches, so its distance can end this far from where the piece was traced; further is another place. */
const WHOLE_INCH_MISS = 0.5

/**
 * Everything a release's terrain is missing that a player would notice, one line each: a battlefield, a piece, a kit
 * letter, an objective setup, or a distance that puts a piece down. The loaders leave out what they cannot read, so what
 * should be there comes from the mission packs, the matchups their dispositions make and the pieces their other layouts
 * place.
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
      ...unlistedLayouts(pack),
      ...pack.deployments.flatMap(({ id }) => {
        const deployment = deployments.get(id)
        return deployment?.zones.length === 2 && deployment.attackerTerritory ? [] : [`${id}: no deployment zones and territory are drawn`]
      }),
      ...missingPieces(pack.layouts.flatMap(({ id }) => layouts.get(id) ?? [])),
      ...pack.layouts.flatMap(({ id }) => {
        const layout = layouts.get(id)
        if (!layout?.geometry) return [`${id}: no battlefield is drawn`]
        const { geometry } = layout
        if (!isChapterApproved(pack))
          return geometry.areas
            .filter((area) => !area.measurements.length)
            .map((area) => `${id}: no distance places ${area.id} (${area.name})`)
        return [
          ...(layout.objectives ? [] : [`${id}: its objectives do not make the setup the mission pack publishes`]),
          // Read from the record, since the loader drops every letter of a layout once one of them is unpaired.
          ...unpairedKitLetters(vsDataGeometry(records.get(id)!)).map(
            ({ letter, pieces }) => `${id}: kit letter ${letter} marks ${pieces} of its 2 pieces`,
          ),
          ...geometry.areas.flatMap((area) => cardDistanceLosses(id, area)),
        ]
      }),
    ]),
  ]
}

const isChapterApproved = (pack: VsDataMissionPack) => pack.dispositions.length > 0

/** The layouts a pack should list and does not: A, B and C, for each pair of force dispositions where it has them. */
function unlistedLayouts(pack: VsDataMissionPack) {
  const names = new Set(pack.layouts.map((layout) => layout.name))
  const variants = ['A', 'B', 'C']
  // The pack names each matchup once, in either order.
  const expected = isChapterApproved(pack)
    ? pack.dispositions.flatMap(({ name: first }, index) =>
        pack.dispositions
          .slice(index)
          .flatMap(({ name: second }) =>
            variants.map((variant) => [`${first} / ${second} - Layout ${variant}`, `${second} / ${first} - Layout ${variant}`]),
          ),
      )
    : pack.id === COMBAT_PATROL_PACK_ID
      ? variants.map((variant) => [`Mission Layout ${variant}`])
      : []
  return expected.filter((either) => !either.some((name) => names.has(name))).map(([name]) => `${pack.id}: no layout is named ${name}`)
}

/** The pieces a layout places fewer of than most of its pack's layouts, which are all set with one kit. */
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

/** What a piece's card distances lost: all of them, or one that ends off the piece it measures. */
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

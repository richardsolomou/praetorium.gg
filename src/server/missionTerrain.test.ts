import { describe, expect, it } from 'vitest'
import { missionTerrain } from './missionTerrain'
import { missionPack } from './vsData.fixtures'
import { area, deploymentMap, layoutRecord, rectangle } from './vsDataTerrain.fixtures'

const source = { title: 'Test Layout', page: '1' }
const distanceLayout = 'chapter-approved-2026-2027.purge-the-foe-disruption-layout-a'
const pack = (central: number, id = distanceLayout) =>
  missionPack({
    dispositions: [
      { id: 'purge-the-foe', name: 'Purge the Foe', aliases: [] },
      { id: 'disruption', name: 'Disruption', aliases: [] },
    ],
    deployments: [{ id: 'deployment', name: 'Hammer and Anvil', aliases: [] }],
    layouts: [
      {
        id,
        name: 'Purge the Foe / Disruption - Layout A',
        variant: 1,
        aliases: [],
        deployments: ['deployment'],
        objectiveSetup: { home: ['attacker', 'defender'], expansion: ['attacker', 'defender'], central, source },
      },
    ],
    primaries: [
      {
        id: 'primary',
        name: 'Primary',
        aliases: [],
        awards: [],
        pairings: [{ friendly: 'purge-the-foe', opposition: 'disruption', layouts: [id], deployments: ['deployment'] }],
      },
    ],
  })

describe('objective setups', () => {
  const outer = [
    area('area-1', { x: 10, y: 22 }, 'area-1'),
    area('area-2', { x: 50, y: 22 }, 'area-2'),
    area('area-3', { x: 22, y: 12 }, 'area-3'),
    area('area-4', { x: 38, y: 32 }, 'area-4'),
  ]
  const outerObjectives = [
    { id: 'area-1', type: 'home', player: 'attacker', position: { x: 10, y: 22 } },
    { id: 'area-2', type: 'home', player: 'defender', position: { x: 50, y: 22 } },
    { id: 'area-3', type: 'expansion', player: 'attacker', position: { x: 22, y: 12 } },
    { id: 'area-4', type: 'expansion', player: 'defender', position: { x: 38, y: 32 } },
  ]
  const layout = (central: number, ...inner: ReturnType<typeof area>[]) =>
    missionTerrain([pack(central)], [layoutRecord([...outer, ...inner], { id: distanceLayout }), deploymentMap()]).terrainLayouts[0]

  it('sorts a group marker the centre footprints share into the published setup, saved under its group', () => {
    const placed = layout(1, area('area-5', { x: 27, y: 22 }, 'group-center'), area('area-6', { x: 33, y: 22 }, 'group-center'))
    expect(placed?.objectiveSource).toEqual(source)
    expect(placed?.objectives).toEqual([...outerObjectives, { id: 'group-center', type: 'central', position: { x: 30, y: 22 } }])
    expect(placed?.geometry?.areas.map((entry) => entry.objective?.central)).toEqual([false, false, false, false, true, true])
  })

  it('keeps a marker two footprints share under the footprint its ID names, at their mean', () => {
    const placed = layout(1, area('area-5', { x: 27, y: 22 }, 'area-6'), area('area-6', { x: 33, y: 22 }, 'area-6'))
    expect(placed?.objectives?.at(-1)).toEqual({ id: 'area-6', type: 'central', position: { x: 30, y: 22 } })
    expect(placed?.geometry?.areas.map((entry) => entry.objective && entry.id)).toEqual([
      'area-1',
      'area-2',
      'area-3',
      'area-4',
      null,
      'area-6',
    ])
  })

  it('takes the markers nearest the centre as central ones', () => {
    const placed = layout(2, area('area-5', { x: 27, y: 22 }, 'area-5'), area('area-6', { x: 33, y: 22 }, 'area-6'))
    expect(placed?.objectives?.slice(4)).toEqual([
      { id: 'area-5', type: 'central', position: { x: 27, y: 22 } },
      { id: 'area-6', type: 'central', position: { x: 33, y: 22 } },
    ])
  })

  it('uses published roles by marker ID, retaining the terrain key a saved battle holds', () => {
    const mission = pack(1, 'layout-a')
    const member = mission.layouts[0]!
    member.objectiveSetup!.markers = {
      'area-1': { type: 'home', player: 'attacker' },
      'area-2': { type: 'home', player: 'defender' },
      'area-3': { type: 'expansion', player: 'attacker' },
      'nearest-marker': { type: 'expansion', player: 'defender' },
      'other-marker': { type: 'central' },
    }
    const geometry = layoutRecord([
      ...outer.slice(0, 3),
      area('area-4', { x: 31, y: 22 }, 'nearest-marker'),
      area('area-5', { x: 38, y: 30 }, 'other-marker'),
    ])
    const records = [geometry, deploymentMap()]
    const placed = missionTerrain([mission], records).terrainLayouts[0]
    expect(placed?.objectives?.slice(3)).toEqual([
      { id: 'area-4', type: 'expansion', player: 'defender', position: { x: 31, y: 22 } },
      { id: 'area-5', type: 'central', position: { x: 38, y: 30 } },
    ])
    delete member.objectiveSetup!.markers['other-marker']
    expect(missionTerrain([mission], records).terrainLayouts[0]?.objectives).toBeNull()
  })

  it('places no objectives when the markers do not make the published setup', () => {
    const placed = layout(2, area('area-5', { x: 27, y: 22 }, 'group-center'), area('area-6', { x: 33, y: 22 }, 'group-center'))
    expect(placed?.objectives).toBeNull()
    expect(placed?.objectiveSource).toBeUndefined()
    expect(placed?.geometry?.areas.every((entry) => entry.objective?.central === undefined)).toBe(true)
  })

  it('places no objectives when a marker is off the board', () => {
    expect(layout(1, area('area-5', { x: 62, y: 22 }, 'area-5'))?.objectives).toBeNull()
  })

  it('requires typed marker roles for the other layouts', () => {
    const placed = missionTerrain([pack(0, 'layout-a')], [layoutRecord(outer), deploymentMap()]).terrainLayouts[0]
    expect(placed?.objectives).toBeNull()
  })
})

it('matches a renamed layout by ID in either pairing order and refuses a conflicting pairing', () => {
  const mission = pack(0, 'layout-a')
  mission.dispositions.push({ id: 'recon', name: 'Reconnaissance', aliases: [] })
  mission.layouts[0] = { ...mission.layouts[0]!, name: 'Scenario Two', variant: 2 }
  const pair = { friendly: 'purge-the-foe', opposition: 'recon', layouts: ['layout-a'], deployments: ['deployment'] }
  mission.primaries = [
    {
      id: 'primary',
      name: 'Primary',
      aliases: [],
      awards: [],
      pairings: [pair, { ...pair, friendly: 'recon', opposition: 'purge-the-foe' }],
    },
  ]
  expect(missionTerrain([mission], []).terrainLayouts[0]).toMatchObject({
    id: 'layout-a',
    name: 'Scenario Two',
    matchupId: 'purge-the-foe-vs-reconnaissance',
    variant: 2,
  })
  mission.primaries[0]!.pairings.push({ ...pair, opposition: 'purge-the-foe' })
  mission.layouts[0].name = 'Purge the Foe / Reconnaissance - Layout B'
  expect(missionTerrain([mission], []).terrainLayouts).toEqual([])
  mission.primaries[0]!.pairings.pop()
  delete mission.layouts[0].variant
  expect(missionTerrain([mission], []).terrainLayouts).toEqual([])
})

it('leaves a layout unlabelled when a kit letter does not mark two pieces', () => {
  const placed = missionTerrain([pack(0, 'layout-a')], [layoutRecord([area('area-1', { x: 10, y: 10 }, undefined, ['Ruin AB'])])])
    .terrainLayouts[0]
  expect(placed?.geometry?.areas[0]).toMatchObject({ name: 'Ruin AB', markers: [] })
})

describe('deployments', () => {
  it('draws zones and the attacker territory from the deployment map the pack names', () => {
    expect(missionTerrain([pack(0)], [deploymentMap()]).deployments[0]).toMatchObject({
      zones: [
        { player: 'attacker', name: 'Attacker Deployment', points: rectangle(0, 15) },
        { player: 'defender', name: 'Defender Deployment', points: rectangle(45, 60) },
      ],
      attackerTerritory: rectangle(0, 30),
    })
  })

  it('leaves the territory absent when the map gives only the defender’s', () => {
    expect(
      missionTerrain([pack(0)], [deploymentMap({ territories: [{ role: 'defender', points: rectangle(30, 60) }] })]).deployments[0]
        ?.attackerTerritory,
    ).toBeNull()
  })

  it('keeps a deployment with no map, without inventing its zones', () => {
    expect(missionTerrain([pack(0)], []).deployments[0]).toMatchObject({ zones: [], attackerTerritory: null, objectives: [] })
  })
})

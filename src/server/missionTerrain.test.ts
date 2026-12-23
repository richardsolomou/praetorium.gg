import { describe, expect, it } from 'vitest'
import { missionTerrain } from './missionTerrain'
import { missionPack } from './vsData.fixtures'
import type { VsDataTerrain } from '../shared/vsData'

type Point = { x: number; y: number }
const rectangle = (left: number, right: number): Point[] => [
  { x: left, y: 0 },
  { x: right, y: 0 },
  { x: right, y: 44 },
  { x: left, y: 44 },
]
const deploymentMap = (
  territories: { role: 'attacker' | 'defender'; points: Point[] }[] = [{ role: 'attacker', points: rectangle(0, 30) }],
): VsDataTerrain => ({
  formatVersion: 1,
  kind: 'deployment-map',
  id: 'deployment',
  name: 'Hammer and Anvil',
  provenance: {},
  board: { width: 60, height: 44 },
  zones: [
    { role: 'attacker', points: rectangle(0, 15) },
    { role: 'defender', points: rectangle(45, 60) },
  ],
  territories,
  objectives: [],
})
/** A 5″ by 3″ footprint centred on `at`, holding the named pieces and, given an ID, the objective at its centre. */
const area = (id: string, at: Point, objective?: string, parts: string[] = ['Ruin corner']) => ({
  id,
  footprint: { at: { x: at.x - 2.5, y: at.y - 1.5 }, width: 5, height: 3, rotation: 0 },
  outline: [
    { x: 0, y: 0 },
    { x: 5, y: 0 },
    { x: 5, y: 3 },
    { x: 0, y: 3 },
  ],
  group: null,
  objective: objective ? { id: objective, at: { x: 2.5, y: 1.5 } } : null,
  parts: parts.map((name, index) => ({
    id: `${id}-part-${index + 1}`,
    name,
    density: 'dense',
    at: { x: 0, y: 0 },
    rotation: 0,
    mirror: false,
    roof: null,
    walls: [
      {
        id: `${id}-part-${index + 1}-wall-1`,
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
        ],
        thickness: 0.25,
      },
    ],
  })),
})
const layoutRecord = (areas: ReturnType<typeof area>[]): VsDataTerrain => ({
  formatVersion: 1,
  kind: 'terrain-layout',
  id: 'layout-a',
  name: 'Purge the Foe / Reconnaissance - Layout A',
  provenance: {},
  board: { width: 60, height: 44 },
  areas,
})
const source = { title: 'Test Layout', page: '1' }
const pack = (central: number) =>
  missionPack({
    dispositions: [{ id: 'purge-the-foe', name: 'Purge the Foe', aliases: [] }],
    deployments: [{ id: 'deployment', name: 'Hammer and Anvil', aliases: [] }],
    layouts: [
      {
        id: 'layout-a',
        name: 'Purge the Foe / Reconnaissance - Layout A',
        aliases: [],
        deployments: ['deployment'],
        objectiveSetup: { home: ['attacker', 'defender'], expansion: ['attacker', 'defender'], central, source },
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
    missionTerrain([pack(central)], [layoutRecord([...outer, ...inner]), deploymentMap()]).terrainLayouts[0]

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

  it('places no objectives when the markers do not make the published setup', () => {
    const placed = layout(2, area('area-5', { x: 27, y: 22 }, 'group-center'), area('area-6', { x: 33, y: 22 }, 'group-center'))
    expect(placed?.objectives).toBeNull()
    expect(placed?.objectiveSource).toBeUndefined()
    expect(placed?.geometry?.areas.every((entry) => entry.objective?.central === undefined)).toBe(true)
  })

  it('places no objectives when a marker is off the board', () => {
    expect(layout(1, area('area-5', { x: 62, y: 22 }, 'area-5'))?.objectives).toBeNull()
  })
})

it('leaves a layout unlabelled when a kit letter does not mark two pieces', () => {
  const placed = missionTerrain([pack(0)], [layoutRecord([area('area-1', { x: 10, y: 10 }, undefined, ['Ruin AB'])])]).terrainLayouts[0]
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
      missionTerrain([pack(0)], [deploymentMap([{ role: 'defender', points: rectangle(30, 60) }])]).deployments[0]?.attackerTerritory,
    ).toBeNull()
  })

  it('keeps a deployment with no map, without inventing its zones', () => {
    expect(missionTerrain([pack(0)], []).deployments[0]).toMatchObject({ zones: [], attackerTerritory: null, objectives: [] })
  })
})

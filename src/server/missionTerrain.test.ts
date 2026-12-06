import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { missionTerrain } from './missionTerrain'
import { missionPack } from './vsData.fixtures'
import { battlemasterGeometry } from './rulesTerrain'
import { vsDataMissionPackSchema } from '../shared/vsData'

let directory: string
const id = 'terrain-01234567-89ab-cdef-0123-456789abcdef'
const pack = missionPack({
  dispositions: [{ id: 'purge-the-foe', name: 'Purge the Foe', aliases: [] }],
  layouts: [{ id: 'layout-a', name: 'Purge the Foe / Reconnaissance - Layout A', aliases: [], deployments: [] }],
})

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-mission-terrain-'))
  fs.mkdirSync(path.join(directory, 'layouts'))
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ layouts: [{ id }] }))
  const part = (name: string) => ({
    name,
    material: 'solid',
    hasRoof: false,
    origin: { x: 0, y: 0 },
    rotationDeg: 0,
    mirroredX: false,
    mirroredY: false,
    boundsWidthIn: 5,
    boundsHeightIn: 3,
    outline: null,
    walls: [
      {
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
        ],
        thicknessIn: 0.25,
      },
    ],
  })
  fs.writeFileSync(
    path.join(directory, 'layouts', `${id}.json`),
    JSON.stringify({
      layout: { id, chapterApprovedSlot: { archetypeA: 'purge-the-foe', archetypeB: 'reconnaissance', slotIndex: 1 } },
      terrain: [
        {
          name: 'Area AB',
          footprint: { origin: { x: 0, y: 0 }, widthIn: 5, heightIn: 3, rotationDeg: 0 },
          outline: {
            points: [
              { x: 0, y: 0 },
              { x: 5, y: 0 },
              { x: 5, y: 3 },
            ],
          },
          parts: [part('AB')],
        },
      ],
    }),
  )
})

afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

it('leaves a layout unlabelled when a terrain letter does not appear twice', () => {
  expect(missionTerrain([pack], directory).terrainLayouts[0]?.geometry?.areas[0]?.markers).toEqual([])
})

it('keeps the shared geometry labelled when one layout drops its letters', () => {
  missionTerrain([pack], directory)
  expect(battlemasterGeometry(directory, id)?.areas[0]?.markers.map((marker) => marker.label)).toEqual(['AB'])
})

it.each([
  ['shared central marker', 'c1', 'c2', 1, [{ x: 30, y: 22 }]],
  [
    'separate central markers',
    'c',
    'c',
    2,
    [
      { x: 27, y: 22 },
      { x: 33, y: 22 },
    ],
  ],
  ['unverified layout', 'c1', 'c2', 2, null],
  ['incomplete shared central marker', 'c1', undefined, 1, null],
  ['off-board marker', 'c1', 'c2', 1, null],
  ['different terrain board frame', 'c1', 'c2', 1, null],
] as const)('uses the verified objective setup for a layout with %s', (fixture, first, second, central, centralPositions) => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const detail = JSON.parse(fs.readFileSync(file, 'utf8'))
  const slot = detail.layout.chapterApprovedSlot
  detail.layout.chapterApprovedDeploymentKey = 1
  if (fixture === 'different terrain board frame') detail.layout.board = { widthIn: 72, heightIn: 48 }
  const instances = [
    [0, -20, 0, 0, 0, 'hb'],
    [0, 20, 0, 0, 0, 'hr'],
    [0, -8, 10, 0, 0, 'n'],
    [0, fixture === 'off-board marker' ? 31 : 8, -10, 0, 0, 'n'],
    [0, -3, 0, 0, 0, first],
    [0, 3, 0, 0, 0, second],
  ] as const
  detail.terrain = instances.map(([, x, y]) => ({
    ...detail.terrain[0],
    footprint: { origin: { x: x - 2.5, y: y - 1.5 }, widthIn: 5, heightIn: 3, rotationDeg: 0 },
  }))
  const rectangle = (left: number, right: number) => [
    { x: left, y: -22 },
    { x: right, y: -22 },
    { x: right, y: 22 },
    { x: left, y: 22 },
  ]
  detail.deployment = {
    name: 'Hammer and Anvil',
    board: { widthIn: 60, heightIn: 44 },
    zones: [
      { role: 'attacker', points: rectangle(-30, -15) },
      { role: 'defender', points: rectangle(15, 30) },
    ],
    territories: [{ role: 'attacker', points: rectangle(-30, 0) }],
    objectives: Array.from({ length: 5 }, (_unused, index) => ({ center: { x: index, y: 0 } })),
  }
  fs.writeFileSync(file, JSON.stringify(detail))
  const secondId = 'terrain-bbcdef01-2345-6789-abcd-ef0123456789'
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ layouts: [{ id }, { id: secondId }] }))
  fs.writeFileSync(
    path.join(directory, 'layouts', `${secondId}.json`),
    JSON.stringify({
      ...detail,
      layout: { ...detail.layout, id: secondId, chapterApprovedSlot: { ...slot, slotIndex: 2 } },
      deployment: {
        ...detail.deployment,
        objectives: detail.deployment.objectives.map(({ center }: { center: { x: number; y: number } }) => ({
          center: { ...center, y: 1 },
        })),
      },
    }),
  )
  fs.writeFileSync(
    path.join(directory, 'layouts', `${id}.lite.json`),
    JSON.stringify({
      format: 'battlemaster.tts.chapter-approved-layout-lite',
      layout: { id, chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 1 },
      litePayload: {
        v: 1,
        k: 'bml',
        id,
        b: 'sf60x44',
        a: 'c',
        s: ['purge-the-foe', 'reconnaissance', 1, 1],
        i: instances.map(([piece, x, y, rotation, sides, code]) =>
          code === undefined ? [piece, x, y, rotation, sides] : [piece, x, y, rotation, sides, code],
        ),
      },
    }),
  )
  const source = { title: 'Test Layout', page: '1' }
  const typedPack = vsDataMissionPackSchema.parse({
    ...pack,
    deployments: [{ id: 'deployment', name: 'Hammer and Anvil' }],
    layouts: [
      {
        ...pack.layouts[0],
        deployments: ['deployment'],
        objectiveSetup: { home: ['attacker', 'defender'], expansion: ['attacker', 'defender'], central, source },
      },
    ],
  })
  const layout = missionTerrain([typedPack], directory).terrainLayouts[0]
  if (!centralPositions) {
    expect(layout?.objectives).toBeNull()
    return
  }
  expect(layout?.objectiveSource).toEqual(source)
  expect(layout?.objectives?.map(({ id: _id, ...objective }) => objective)).toEqual([
    { type: 'home', player: 'attacker', position: { x: 10, y: 22 } },
    { type: 'home', player: 'defender', position: { x: 50, y: 22 } },
    { type: 'expansion', player: 'attacker', position: { x: 22, y: 12 } },
    { type: 'expansion', player: 'defender', position: { x: 38, y: 32 } },
    ...centralPositions.map((position) => ({ type: 'central', position })),
  ])
})

describe('deployment territories', () => {
  const corner = (x: number, y: number) => [
    { x, y },
    { x: x + Math.sign(-x) * 6, y },
    { x, y: y + Math.sign(-y) * 6 },
  ]
  function attackerTerritory(territories: unknown) {
    const file = path.join(directory, 'layouts', `${id}.json`)
    const layout = JSON.parse(fs.readFileSync(file, 'utf8'))
    layout.deployment = {
      name: 'Hammer and Anvil',
      board: { widthIn: 60, heightIn: 44 },
      zones: [
        { role: 'attacker', points: corner(-30, 22) },
        { role: 'defender', points: corner(30, -22) },
      ],
      territories,
      objectives: Array.from({ length: 5 }, (_, index) => ({ center: { x: index, y: 0 } })),
    }
    fs.writeFileSync(file, JSON.stringify(layout))
    return missionTerrain([{ ...pack, deployments: [{ id: 'deployment', name: 'Hammer and Anvil', aliases: [] }] }], directory)
      .deployments[0]?.attackerTerritory
  }
  const westHalf = [
    { x: -30, y: 22 },
    { x: 0, y: 22 },
    { x: 0, y: -22 },
    { x: -30, y: -22 },
  ]

  it('places the attacker territory on the board', () => {
    expect(attackerTerritory([{ role: 'attacker', points: westHalf }])).toEqual([
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 44 },
      { x: 0, y: 44 },
    ])
  })

  it('leaves the territory absent when the source omits it', () => {
    expect(attackerTerritory(undefined)).toBeNull()
  })

  it('leaves the territory absent when the source gives only the defender half', () => {
    expect(attackerTerritory([{ role: 'defender', points: westHalf }])).toBeNull()
  })

  it('leaves the territory absent when the source gives more than one', () => {
    expect(
      attackerTerritory([
        { role: 'attacker', points: westHalf },
        { role: 'attacker', points: westHalf },
      ]),
    ).toBeNull()
  })
})

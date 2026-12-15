import { expect, it } from 'vitest'
import type { Deployment, TerrainLayout } from '../contracts/terrain'
import { battlefieldDigest } from './battlefieldDigest'

const square = (x: number, y: number, size = 6) => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
]
const area = (id: string, x: number, y: number, group: string | null): NonNullable<TerrainLayout['geometry']>['areas'][number] => ({
  id,
  name: `Ruin ${id}`,
  points: square(x, y),
  markers: [{ label: 'AB', position: { x, y } }],
  objective: null,
  group,
  measurements: [{ from: { x, y }, to: { x: 0, y } }],
  parts: [
    {
      id: `${id}-floor`,
      name: 'Ground floor',
      material: 'ruin',
      roof: null,
      walls: [
        {
          id: `${id}-north`,
          points: [
            { x, y },
            { x: x + 6, y },
          ],
          thickness: 0.25,
        },
        {
          id: `${id}-west`,
          points: [
            { x, y },
            { x, y: y + 6 },
          ],
          thickness: 0.25,
        },
      ],
    },
  ],
})
const layout: TerrainLayout = {
  id: 'pack.layout-a',
  name: 'Disruption / Disruption - Layout A',
  description: null,
  matchupId: 'disruption-vs-disruption',
  variant: 1,
  deploymentId: 'pack.crucible',
  pieces: [],
  geometry: {
    board: { width: 60, height: 44 },
    areas: [
      area('a', 10, 10, 'pair'),
      area('b', 18, 10, 'pair'),
      { ...area('c', 27, 19, null), objective: { position: { x: 30, y: 22 }, group: null, central: true } },
    ],
  },
  objectives: [
    { id: 'c', position: { x: 30, y: 22 }, type: 'central' },
    { id: 'h1', position: { x: 30, y: 4 }, type: 'home', player: 'attacker' },
  ],
  objectiveSource: { title: 'Chapter Approved', page: '12' },
}
const deployment: Deployment = {
  id: 'pack.crucible',
  name: 'Crucible of Battle',
  description: null,
  zones: [
    { player: 'attacker', name: 'Attacker Deployment', colour: '#ef4444', points: square(0, 0, 9) },
    { player: 'defender', name: 'Defender Deployment', colour: '#3b82f6', points: square(51, 35, 9) },
  ],
  attackerTerritory: square(0, 0, 22),
  objectives: [
    { x: 30, y: 4 },
    { x: 30, y: 40 },
  ],
}
const digest = (board: TerrainLayout, zones: Deployment = deployment) => battlefieldDigest(board, zones, [])

it('keeps a battlefield’s fingerprint whatever its names, IDs, labels, measurements or listing order', async () => {
  const [first, second, third] = layout.geometry!.areas
  const relisted: TerrainLayout = {
    ...layout,
    id: 'pack.layout-a-renamed',
    name: 'Renamed',
    objectiveSource: { title: 'Event Companion' },
    geometry: {
      board: layout.geometry!.board,
      areas: [third!, second!, first!].map((each, index) => ({
        ...each,
        id: `area-${index}`,
        name: `Area ${index}`,
        markers: [],
        measurements: [],
        group: each.group && 'renamed-pair',
        parts: each.parts.map((part) => ({ ...part, id: 'floor', name: 'Floor', walls: part.walls.toReversed() })),
      })),
    },
    objectives: layout.objectives!.toReversed().map((objective, index) => ({ ...objective, id: `objective-${index}` })),
  }
  const renamedZones: Deployment = {
    ...deployment,
    id: 'other',
    name: 'Other name',
    zones: deployment.zones.toReversed().map((zone) => ({ ...zone, name: 'Zone', colour: '#000' })),
    objectives: deployment.objectives.toReversed(),
  }
  expect(await digest(relisted, renamedZones)).toBe(await digest(layout))
})

it.each([
  [
    'a terrain footprint moves',
    {
      ...layout,
      geometry: { ...layout.geometry!, areas: layout.geometry!.areas.map((each, at) => (at ? each : { ...each, points: square(11, 10) })) },
    },
    deployment,
  ],
  [
    'two footprints stop forming one terrain area',
    { ...layout, geometry: { ...layout.geometry!, areas: layout.geometry!.areas.map((each) => ({ ...each, group: null })) } },
    deployment,
  ],
  [
    'a deployment zone moves',
    layout,
    { ...deployment, zones: [deployment.zones[0]!, { ...deployment.zones[1]!, points: square(51, 30, 9) }] },
  ],
  [
    'an objective is assigned to the other player',
    {
      ...layout,
      objectives: layout.objectives!.map((objective) =>
        objective.type === 'home' ? { ...objective, player: 'defender' as const } : objective,
      ),
    },
    deployment,
  ],
  ['the objectives can no longer be confirmed', { ...layout, objectives: null }, deployment],
])('changes a battlefield’s fingerprint when %s', async (_change, revised, revisedZones) => {
  expect(await digest(revised, revisedZones)).not.toBe(await digest(layout))
})

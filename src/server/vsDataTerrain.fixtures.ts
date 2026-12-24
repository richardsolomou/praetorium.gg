import type { Point } from '../contracts/terrain'
import type { VsDataDeploymentMap, VsDataLayout } from './vsDataTerrain'

/** The full height of a board from `left` to `right`. */
export const rectangle = (left: number, right: number, height = 44): Point[] => [
  { x: left, y: 0 },
  { x: right, y: 0 },
  { x: right, y: height },
  { x: left, y: height },
]

/** A map with 15″ zones at its short edges, and the attacker's territory the left half. */
export const deploymentMap = (parts: Partial<VsDataDeploymentMap> = {}): VsDataDeploymentMap => {
  const { width, height } = parts.board ?? { width: 60, height: 44 }
  return {
    formatVersion: 1,
    kind: 'deployment-map',
    id: 'deployment',
    name: 'Hammer and Anvil',
    provenance: {},
    board: { width, height },
    zones: [
      { role: 'attacker', points: rectangle(0, 15, height) },
      { role: 'defender', points: rectangle(width - 15, width, height) },
    ],
    territories: [{ role: 'attacker', points: rectangle(0, width / 2, height) }],
    objectives: [],
    ...parts,
  }
}

/** A 5″ by 3″ footprint centred on `at`, holding the named pieces and, given an ID, the objective at its centre. */
export const area = (id: string, at: Point, objective?: string, parts: string[] = ['Ruin corner']): VsDataLayout['areas'][number] => ({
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

export const layoutRecord = (areas: VsDataLayout['areas'], parts: Partial<VsDataLayout> = {}): VsDataLayout => ({
  formatVersion: 1,
  kind: 'terrain-layout',
  id: 'layout-a',
  name: 'Purge the Foe / Reconnaissance - Layout A',
  provenance: {},
  board: { width: 60, height: 44 },
  areas,
  ...parts,
})

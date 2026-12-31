import { expect, it } from 'vitest'
import { missionPack } from '../../src/server/vsData.fixtures'
import type { VsDataDeploymentMap, VsDataLayout } from '../../src/server/vsDataTerrain'
import { area, deploymentMap, layoutRecord } from '../../src/server/vsDataTerrain.fixtures'
import { terrainLosses } from './terrainLosses'

const variants = ['A', 'B', 'C']
const kit = ['Ruin AB', 'Ruin CD', 'Ruin EF', 'Ruin GH']
const patrolBoard = { width: 44, height: 30 }

/** A release with one matchup, Combat Patrol and both Colosseums, and nothing missing. */
const release = () => {
  const pieces = () =>
    [area('area-1', { x: 9.5, y: 22 }, 'area-1', kit), area('area-2', { x: 50.5, y: 22 }, 'area-2', kit)].map((piece, index) => ({
      ...piece,
      measurements: [{ from: { x: index ? 60 : 0, y: 20.5 }, to: { x: index ? 53 : 7, y: 20.5 }, approximate: false }],
    }))
  const layouts = [
    ...variants.map((variant) => layoutRecord(pieces(), { id: `ca-${variant}` })),
    ...variants.map((variant) =>
      layoutRecord(
        [
          {
            ...area('area-1', { x: 9.5, y: 9.5 }),
            measurements: [{ from: { x: 0, y: 8 }, to: { x: 7, y: 8 }, approximate: false }],
          },
        ],
        { id: `cp-${variant}`, board: patrolBoard },
      ),
    ),
    ...['1', '2'].map((version) =>
      layoutRecord([area('area-1', { x: 18, y: 18 })], {
        id: `king-of-the-colosseum-${version}`,
        deployments: ['ca-deployment'],
        board: { width: 36, height: 36 },
      }),
    ),
  ]
  return {
    layouts,
    deployments: [deploymentMap({ id: 'ca-deployment' }), deploymentMap({ id: 'cp-deployment', board: patrolBoard })],
    chapterApproved: missionPack({
      dispositions: [{ id: 'purge-the-foe', name: 'Purge the Foe', aliases: [] }],
      deployments: [{ id: 'ca-deployment', name: 'Hammer and Anvil', aliases: [] }],
      layouts: variants.map((variant, index) => ({
        id: `ca-${variant}`,
        name: `Purge the Foe / Purge the Foe - Layout ${variant}`,
        variant: index + 1,
        aliases: [],
        deployments: ['ca-deployment'],
        objectiveSetup: {
          home: ['attacker', 'defender'],
          expansion: [],
          central: 0,
          markers: {
            'area-1': { type: 'home', player: 'attacker' },
            'area-2': { type: 'home', player: 'defender' },
          },
          source: { title: 'Test Layout', page: '1' },
        },
      })),
      primaries: [
        {
          id: 'primary',
          aliases: [],
          name: 'Primary',
          awards: [],
          pairings: [
            {
              friendly: 'purge-the-foe',
              opposition: 'purge-the-foe',
              deployments: ['ca-deployment'],
              layouts: variants.map((variant) => `ca-${variant}`),
            },
          ],
        },
      ],
    }),
    combatPatrol: missionPack({
      id: 'combat-patrol',
      deployments: [{ id: 'cp-deployment', name: 'Combat Patrol Deployment A', aliases: [] }],
      layouts: variants.map((variant) => ({
        id: `cp-${variant}`,
        name: `Mission Layout ${variant}`,
        aliases: [],
        deployments: ['cp-deployment'],
      })),
    }),
  }
}
type Release = ReturnType<typeof release>
const losses = (change: (changed: Release) => void) => {
  const changed = release()
  change(changed)
  const terrain: (VsDataLayout | VsDataDeploymentMap)[] = [...changed.layouts, ...changed.deployments]
  return terrainLosses({ missionPacks: [changed.chapterApproved, changed.combatPatrol], terrain })
}
const without = (id: string) => (changed: Release) => {
  changed.layouts = changed.layouts.filter((layout) => layout.id !== id)
}
const firstPiece = ({ layouts }: Release) => layouts[0]!.areas[0]!

it('finds nothing missing from a whole release', () => {
  expect(losses(() => {})).toEqual([])
})

it('counts renamed layouts by their pairing and published variants', () => {
  expect(
    losses(({ chapterApproved }) => {
      chapterApproved.layouts.forEach((layout, index) => {
        layout.name = `Map ${index + 1}`
      })
    }),
  ).toEqual([])
})

it.each<[string, (changed: Release) => void, string]>([
  ['a battlefield', without('ca-B'), 'ca-B: no battlefield is drawn'],
  [
    'a battlefield its mission pack no longer lists either',
    (changed) => {
      without('ca-B')(changed)
      changed.chapterApproved.layouts.splice(1, 1)
    },
    'test-pack: no Layout B for Purge the Foe / Purge the Foe',
  ],
  ['a Combat Patrol map', ({ deployments }) => deployments.pop(), 'cp-deployment: no deployment zones and territory are drawn'],
  ['a Colosseum', without('king-of-the-colosseum-1'), 'king-of-the-colosseum-1: no pieces and deployment zones are drawn'],
  [
    'a Colosseum’s pieces',
    ({ layouts }) => (layouts.at(-1)!.areas = []),
    'king-of-the-colosseum-2: no pieces and deployment zones are drawn',
  ],
  ['a kit letter', (changed) => (firstPiece(changed).parts[0]!.name = 'Ruin'), 'ca-A: kit letter AB marks 1 of its 2 pieces'],
  ['an unlettered piece', ({ layouts }) => layouts[4]!.areas.pop(), "cp-B: places 0 of the kit's 1 Ruin corner pieces"],
  [
    'an objective',
    (changed) => (firstPiece(changed).objective = null),
    'ca-A: its objectives do not make the setup the mission pack publishes',
  ],
  [
    'a piece’s card distances',
    (changed) => (firstPiece(changed).measurements = []),
    'ca-A: no card distance places area-1 (Ruin AB, Ruin CD, Ruin EF and Ruin GH)',
  ],
  [
    'a Combat Patrol piece’s printed distances',
    ({ layouts }) => (layouts[3]!.areas[0]!.measurements = []),
    'cp-A: no card distance places area-1 (Ruin corner)',
  ],
  [
    'the piece a card distance ends on',
    (changed) => (firstPiece(changed).footprint.at.x += 2),
    'ca-A: the 7″ card distance of area-1 (Ruin AB, Ruin CD, Ruin EF and Ruin GH) ends 2.00″ off the piece',
  ],
])('names %s a release lost', (_, change, loss) => {
  expect(losses(change)).toContain(loss)
})

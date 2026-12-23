import { expect, it } from 'vitest'
import { combatPatrolTerrain } from './combatPatrolTerrain'
import { missionPack } from './vsData.fixtures'
import { area, deploymentMap, layoutRecord } from './vsDataTerrain.fixtures'

const board = { width: 44, height: 30 }
const pack = missionPack({
  id: 'combat-patrol',
  deployments: [{ id: 'deployment', name: 'Combat Patrol Deployment A', aliases: [] }],
  layouts: [{ id: 'layout-a', name: 'Mission Layout A', aliases: [], deployments: ['deployment'] }],
})
const layout = (size = board) => layoutRecord([area('area-1', { x: 10, y: 10 }, undefined, ['Ruin AB'])], { board: size })
const map = (size = board) => deploymentMap({ board: size })

it('draws a mission layout from its record, without the kit letters its map does not use', () => {
  const { deployments, terrainLayouts } = combatPatrolTerrain([pack], [layout(), map()])
  expect(deployments).toMatchObject([{ id: 'deployment', zones: [{ player: 'attacker' }, { player: 'defender' }] }])
  expect(terrainLayouts).toMatchObject([
    {
      id: 'layout-a',
      variant: 1,
      deploymentId: 'deployment',
      geometry: { board, areas: [{ id: 'area-1', name: 'Ruin AB', markers: [] }] },
    },
  ])
})

it('draws nothing from a record of another size of board', () => {
  const strikeForce = { width: 60, height: 44 }
  expect(combatPatrolTerrain([pack], [layout(strikeForce), map()]).terrainLayouts).toMatchObject([{ id: 'layout-a', geometry: null }])
  expect(combatPatrolTerrain([pack], [layout(), map(strikeForce)])).toEqual({ deployments: [], terrainLayouts: [] })
})

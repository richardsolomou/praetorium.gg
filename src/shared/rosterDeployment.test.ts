import { expect, it } from 'vitest'
import { deploymentRules } from './rosterDeployment'

it('reads Deep Strike from the core abilities VS Data records over the datasheet names', () =>
  expect(deploymentRules(['Deep Strike'], { own: [], granted: [] }).formationOptions).toEqual([]))

it('reads a granted deployment ability by the core ability VS Data types for it, whatever its name', () =>
  expect(
    deploymentRules([], { own: [], granted: [{ name: 'Teleport Homer', core: { ability: 'deep-strike' } }] }).formationOptions,
  ).toEqual(['deep-strike']))

it('deploys nothing by a grant VS Data types no core ability for, whatever its name', () =>
  expect(deploymentRules([], { own: [], granted: [{ name: 'Infiltrators' }, { name: 'Scouts 6"' }] }).prebattleRules).toEqual([]))

it('leaves out a core ability only some of the models have', () =>
  expect(deploymentRules([], { own: [{ ability: 'scouts', inches: 6, models: ['sergeant'] }], granted: [] }).prebattleRules).toEqual([]))

it('leaves out a core ability an older release removes by name', () =>
  expect(
    deploymentRules([], {
      own: [{ ability: 'infiltrators' }],
      granted: [],
      removed: [{ ability: 'Infiltrators', recipient: 'bearer' }],
    }).prebattleRules,
  ).toEqual([]))

it('removes a core ability by its typed value and lets a later grant give it back', () => {
  const own = [{ ability: 'scouts', inches: 9 }] as const
  const remains = (core: { ability: 'scouts'; inches?: number }) =>
    deploymentRules([], { own, granted: [], removed: [{ ability: 'Infiltrators', core, recipient: 'bearer' }] }).prebattleRules
  expect(remains({ ability: 'scouts', inches: 6 })).toEqual(['scouts'])
  expect(remains({ ability: 'scouts', inches: 9 })).toEqual([])
  expect(remains({ ability: 'scouts' })).toEqual([])
  expect(
    deploymentRules([], {
      own,
      granted: [{ name: 'Scouts 6"', core: { ability: 'scouts', inches: 6 } }],
      removed: [{ ability: 'Infiltrators', core: { ability: 'scouts' }, recipient: 'bearer' }],
    }).prebattleRules,
  ).toEqual(['scouts'])
})

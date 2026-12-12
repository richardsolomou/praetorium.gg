import { expect, it } from 'vitest'
import { deploymentRules } from './rosterDeployment'

it('reads Deep Strike from the core abilities VS Data records over the datasheet names', () =>
  expect(deploymentRules(['Deep Strike'], { own: [], granted: [] }).formationOptions).toEqual([]))

it('keeps a deployment ability something else gives the unit', () =>
  expect(deploymentRules(['Infiltrators'], { own: [], granted: [{ name: 'Infiltrators' }] }).prebattleRules).toEqual(['infiltrators']))

it('reads a granted deployment ability by the core ability VS Data types for it, whatever its name', () =>
  expect(
    deploymentRules([], { own: [], granted: [{ name: 'Teleport Homer', core: { ability: 'deep-strike' } }] }).formationOptions,
  ).toEqual(['deep-strike']))

it('leaves out a core ability only some of the models have', () =>
  expect(deploymentRules([], { own: [{ ability: 'scouts', inches: 6, models: ['sergeant'] }], granted: [] }).prebattleRules).toEqual([]))

it('leaves out a core ability something the unit takes removes', () =>
  expect(deploymentRules([], { own: [{ ability: 'infiltrators' }], granted: [], removed: ['Infiltrators'] }).prebattleRules).toEqual([]))

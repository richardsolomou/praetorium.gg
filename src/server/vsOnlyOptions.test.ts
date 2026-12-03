import { describe, expect, it } from 'vitest'
import { vsFirstPick } from '../core/unitChoices'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsOnlyLoaded } from './vsOnly.fixtures'

const unit = 'chaos-daemons.test-engine'
const model = `${unit}.engine`
const id = (name: string) => `${unit}.${name}`
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const option = (name: string, choices: string[], min = 0) =>
  record(name, { unit, carrier: model, choose: { min, max: 1 }, choices: choices.map(id) })

/**
 * An engine that must take one of two weapons, with no default named for either, beside an option it must take alone,
 * as the release records a Soul Grinder's.
 */
const definitions = vsDefinitionsOf(
  vsOnlyLoaded({
    definitions: {
      faction: { 'chaos-daemons': record('Chaos Daemons') },
      unit: {
        [unit]: record('Test Engine', {
          faction: 'chaos-daemons',
          keywords: ['VEHICLE'],
          sizes: [1],
          optionGroups: [{ min: 1, max: 1, options: [{ option: id('claws') }, { option: id('guns') }] }],
        }),
      },
      model: { [model]: record('Engine', { unit, min: 1, max: 1, wargear: {} }) },
      'roster-option': {
        [id('wargear')]: option('Engine wargear', ['torrent', 'gaze'], 1),
        [id('claws')]: option('Claws', ['claw']),
        [id('guns')]: option('Guns', ['cannon']),
      },
      wargear: Object.fromEntries(['torrent', 'gaze', 'claw', 'cannon'].map((name) => [id(name), record(name)])),
    },
  }),
)!

describe('a VS pick first fielded where the release names no default', () => {
  const first = vsFirstPick(definitions, unit)

  it('takes the first choice of an option it must take alone, as Praetorium builds a Soul Grinder', () => {
    expect(first.options?.[id('wargear')]).toEqual({ [id('torrent')]: 1 })
  })

  it('leaves a group it must choose among for the player, and the check says so', () => {
    expect(Object.keys(first.options ?? {})).toEqual([id('wargear')])
    expect(vsUnitProblems(definitions, first).map((problem) => problem.code)).toEqual(['option-group-count'])
  })
})

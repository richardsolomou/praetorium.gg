import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { vsOfferCoverage } from './vsOfferCoverage'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const trooper = (unit: string) => `${unit}.trooper`
const option = (unit: string, name: string, data: Record<string, unknown>) =>
  record(name, { unit, carrier: trooper(unit), choose: { min: 0, max: 1 }, ...data })
const squad = (unit: string, data: Record<string, unknown> = {}) =>
  record(unit, { faction: 'test', keywords: ['INFANTRY'], sizes: [5], ...data })
const wargear = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, record(id)]))

/**
 * Three small squads, each a shape the search once read wrongly: a relic its prerequisite already holds at its one
 * allowed copy, a uniform swap one carrier must keep its substitute through, and a charm only the second of its
 * requirement's choices lets it take.
 */
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { test: record('Test') },
    unit: {
      relics: squad('relics', { defaults: { 'relics.relic': { relic: 1 } } }),
      guns: squad('guns', {
        defaults: { 'guns.guns': { main: 4, sub: 1 } },
        optionGroups: [{ min: 1, max: 1, options: [{ option: 'guns.guns', choices: ['sub'] }] }],
      }),
      charms: squad('charms', {
        optionGroups: [{ max: 1, options: [{ option: 'charms.x', choices: ['a'] }, { option: 'charms.charm' }] }],
      }),
    },
    model: Object.fromEntries(
      ['relics', 'guns', 'charms'].map((unit) => [trooper(unit), record('Trooper', { unit, min: 5, max: 5, wargear: { gun: 1 } })]),
    ),
    'roster-option': {
      'relics.relic': option('relics', 'Relic', { choices: ['relic'] }),
      'relics.blessing': option('relics', 'Blessing', { choices: ['blessing'], requires: { option: 'relics.relic', choices: ['relic'] } }),
      'guns.guns': option('guns', 'Guns', {
        per: 'carrier',
        uniform: true,
        substitutes: ['sub'],
        replaces: { gun: 1 },
        choices: ['main', 'alt', 'sub'],
      }),
      'charms.x': option('charms', 'X', { choices: ['a', 'b'] }),
      'charms.charm': option('charms', 'Charm', { choices: ['charm'], requires: { option: 'charms.x', choices: ['a', 'b'] } }),
    },
    wargear: wargear('gun', 'relic', 'blessing', 'main', 'alt', 'sub', 'a', 'b', 'charm'),
  },
})

describe('the offer coverage search', () => {
  const coverage = vsOfferCoverage(definitions)

  it('opens an option whose prerequisite the pick already holds at its one allowed copy', () => {
    expect(coverage.untakeable).not.toContain('relics.blessing blessing')
  })

  it('takes a uniform swap on the carriers that keep no substitute', () => {
    expect(coverage.untakeable).not.toContain('guns.guns alt')
  })

  it('finds every choice of these squads takeable', () => {
    expect(coverage).toMatchObject({ choices: 8, takeable: 8, untakeable: [], unknown: [] })
  })

  it('reports a search it cut short as unknown, never as not takeable', () => {
    const cut = vsOfferCoverage(definitions, { maxPicks: 1 })
    expect(cut.unknown).toContain('charms.charm charm')
    expect(cut.untakeable).not.toContain('charms.charm charm')
  })
})

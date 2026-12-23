import { describe, expect, it } from 'vitest'
import type { VsPick } from './roster'
import { definitions } from './vsUnit.fixtures'
import { vsDataDefinitions } from './vsDataConstruction'
import { vsPickIn, vsPickReadIn } from './vsPickUpgrade'

const squad: VsPick = {
  models: { 'host.squad.sergeant': 1, 'host.squad.trooper': 4 },
  options: { 'host.squad.sergeant-rifle': { 'host.sword': 1 } },
}

describe('vsPickIn', () => {
  it('keeps a pick every reference of which the rules version holds as current', () => {
    expect(vsPickIn(definitions, 'host.squad', squad)).toBe(squad)
  })

  it('lets a pick go that names wargear the rules version no longer holds', () => {
    expect(vsPickIn(definitions, 'host.squad', { ...squad, options: { 'host.squad.sergeant-rifle': { 'host.axe': 1 } } })).toBeUndefined()
  })

  it('lets a pick go that names another datasheet’s models', () => {
    expect(vsPickIn(definitions, 'host.captain', squad)).toBeUndefined()
  })
})

describe('vsPickReadIn on a datasheet split by its wargear', () => {
  const lances = 'adeptus-custodes.venatari-with-verutum-lances'
  const destroyers = 'adeptus-custodes.venatari-with-kinetic-destroyers'
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const split = vsDataDefinitions({
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      unit: Object.fromEntries([lances, destroyers].map((unit) => [unit, record(unit, { faction: 'adeptus-custodes', sizes: [3] })])),
      model: Object.fromEntries(
        [lances, destroyers].map((unit) => [`${unit}.venatari`, record('Venatari', { unit, min: 3, max: 3, wargear: {} })]),
      ),
    },
  })
  const read = (held: Record<string, number>) => {
    const counts = Object.fromEntries(Object.entries(held).map(([id, count]) => [`${lances}.${id}`, count]))
    const vs = { models: { [`${lances}.venatari`]: 3 }, options: { [`${lances}.venatari-custodian-venatari-lance`]: counts } }
    return vsPickReadIn(split, lances, vs)
  }
  const armedAs = (unit: string) => ({ unit, vs: { models: { [`${unit}.venatari`]: 3 }, options: {} } })

  it.each([
    [{ 'venatari-lance': 3 }, lances],
    [{ 'kinetic-destroyer-and-tarsis-buckler': 3 }, destroyers],
    [{ 'kinetic-destroyer': 3, 'tarsis-buckler': 3 }, destroyers],
  ])('reads a whole squad holding %o as %s', (held, unit) => expect(read(held)).toEqual(armedAs(unit)))

  // Reading any of these as either datasheet would change wargear the player fielded.
  it.each<Record<string, number>>([
    { 'kinetic-destroyer-and-tarsis-buckler': 2 },
    { 'venatari-lance': 1, 'kinetic-destroyer-and-tarsis-buckler': 2 },
    { 'kinetic-destroyer': 3 },
    { 'tarsis-buckler': 3 },
  ])('leaves a squad holding %o to be reselected', (held) => expect(read(held)).toBeUndefined())
})

import { describe, expect, it } from 'vitest'
import { vsFirstPick } from '../core/unitChoices'
import { grenadierRecords, grenadierSquad } from '../core/vsCompositions.fixtures'
import type { VsRosterUnit } from '../core/vsDataRoster'
import type { VsDataDefinitions } from '../core/vsDataConstruction'
import { vsResized, vsUnitProblems, vsUnitSize } from '../core/vsDataUnit'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsOnlyLoaded } from './vsOnly.fixtures'

const { unit, sergeant, grenadiers, team } = grenadierSquad
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** The release's records for a squad its compositions size: nine Grenadiers, or seven and a Heavy Weapons Team. */
const definitions = vsDefinitionsOf(vsOnlyLoaded({ definitions: grenadierRecords }))!

const fielded = (picked: VsRosterUnit, read: VsDataDefinitions = definitions) => ({
  size: vsUnitSize(read, picked),
  models: picked.models,
  problems: vsUnitProblems(read, picked),
})

describe('a VS pick whose compositions decide how it fields its models', () => {
  const nine = { size: 9, models: { [sergeant]: 1, [grenadiers]: 7, [team]: 1 }, problems: [] }
  const ten = { size: 10, models: { [sergeant]: 1, [grenadiers]: 9, [team]: 0 }, problems: [] }

  it('is first fielded at its smallest size in the one composition of that size', () => {
    expect(fielded(vsFirstPick(definitions, unit))).toEqual(nine)
  })

  it('is resized into the composition each size fields, and back', () => {
    const grown = vsResized(definitions, vsFirstPick(definitions, unit), 10)
    expect(fielded(grown)).toEqual(ten)
    expect(fielded(vsResized(definitions, grown, 9))).toEqual(nine)
  })

  /** A pack of four: one leader and three followers, or three and one, though no fewer than two lead. */
  const pack = 'space-wolves.test-pack'
  const [leader, follower] = [`${pack}.leader`, `${pack}.follower`]
  const packRead = (defaultModels: Record<string, number>) =>
    vsDefinitionsOf(
      vsOnlyLoaded({
        definitions: {
          faction: { 'space-wolves': record('Space Wolves') },
          unit: {
            [pack]: record('Test Pack', {
              faction: 'space-wolves',
              keywords: ['INFANTRY'],
              sizes: [4],
              defaultModels,
              compositions: [
                { [leader]: { min: 1, max: 1 }, [follower]: { min: 3, max: 3 } },
                { [leader]: { min: 3, max: 3 }, [follower]: { min: 1, max: 1 } },
              ],
            }),
          },
          model: {
            [leader]: record('Leader', { unit: pack, min: 2, max: 3, wargear: {} }),
            [follower]: record('Follower', { unit: pack, min: 0, max: 3, wargear: {} }),
          },
        },
      }),
    )!
  const legal = { size: 4, models: { [leader]: 3, [follower]: 1 }, problems: [] }

  it('takes, of two compositions as near, one its models’ own bounds allow', () => {
    // Two leaders and two followers are as far from one and three as from three and one.
    const read = packRead({ [follower]: 2 })
    expect(fielded(vsFirstPick(read, pack), read)).toEqual(legal)
  })

  it('moves counts a composition holds but its models’ own bounds rule out', () => {
    const read = packRead({ [leader]: 1, [follower]: 3 })
    expect(fielded(vsFirstPick(read, pack), read)).toEqual(legal)
  })
})

import { describe, expect, it } from 'vitest'
import type { BuiltUnit, VsPick } from '../core/roster'
import type { CheckedUnit } from '../shared/vsDataLegality'
import { vsDataCheck } from '../shared/vsDataLegality'
import { buildPick, vsPickPrices } from '../shared/vsDataBuild'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
const { entryId } = intercessorSquad

/** The pick built, priced and checked the way its list does, with nothing but VS Data to read. */
function fielded(vs: VsPick) {
  const built = buildPick(loaded, { entryId, vs }, gladiusList, {}, 'priced') as BuiltUnit & { vs: NonNullable<BuiltUnit['vs']> }
  const points = vsPickPrices(loaded, gladiusList, [{ entryId, vs: built.vs }]).get(0)
  const checked: CheckedUnit = {
    key: 0,
    entryId,
    name: 'Intercessor Squad',
    size: built.size,
    toggles: built.toggles,
    choices: built.choices,
    vs: built.vs.unit,
    ...(points === undefined ? {} : { points }),
  }
  const errors = vsDataCheck(loaded.vsRoster, gladiusList, [checked])?.errors
  return { built, points, errors }
}

describe('a native VS pick with no BSData definitions', () => {
  it('is added, priced and checked from VS Data alone', () => {
    expect(loaded.index.definitions.size).toBe(0)
    const pick = vsFirstPickOf(loaded, gladiusList, entryId)!
    expect(pick.models).toEqual({ [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 4 })
    const { built, points, errors } = fielded(pick)
    expect(built.size.models).toBe(5)
    expect(points).toBe(85)
    expect(errors).toEqual([])
  })

  const launchers = (count: number): VsPick => ({
    models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 9 },
    options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: count } },
  })

  it('is refused an edit past its records’ cap, and allowed one at it', () => {
    const { built, points, errors } = fielded(launchers(3))
    expect(built.size.models).toBe(10)
    expect(points).toBe(170)
    expect(errors).toEqual([{ entryId, entryName: 'Intercessor Squad', message: 'takes at most 2 Grenade Launcher, has 3' }])
    expect(fielded(launchers(2)).errors).toEqual([])
  })

  it('is priced by a cost row a test supplies in place of the seed’s', () => {
    const priced = vsOnlyCatalogue(
      vsOnlyLoaded({
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [],
            units: [
              {
                id: intercessorSquad.unit,
                name: 'Intercessor Squad',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 90 }] }],
              },
            ],
          },
        ],
      }),
    )
    const vs = vsFirstPickOf(priced, gladiusList, entryId)!
    const built = buildPick(priced, { entryId, vs }, gladiusList, {}, 'priced')!
    expect(vsPickPrices(priced, gladiusList, [{ entryId, vs: built.vs }]).get(0)).toBe(90)
  })
})

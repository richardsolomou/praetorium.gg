import { describe, expect, it } from 'vitest'
import type { BuiltUnit, VsPick } from '../core/roster'
import type { CheckedUnit } from '../shared/vsDataLegality'
import { vsDataCheck } from '../shared/vsDataLegality'
import { buildPick, vsPickPrices } from '../shared/vsDataBuild'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
const { entryId } = intercessorSquad

/** The pick built, priced and checked the way its list does, with nothing but VS Data to read. */
function fielded(vs: VsPick) {
  const built = buildPick(loaded, { entryId, vs }, gladiusList, {}) as BuiltUnit & { vs: NonNullable<BuiltUnit['vs']> }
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

  it('is refused an edit its records cap', () => {
    const { built, points, errors } = fielded({
      models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 9 },
      options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 3 } },
    })
    expect(built.size.models).toBe(10)
    expect(points).toBe(170)
    expect(errors).toEqual([{ entryId, entryName: 'Intercessor Squad', message: 'takes at most 2 Grenade Launcher, has 3' }])
  })
})

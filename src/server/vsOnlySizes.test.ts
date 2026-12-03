import { describe, expect, it } from 'vitest'
import { vsFirstPick } from '../core/unitChoices'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { vsResized, vsUnitProblems, vsUnitSize } from '../core/vsDataUnit'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsOnlyLoaded } from './vsOnly.fixtures'

const unit = 'astra-militarum.death-korps-grenadier-squad'
const sergeant = `${unit}.grenadier-sergeant`
const grenadiers = `${unit}.grenadiers`
const team = `${unit}.heavy-weapons-team`
const wargear = (name: string) => `${unit}.${name}`
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** The release's records for a squad its compositions size: nine Grenadiers, or seven and a Heavy Weapons Team. */
const definitions = vsDefinitionsOf(
  vsOnlyLoaded({
    definitions: {
      faction: { 'astra-militarum': record('Astra Militarum') },
      unit: {
        [unit]: record('Death Korps Grenadier Squad', {
          faction: 'astra-militarum',
          keywords: ['INFANTRY', 'IMPERIUM', 'ASTRA MILITARUM'],
          sizes: [9, 10],
          compositions: [
            { [sergeant]: { min: 1, max: 1 }, [grenadiers]: { min: 9, max: 9 } },
            { [sergeant]: { min: 1, max: 1 }, [grenadiers]: { min: 7, max: 7 }, [team]: { min: 1, max: 1 } },
          ],
        }),
      },
      model: {
        [sergeant]: record('Grenadier Sergeant', { unit, min: 1, max: 1, wargear: { [wargear('sergeants-pistol')]: 1 } }),
        [grenadiers]: record('Grenadiers', { unit, min: 7, max: 9, wargear: { [wargear('hot-shot-lasgun')]: 1 } }),
        [team]: record('Heavy Weapons Team', { unit, min: 0, max: 1, wargear: { [wargear('heavy-flamer')]: 1 } }),
      },
      wargear: {
        [wargear('sergeants-pistol')]: record('Sergeant’s pistol'),
        [wargear('hot-shot-lasgun')]: record('Hot-shot lasgun'),
        [wargear('heavy-flamer')]: record('Heavy flamer'),
      },
    },
  }),
)!

const fielded = (picked: VsRosterUnit) => ({
  size: vsUnitSize(definitions, picked),
  models: picked.models,
  problems: vsUnitProblems(definitions, picked),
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
})

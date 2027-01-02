import { beforeAll, describe, expect, it } from 'vitest'
import { joinableUnits } from '../src/core/attachmentOptions'
import { fieldedUnits, plannedStartRefusals } from '../src/core/battleUnits'
import { frozenUnits } from '../src/core/rosterSnapshot'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { calculateRosterPrice } from '../src/shared/pricing'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const tempestorPrime = 'astra-militarum.militarum-tempestus-command-squad.tempestor-prime'

describe.skipIf(!holdsVsData(directory))('Bridgehead Strike with a Tempestor Prime Warlord', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let militarum: string
  const roster = (warlord: boolean) => {
    const agents = bookNamed(loaded, 'Imperium - Agents of the Imperium')
    const detachmentIds = [loaded.detachments.get(militarum)!.options.find((option) => option.name === 'Bridgehead Strike')!.id]
    const list = { catalogueId: militarum, detachmentIds }
    const pick = (catalogueId: string, name: string, vs = {}) => firstPick(loaded, list, unitNamed(loaded, catalogueId, name), vs)
    const units: RosterPick[] = [
      pick(militarum, 'Militarum Tempestus Command Squad', warlord ? { warlord: tempestorPrime } : {}),
      pick(militarum, 'Tempestus Scions'),
      { ...pick(agents, 'Inquisitor Coteaz'), catalogueId: agents, attachedTo: 1 },
      pick(militarum, 'Chimera'),
    ]
    return { ...list, units }
  }
  const priced = (warlord: boolean) => calculateRosterPrice({ ...roster(warlord), disposition: null, limit: 2000 }, loaded, rules)!
  const simulated = (warlord: boolean) => {
    const { units, ...data } = roster(warlord)
    return rosterCombatant(loaded, rules, { ...data, picks: units, pickIndex: 1 })!
  }

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
    militarum = bookNamed(loaded, 'Imperium - Astra Militarum')
  })

  it('shelves Tempestus Scions as Battleline', () => {
    expect(priced(true).units[1]?.group).toBe('battleline')
  })

  it('offers Inquisitor Coteaz Tempestus Scions to lead', () => {
    const { units } = priced(true)
    expect(
      joinableUnits(
        units.map(({ key }) => ({ key })),
        units,
        2,
      ).map(({ name }) => name),
    ).toContain('Tempestus Scions')
  })

  it('accepts Inquisitor Coteaz leading Tempestus Scions', () => {
    expect(priced(true).errors.filter((error) => error.entryName === 'Inquisitor Coteaz')).toEqual([])
  })

  it('simulates Tempestus Scions led by Inquisitor Coteaz', () => {
    expect(simulated(true).attachmentErrors).toEqual([])
  })

  it('embarks Tempestus Scions led by Inquisitor Coteaz in a Chimera', () => {
    const { units } = roster(true)
    const fielded = fieldedUnits(
      frozenUnits(
        units,
        priced(true).units,
        unitBattleDetailsIn(
          loaded,
          militarum,
          units.map(({ entryId }) => entryId),
        ),
      ),
    )
    const key = (name: string) => fielded.find((unit) => unit.name === name)!.key
    expect(plannedStartRefusals(fielded, key('Tempestus Scions'))({ formation: 'embarked', transportKey: key('Chimera') })).toBeNull()
  })

  it('refuses to simulate Inquisitor Coteaz leading Tempestus Scions without a Tempestus Warlord', () => {
    expect(simulated(false).attachmentErrors.map((error) => error.message)).toEqual(['cannot be attached to Tempestus Scions'])
  })

  it('keeps Tempestus Scions Infantry without a Tempestus Warlord', () => {
    expect(priced(false).units[1]?.group).toBe('infantry')
  })

  it('refuses Inquisitor Coteaz leading Tempestus Scions without a Tempestus Warlord', () => {
    expect(priced(false).errors.map((error) => error.message)).toContain('cannot be attached to Tempestus Scions')
  })
})

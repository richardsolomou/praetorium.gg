import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { combatRuleRecord } from '../src/core/combatRules'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The simulator reads a book's army rules, and its bought Detachments' rules and Stratagems, from VS Data's records.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the rules a simulated list fights with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  const book = (name: string) => [...loaded.index.catalogues.values()].find((catalogue) => catalogue.name === name)!.id
  const option = (catalogueId: string, name: string) => loaded.detachments.get(catalogueId)!.options.find((each) => each.name === name)!.id
  /** The first unit the book's picker offers, or the one named, as the simulator projects it under these Detachments. */
  const combatantOf = (catalogueId: string, detachmentIds: string[], unit?: string, from: LoadedCatalogue = loaded) => {
    const units = pickerUnitsFor(from, rules, catalogueId, '')
    const entryId = (unit ? units.find((candidate) => candidate.name === unit) : units[0])!.id
    const vs = vsFirstPickOf(from, { catalogueId, detachmentIds }, entryId)
    const picks = [{ entryId, ...(vs ? { vs } : {}) }]
    return rosterCombatants(from, rules, { catalogueId, detachmentIds, picks, pickIndices: [0], inactivePicks: [] })[0]
  }
  const rulesOf = (catalogueId: string, detachmentIds: string[], unit?: string) =>
    combatantOf(catalogueId, detachmentIds, unit)?.rules ?? []

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  // VS Data records an aura apart from the rule that grants it. Where that rule calculates nothing, as Changehost of
  // Deceit's Infernal Pacts, the aura plays on its own; where it calculates the aura's effect too, as Pantheon of Woe's
  // Cosmic Distortion does Distortion Fields, the aura is left to it, so its effect reaches a unit once.
  it('calculates an aura recorded apart from a rule that calculates nothing', { timeout: 60_000 }, () => {
    const thousandSons = book('Chaos - Thousand Sons')
    const read = rulesOf(thousandSons, [option(thousandSons, 'Changehost of Deceit')]).find(
      (rule) => rule.name === 'Daemonic Illusions (Aura)',
    )
    expect([read?.scope, Boolean(read?.reading?.compiled)]).toEqual(['detachment', true])
  })

  it('plays an aura the rule granting it calculates through that rule alone', { timeout: 60_000 }, () => {
    const necrons = book('Xenos - Necrons')
    const read = rulesOf(necrons, [option(necrons, 'Pantheon of Woe')])
    expect([
      Boolean(read.find((rule) => rule.name === 'Cosmic Distortion')?.reading?.compiled),
      read.some((rule) => rule.name === 'Distortion Fields (Aura)'),
    ]).toEqual([true, false])
  })

  // A Titan army takes no Detachment, so one it still holds, as Blood Legion from its catalogue's options, brings nothing.
  it('brings no rules, Stratagems or saves of a Detachment the list holds but does not buy', { timeout: 60_000 }, () => {
    const titans = book('Chaos - Titanicus Traitoris')
    const projected = (detachmentIds: string[]) => {
      const combatant = combatantOf(titans, detachmentIds, 'Reaver Titan')
      return {
        rules: combatant?.rules.map((rule) => [rule.scope, rule.name]),
        profiles: combatant?.selected.profiles.map((profile) => [profile.name, profile.values]),
      }
    }
    expect(projected([option(titans, 'Blood Legion')])).toEqual(projected([]))
  })

  // A rule VS Data records no facts for may act in a fight, so the simulator reports it as not calculated, never drops it.
  it('reports a Detachment rule VS Data has not read as not calculated', { timeout: 60_000 }, () => {
    const thousandSons = book('Chaos - Thousand Sons')
    const changehost = option(thousandSons, 'Changehost of Deceit')
    const aura = 'thousand-sons.changehost-of-deceit.daemonic-illusions-aura'
    // As VS Data would publish the aura before reading it: its record without facts.
    const { [`ability:${aura}`]: _read, ...facts } = loaded.vsRoster!.facts ?? {}
    const unread: LoadedCatalogue = { ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }
    const combatant = combatantOf(thousandSons, [changehost], undefined, unread)
    expect(combatRuleRecord([combatant?.rules ?? []], {}).unsupported).toContain('Daemonic Illusions (Aura)')
  })
})

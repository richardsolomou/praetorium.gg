import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { combatRuleRecord, type CombatRule } from '../src/core/combatRules'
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

  /** The rule of that name the unit fights with: its placement, and whether it calculates anything. */
  const readOf = (read: CombatRule[], name: string) => {
    const rule = read.find((each) => each.name === name)
    return rule && [rule.scope, Boolean(rule.reading?.compiled)]
  }

  // VS Data records an aura apart from the rule that grants it, linked to it by name alone today. Both play, each by its
  // own record: Changehost of Deceit's aura where Infernal Pacts calculates nothing, Pantheon of Woe's beside Cosmic
  // Distortion. Only a grant naming the aura's record, with the rule stating its every effect, leaves the aura to the rule.
  it('calculates an aura recorded apart from the rule that grants it', { timeout: 60_000 }, () => {
    const thousandSons = book('Chaos - Thousand Sons')
    const necrons = book('Xenos - Necrons')
    const pantheon = rulesOf(necrons, [option(necrons, 'Pantheon of Woe')])
    expect([
      readOf(rulesOf(thousandSons, [option(thousandSons, 'Changehost of Deceit')]), 'Daemonic Illusions (Aura)'),
      readOf(pantheon, 'Cosmic Distortion'),
      readOf(pantheon, 'Distortion Fields (Aura)'),
    ]).toEqual([
      ['detachment', true],
      ['detachment', true],
      ['detachment', true],
    ])
  })

  it('leaves an aura to the rule whose record grants it by its id and states its every effect', { timeout: 60_000 }, () => {
    const necrons = book('Xenos - Necrons')
    const rule = 'ability:necrons.pantheon-of-woe.cosmic-distortion'
    const facts = loaded.vsRoster!.facts!
    // As VS Data links a grant: the printed name, and the aura's record ID as `record`.
    const grants = [{ written: 'Distortion Fields', recipient: 'unit' as const, record: 'necrons.pantheon-of-woe.distortion-fields-aura' }]
    const linked: LoadedCatalogue = {
      ...loaded,
      vsRoster: { ...loaded.vsRoster!, facts: { ...facts, [rule]: { ...facts[rule], abilityGrants: { matched: true, grants } } } },
    }
    const read = combatantOf(necrons, [option(necrons, 'Pantheon of Woe')], undefined, linked)?.rules ?? []
    expect([readOf(read, 'Cosmic Distortion'), readOf(read, 'Distortion Fields (Aura)')]).toEqual([['detachment', true], undefined])
  })

  // An army rule other than Orders reaches the army's units as a Detachment's does; Orders keep the army's own placement.
  it('reads an army rule in the placement VS Data gives it, and Orders as the army’s own', { timeout: 60_000 }, () => {
    expect([
      readOf(rulesOf(book('Imperium - Adeptus Custodes'), []), 'Martial Ka’tah') ??
        readOf(rulesOf(book('Imperium - Adeptus Custodes'), []), "Martial Ka'tah"),
      readOf(rulesOf(book('Imperium - Astra Militarum'), []), 'Voice of Command'),
    ]).toEqual([
      ['detachment', true],
      ['unit', true],
    ])
  })

  it('reads a Detachment’s Stratagem by its VS Data record', { timeout: 60_000 }, () => {
    const marines = book('Chaos - Chaos Space Marines')
    expect(readOf(rulesOf(marines, [option(marines, 'Veterans of the Long War')]), 'Contemptuous Disregard')).toEqual(['stratagem', true])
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

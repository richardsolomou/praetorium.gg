import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { activeCombatRules, combatRuleKey, combatRuleProfiles } from '../src/core/combatRules'
import type { RosterPick } from '../src/core/roster'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('what a leader brings the unit it leads', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** A unit led by a character, both in the first Detachment of the book printing both, each as VS Data first fields it. */
  const led = (book: RegExp, unit: string, leader: string, { leaderAsCatalogue = false } = {}) => {
    const entryOf = (catalogueId: string, name: string) =>
      [...loaded.index.datasheets.get(catalogueId)!].find((entryId) => loaded.index.definitions.get(entryId)?.name === name)
    const catalogueId = [...loaded.index.datasheets.keys()].find(
      (id) => book.test(loaded.index.catalogues.get(id)?.name ?? '') && entryOf(id, unit) && entryOf(id, leader),
    )!
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const pick = (name: string, vs: boolean): RosterPick => {
      const entryId = entryOf(catalogueId, name)!
      return vs ? { entryId, vs: vsFirstPickOf(loaded, list, entryId)! } : { entryId }
    }
    return { ...list, picks: [pick(unit, true), { ...pick(leader, !leaderAsCatalogue), attachedTo: 0 }] }
  }

  /** The values a weapon of the led unit attacks with in the simulator, with the leader's rule of this name on or off. */
  const attacking = (list: ReturnType<typeof led>, rule: string, weapon: string, on: boolean) => {
    const combatant = rosterCombatant(loaded, rules, { ...list, pickIndex: 0 }, undefined, { attachmentChoices: false })!
    const choices = Object.fromEntries(
      combatant.rules.filter((each) => each.name === rule).map((each) => [combatRuleKey(each), on ? 1 : 0]),
    )
    const armed = combatRuleProfiles(combatant.selected, activeCombatRules(combatant.rules, choices), 'attacker')
    const values = armed.profiles.find((profile) => profile.name === weapon)?.values ?? []
    return Object.fromEntries(values.map(({ name, value }) => [name, value]))
  }

  it('gives a led unit a leader’s Attacks and Strength in the simulator only while the leader’s rule is on', () => {
    const helbrecht = led(/Black Templars/, 'Sword Brethren Squad', 'High Marshal Helbrecht')
    const on = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', true)
    const off = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', false)
    expect([on.A, on.S, off.A, off.S]).toEqual([String(Number(off.A) + 1), String(Number(off.S) + 1), off.A, off.S])
  })

  it('gives a led unit a leader’s weapon ability in the simulator only while the leader’s rule is on', () => {
    const lieutenant = led(/Space Marines$/, 'Intercessor Squad', 'Lieutenant')
    const weapon = '➤ Bolt Rifle - Saturation'
    expect([
      attacking(lieutenant, 'Tactical Precision', weapon, true).Keywords?.includes('Lethal Hits'),
      attacking(lieutenant, 'Tactical Precision', weapon, false).Keywords?.includes('Lethal Hits') ?? false,
    ]).toEqual([true, false])
  })

  it('gives a VS unit the save a leader the catalogue builds brings it', () => {
    const azrael = led(/Dark Angels/, 'Inner Circle Companions', 'Azrael', { leaderAsCatalogue: true })
    const sheet = datasheetIn(
      loaded,
      azrael.catalogueId,
      azrael.picks[0]!.entryId,
      rosterDatasheetContext(loaded, { ...azrael, pickIndex: 0 }),
    )
    expect(sheet?.profiles.find((profile) => profile.type === 'Unit')?.values.find((value) => value.name === 'InSv')?.value).toBe('4+')
  })
})

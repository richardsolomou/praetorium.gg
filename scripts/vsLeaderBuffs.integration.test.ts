import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { activeCombatRules, combatRuleKey, combatRuleOptions, combatRuleProfiles, type CombatRule } from '../src/core/combatRules'
import type { RosterPick } from '../src/core/roster'
import type { Datasheet } from '../src/contracts/catalogue'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDatasheet } from '../src/shared/rosterReads'
import { defaultSnapshot } from '../src/shared/combatSnapshots'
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

  /**
   * A unit led by a character, both in the book printing both, in its Detachment of this name or else its first, each as
   * VS Data first fields it.
   */
  const led = (
    book: RegExp,
    unit: string,
    leader: string,
    { leaderAsCatalogue = false, unitAsCatalogue = false, detachment = '' } = {},
  ) => {
    const entryOf = (catalogueId: string, name: string) =>
      [...loaded.index.datasheets.get(catalogueId)!].find((entryId) => loaded.index.definitions.get(entryId)?.name === name)
    const catalogueId = [...loaded.index.datasheets.keys()].find(
      (id) => book.test(loaded.index.catalogues.get(id)?.name ?? '') && entryOf(id, unit) && entryOf(id, leader),
    )!
    const options = loaded.detachments.get(catalogueId)!.options
    const list = { catalogueId, detachmentIds: [(options.find((option) => option.name === detachment) ?? options[0]!).id] }
    const pick = (name: string, vs: boolean): RosterPick => {
      const entryId = entryOf(catalogueId, name)!
      return vs ? { entryId, vs: vsFirstPickOf(loaded, list, entryId)! } : { entryId }
    }
    return { ...list, picks: [pick(unit, !unitAsCatalogue), { ...pick(leader, !leaderAsCatalogue), attachedTo: 0 }] }
  }

  const combatantOf = (list: ReturnType<typeof led>) =>
    rosterCombatant(loaded, rules, { ...list, pickIndex: 0 }, undefined, { attachmentChoices: false })!

  /** The values a weapon of the led unit attacks with in the simulator, with the leader's rule of this name on or off. */
  const attacking = (list: ReturnType<typeof led>, rule: string, weapon: string, on: boolean) => {
    const combatant = combatantOf(list)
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

  /** The values a weapon of the led unit shows on its datasheet. */
  const shown = (list: ReturnType<typeof led>, weapon: string) => {
    const sheet = datasheetIn(loaded, list.catalogueId, list.picks[0]!.entryId, rosterDatasheetContext(loaded, { ...list, pickIndex: 0 }))
    const values = sheet?.profiles.find((profile) => profile.name === weapon)?.values ?? []
    return Object.fromEntries(values.map(({ name, value }) => [name, value]))
  }

  it('gives a VS unit the weapon ability of the VS leader whose rule names that leader, in the simulator and its passive rules', () => {
    const aestred = led(/Adepta Sororitas/, 'Celestian Sacresants', 'Aestred Thurga and Agathae Dolan')
    // VS Data's spelling, which names the combat rule of a VS pick.
    const rule = 'Auto-Tapestry of the Emperor’s Judgement'
    expect([
      attacking(aestred, rule, 'Hallowed mace', true).Keywords?.includes('Devastating Wounds'),
      attacking(aestred, rule, 'Hallowed mace', false).Keywords?.includes('Devastating Wounds') ?? false,
      (defaultSnapshot(combatantOf(aestred)).rules ?? []).some((active) => active.name === rule),
    ]).toEqual([true, false, true])
  })

  it('gives a VS unit the save of the VS leader whose rule asks for its Cult Demagogue, in the simulator and its passive rules', () => {
    const commune = led(/Chaos Space Marines$/, 'Cultist Mob', 'Dark Commune')
    const saves = (choices: Record<string, number>) =>
      activeCombatRules(combatantOf(commune).rules, choices).flatMap(({ name, effects }) =>
        name === 'Faithful Flock' ? effects.flatMap((effect) => effect.invulnerable ?? []) : [],
      )
    const flock = combatantOf(commune).rules.filter((each) => each.name === 'Faithful Flock')
    expect([
      saves({}),
      saves(Object.fromEntries(flock.map((each) => [combatRuleKey(each), 0]))),
      (defaultSnapshot(combatantOf(commune)).rules ?? []).some((active) => active.name === 'Faithful Flock'),
    ]).toEqual([[5], [], true])
  })

  // A unit the catalogue builds reads as it always has: its sheet shows the leader's Attacks and Strength, and the
  // simulator adds the leader's rule to them again while it is on.
  it('reads a pair whose unit the catalogue builds as before, in its sheet and the simulator', () => {
    const helbrecht = led(/Black Templars/, 'Sword Brethren Squad', 'High Marshal Helbrecht', { unitAsCatalogue: true })
    const sheet = shown(helbrecht, 'Chainsword')
    const on = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', true)
    const off = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', false)
    expect([sheet.A, sheet.S, on.A, on.S]).toEqual([off.A, off.S, String(Number(off.A) + 1), String(Number(off.S) + 1)])
  })

  // A VS unit fights from VS Data's lines, which leave the leader's Attacks and Strength to its rule, so a leader the
  // catalogue builds adds them once: the simulator with the rule on reads as its sheet does.
  it('adds the leader’s Attacks and Strength once to a VS unit whose leader the catalogue builds', () => {
    const helbrecht = led(/Black Templars/, 'Sword Brethren Squad', 'High Marshal Helbrecht', { leaderAsCatalogue: true })
    const sheet = shown(helbrecht, 'Chainsword')
    const on = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', true)
    const off = attacking(helbrecht, 'Crusade of Wrath', 'Chainsword', false)
    expect([on.A, on.S, off.A, off.S]).toEqual([sheet.A, sheet.S, String(Number(sheet.A) - 1), String(Number(sheet.S) - 1)])
  })

  // A VS unit fights from VS Data's lines, which leave the leader's save to its rule, so it is made once.
  it.each([
    ['the unit', { unitAsCatalogue: true }, '4+'],
    ['the leader', { leaderAsCatalogue: true }, undefined],
  ])('gives a pair whose %s the catalogue builds the leader’s save on its sheet and in the simulator', (_, as, line) => {
    const azrael = led(/Dark Angels/, 'Inner Circle Companions', 'Azrael', as)
    const unitSave = (sheet: Datasheet | null | undefined) =>
      sheet?.profiles.find((profile) => profile.type === 'Unit')?.values.find((value) => value.name === 'InSv')?.value
    const combatant = combatantOf(azrael)
    const helm = combatant.rules.filter((each) => each.name === 'The Lion Helm')
    const defending = (on: boolean) =>
      activeCombatRules(combatant.rules, Object.fromEntries(helm.map((each) => [combatRuleKey(each), on ? 1 : 0]))).some(
        (active) => active.name === 'The Lion Helm',
      )
    expect([
      unitSave(
        datasheetIn(loaded, azrael.catalogueId, azrael.picks[0]!.entryId, rosterDatasheetContext(loaded, { ...azrael, pickIndex: 0 })),
      ),
      unitSave(combatant.selected),
      defending(true),
      defending(false),
    ]).toEqual(['4+', line, true, false])
  })

  it.each([
    ['catalogue', { unitAsCatalogue: true, leaderAsCatalogue: true }],
    ['VS', {}],
  ])('gives the chip of an ability a %s pair’s own rule grants the text of the record its grant names', (_, as) => {
    // Mortal Sorcery (Aura), printed on the Exalted Sorcerer and the Rubric Marines alike, grants the led unit Mortal Sorcery.
    const sorcerer = led(/Thousand Sons/, 'Rubric Marines', 'Exalted Sorcerer', { ...as, detachment: 'Changehost of Deceit' })
    const chip = datasheetIn(
      loaded,
      sorcerer.catalogueId,
      sorcerer.picks[0]!.entryId,
      rosterDatasheetContext(loaded, { ...sorcerer, pickIndex: 0 }),
    )?.abilities.find((ability) => ability.id.startsWith('granted:') && ability.name === 'Mortal Sorcery')
    // Text only: `grantRecord` would hand the chip the record's CP gains and combat facts.
    expect(chip && { grantRecord: chip.grantRecord, grantStatedIn: chip.grantStatedIn }).toEqual({
      grantRecord: undefined,
      grantStatedIn: 'thousand-sons.changehost-of-deceit.mortal-sorcery-aura',
    })
  })

  // A treed VS pick fights from VS Data's lines, which print a save that holds only against some attacks as a rule.
  it('gives a VS leader the invulnerable save VS Data prints for it, read alone or beside the unit it leads', () => {
    const judiciar = led(/Space Marines$/, 'Bladeguard Veteran Squad', 'Judiciar')
    const read = (pickIndex: number) => rosterCombatant(loaded, rules, { ...judiciar, pickIndex }, undefined, { attachmentChoices: false })!
    const saves = (each: readonly CombatRule[]) => each.filter((rule) => rule.name.startsWith('Invulnerable save')).map((rule) => rule.name)
    expect([saves(read(1).rules), saves(read(0).companions[0]!.rules)]).toEqual([['Invulnerable save 4+'], ['Invulnerable save 4+']])
  })

  // Ahriman grants Cabal of Sorcerers, which the pinned MFM 1.7 release also gives Rubric Marines as their own army
  // rule, so the sheet shows it once, as theirs, beside the Mortal Sorcery the leader's aura grants.
  it('shows on a VS unit’s sheet in its list the abilities its VS leader grants it, once where the unit has them too', () => {
    const ahriman = led(/Thousand Sons/, 'Rubric Marines', 'Ahriman')
    const data = { ...ahriman, entryId: ahriman.picks[0]!.entryId, pickIndex: 0 }
    const sheet = rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, rules)
    const named = (name: string) => sheet?.abilities.filter((ability) => ability.name === name).map((ability) => ability.id)
    expect([named('Cabal of Sorcerers'), named('Mortal Sorcery')?.map((id) => id.startsWith('granted:'))]).toEqual([
      ['vs:thousand-sons.cabal-of-sorcerers'],
      [true],
    ])
  })

  // Since VS Data v0.1.14 these leaders' rules name the Core Stealth record they grant; the simulator fought with the
  // Stealth before that, and must keep doing so.
  it.each([
    ['Kayvaan Shrike', /Raven Guard/, 'Assault Intercessors with Jump Packs'],
    ['Junith Eruita', /Adepta Sororitas/, 'Battle Sisters Squad'],
  ])('gives a unit %s leads the Core Stealth the leader grants, on its sheet and against shooting', (leader, book, unit) => {
    const combatant = combatantOf(led(book, unit, leader))
    const chip = combatant.selected.abilities.find((ability) => ability.id.startsWith('granted:') && ability.name === 'Stealth')
    expect({
      statedIn: chip?.grantStatedIn,
      stealth: combatRuleOptions(activeCombatRules(combatant.rules, {}), 'defender', 'ranged').stealth,
    }).toEqual({ statedIn: 'core.stealth', stealth: true })
  })
})

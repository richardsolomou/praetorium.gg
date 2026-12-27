import { beforeAll, describe, expect, it } from 'vitest'
import { commandSchema, type FrozenCombat } from '../src/core/commands'
import { activeCombatRules, combatRuleChoices, combatRuleKey, combatRuleNotCalculated, type CombatRule } from '../src/core/combatRules'
import type { RosterPick } from '../src/core/roster'
import { FIELDING_FREEZE, frozenCombatants, frozenCombatIn, type FrozenCombatant } from '../src/shared/frozenCombat'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const knights = '25dd-7aa0-6bf4-f2d5'
const list = { catalogueId: knights, detachmentIds: [] as string[] }
const unit = {
  crusader: 'd704-18a-96da-ec8a',
  paladin: 'd717-5be0-9461-2123',
  warden: 'e9f3-6605-87c9-89c6',
  defender: '91e0-4a0d-e473-991d',
  castellan: '5b4b-4683-2ae9-abce',
  helverin: 'f36e-db42-6153-920a',
  warglaive: '7d6e-b355-910c-aec4',
}
// Each Duty by its profile: BSData's Defender's Duty prints the Warden's name, so only the profile tells the two apart.
const duty = {
  crusader: '11c1-4782-61b6-4b98',
  paladin: '813e-e1e-3766-c3f8',
  warden: '61b5-1d00-e20d-2e1d',
  defender: 'de60-7982-8376-9db9',
}
// A VS pick's Duty is VS Data's record, named for its Knight, which stands for the same profile.
const vsDuty: Record<string, string> = {
  'imperial-knights.knight-crusader.crusaders-duty': duty.crusader,
  'imperial-knights.knight-paladin.paladins-duty': duty.paladin,
  'imperial-knights.knight-warden.wardens-duty': duty.warden,
  'imperial-knights.knight-defender.defenders-duty': duty.defender,
}
const duties = new Set(Object.values(duty))
const dutyOf = (rule: CombatRule) => {
  const id = rule.id.split(':').at(-1)!
  return vsDuty[id] ?? id
}
const isDuty = (rule: CombatRule) => duties.has(dutyOf(rule))

// A Bondsman Knight's Duty reaches another ARMIGER unit of its army, never the Knight itself, so each Duty shows on the
// Armigers of the Knight's list, off until the player chooses it.
describe.skipIf(!holdsVsData(directory))('Bondsman Duties', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
  }, 180_000)

  type Build = (entryId: string) => RosterPick
  const vs: Build = (entryId) => ({ entryId, vs: vsFirstPickOf(snapshot.catalogue, list, entryId)! })
  // A saved VS reference the release no longer holds, which the catalogue builds instead.
  const retired: Build = (entryId) => ({ entryId, vs: { models: { 'imperial-knights.retired.retired': 1 }, options: {} } })

  const rulesOf = (picks: RosterPick[], pickIndex: number) =>
    rosterCombatant(snapshot.catalogue, snapshot.rules, { ...list, picks, pickIndex })!.rules
  const dutiesOf = (rules: readonly CombatRule[]) =>
    rules
      .filter(isDuty)
      .map((rule) => [dutyOf(rule), rule.scope])
      .sort(([a], [b]) => a!.localeCompare(b!))

  it.each([
    { population: 'VS picks', knight: vs, armiger: vs },
    { population: 'retired VS references', knight: retired, armiger: retired },
    { population: 'a VS Knight beside a retired VS Armiger', knight: vs, armiger: retired },
  ])('reaches only the Armiger, among $population', ({ knight, armiger }) => {
    const picks = [knight(unit.crusader), knight(unit.paladin), knight(unit.castellan), armiger(unit.helverin)]
    expect(picks.map((_, pickIndex) => dutiesOf(rulesOf(picks, pickIndex)))).toEqual([
      [],
      [],
      [],
      [
        [duty.crusader, 'nearby'],
        [duty.paladin, 'nearby'],
      ],
    ])
  })

  it('stays off on the Armiger until chosen, then gives it the Knight’s bonus', () => {
    const rules = rulesOf([vs(unit.crusader), vs(unit.paladin), vs(unit.helverin)], 2)
    const chosen = (profile: string) => rules.find((rule) => dutyOf(rule) === profile)!
    const applied = (profile: string) =>
      activeCombatRules(rules, { [combatRuleKey(chosen(profile))]: 1 }).find((rule) => rule.name === chosen(profile).name)?.effects
    expect(activeCombatRules(rules.filter(isDuty), {})).toEqual([])
    expect([applied(duty.crusader), applied(duty.paladin)]).toEqual([
      [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }],
      [
        { role: 'attacker', phases: ['ranged', 'melee'], keyword: 'Lethal Hits' },
        { role: 'attacker', phases: ['melee'], keyword: 'Lance' },
      ],
    ])
  })

  it('reaches no Armiger whose list holds no Bondsman Knight', () => {
    const picks = [vs(unit.helverin), vs(unit.warglaive)]
    expect(picks.map((_, pickIndex) => dutiesOf(rulesOf(picks, pickIndex)))).toEqual([[], []])
  })

  it('keeps the Defender’s Duty apart from the Warden’s', () => {
    const picks = [vs(unit.defender), vs(unit.warden), vs(unit.helverin)]
    const rules = rulesOf(picks, 2)
    const read = (profile: string) => {
      const rule = rules.find((candidate) => dutyOf(candidate) === profile)
      return (
        rule && {
          scope: rule.scope,
          notCalculated: combatRuleNotCalculated(rule, ['attacker', 'defender']),
          choices: combatRuleChoices(rule).length,
        }
      )
    }
    expect([dutiesOf(rulesOf(picks, 0)), dutiesOf(rulesOf(picks, 1)), read(duty.defender)?.scope, read(duty.warden)]).toEqual([
      [],
      [],
      'nearby',
      { scope: 'nearby', notCalculated: false, choices: 1 },
    ])
    // VS Data gives the Defender's Duty no choice up to v1.9.0 and a defence from v1.10.0, so either pin passes.
    const defender = rules.find((candidate) => dutyOf(candidate) === duty.defender)!
    expect(combatRuleChoices(defender).flatMap(({ effects }) => effects.filter(({ role }) => role !== 'defender'))).toEqual([])
  })

  describe('in a battle', () => {
    // Built once the snapshot is loaded.
    const picks = () => [vs(unit.crusader), vs(unit.helverin)]
    /** The freeze as a battle's log holds it, read back through the command that fields the army. */
    const logged = (frozen: FrozenCombat) => {
      const command = commandSchema.parse({ kind: 'attach-roster', roster: { name: 'Army', text: 'Knights', frozenCombat: frozen } })
      return command.kind === 'attach-roster' ? command.roster.frozenCombat! : frozen
    }
    const read = (frozen: FrozenCombat) => frozenCombatants(logged(frozen), picks(), [0, 1], [])!
    const fresh = () =>
      frozenCombatIn(snapshot.catalogue, snapshot.rules, { ...list, picks: picks() }, undefined, { ...FIELDING_FREEZE, ms: Infinity })

    it('freezes the Duty on the Armiger, off until chosen', () => {
      const [knight, armiger] = read(fresh())
      expect([dutiesOf(knight!.rules), dutiesOf(armiger!.rules), activeCombatRules(armiger!.rules.filter(isDuty), {})]).toEqual([
        [],
        [[duty.crusader, 'nearby']],
        [],
      ])
    })

    // A battle fielded before the Duty reached the Armiger froze it on the Knight, and reopens as it was fielded.
    it('reopens a battle that froze the Duty on the Knight as it was frozen', () => {
      const [knight, armiger] = read(fresh())
      const { sourcePicks: _picks, ...rule } = [...knight!.rules, ...armiger!.rules].find(
        (candidate) => dutyOf(candidate) === duty.crusader,
      )!
      // The Duty as v0.18.35's freeze holds it: one of the Knight's own abilities, with the Knight's keywords and no
      // picks that bring it, its reading the same as the Armiger's now.
      const ownDuty: CombatRule = {
        ...rule,
        id: `unit:${duty.crusader}`,
        scope: 'unit',
        included: false,
        keywords: knight!.selected.keywords,
        own: true,
      }
      const withoutDuties = (member: FrozenCombatant) => member.rules.filter((candidate) => !isDuty(candidate))
      const fielded: FrozenCombatant[] = [
        { ...knight!, rules: [...withoutDuties(knight!), ownDuty] },
        { ...armiger!, rules: withoutDuties(armiger!) },
      ]
      const before = { table: [], units: { '0:0': JSON.stringify(fielded[0]), '1:1': JSON.stringify(fielded[1]) } }
      expect(read(before).map((member) => member?.rules)).toEqual(fielded.map((member) => member.rules))
    })
  })
})

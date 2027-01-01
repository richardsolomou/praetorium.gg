import { beforeAll, describe, expect, it } from 'vitest'
import {
  activeCombatRules,
  battlePickOf,
  combatRuleKey,
  combatRuleOptions,
  combatRuleProfiles,
  combatRuleSelections,
  type CombatRule,
  type CombatRuleEffect,
} from '../src/core/combatRules'
import { combatantSnapshot } from '../src/core/combatantSnapshot'
import { combatUnitTarget } from '../src/core/combatUnit'
import type { RosterPick } from '../src/core/roster'
import { pickCpGains } from '../src/shared/abilityCpGains'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { defaultSnapshot } from '../src/shared/combatSnapshots'
import type { LoadedRules } from '../src/shared/rules'
import { vsOnlyUnitsIn, vsUnitName } from '../src/shared/vsDataOffers'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData, pickSheet } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('what a leader brings the unit it leads', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /**
   * A unit led by a character, both in the book printing both, in its Detachment of this name or else its first, each as
   * VS Data first fields it.
   */
  const led = (book: RegExp, unit: string, leader: string, { detachment = '' } = {}) => {
    const entryOf = (catalogueId: string, name: string) =>
      vsOnlyUnitsIn(loaded, catalogueId).find((offered) => vsUnitName(offered.unit) === name)?.entryId
    const catalogueId = loaded.factions.find(
      (faction) => book.test(faction.name) && entryOf(faction.id, unit) && entryOf(faction.id, leader),
    )!.id
    const options = loaded.detachments.get(catalogueId)!.options
    const list = { catalogueId, detachmentIds: [(options.find((option) => option.name === detachment) ?? options[0]!).id] }
    const pick = (name: string): RosterPick => {
      const entryId = entryOf(catalogueId, name)!
      return { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    }
    return { ...list, picks: [pick(unit), { ...pick(leader), attachedTo: 0 }] }
  }

  const combatantOf = (list: ReturnType<typeof led>) =>
    rosterCombatant(loaded, rules, { ...list, pickIndex: 0 }, undefined, { attachmentChoices: false })!

  it('keeps Formidable Resolve on the Inquisitor and restores the old attached switch', () => {
    const enhancement = 'imperial-agents.ordo-malleus-daemon-hunters.formidable-resolve'
    const record = `ability:${enhancement}`
    const list = led(/Agents/, 'Inquisitorial Agents', 'Inquisitor')
    const detachment = loaded.detachments
      .get(list.catalogueId)!
      .options.find(({ id }) => loaded.vsRoster?.detachments[id] === 'imperial-agents.ordo-malleus-daemon-hunters')!
    const [agents, inquisitor] = list.picks
    const attached = {
      ...list,
      detachmentIds: [detachment.id],
      picks: [agents!, { ...inquisitor!, vs: { ...inquisitor!.vs!, enhancement } }],
    }
    const apart = combatantOf({ ...attached, picks: [agents!, { ...attached.picks[1]!, attachedTo: undefined }] })
    const ledAgents = combatantOf(attached)
    const legacy = `roster:vs:${enhancement}`
    const wounds = (projection: typeof apart, choices: Record<string, number>) => {
      const allRules = [projection, ...projection.companions].flatMap((member) => member.rules)
      const snapshot = combatantSnapshot(projection, combatRuleSelections(allRules, choices))
      return combatUnitTarget(snapshot, 'ranged').target?.groups.map((group) => group.wounds)
    }
    expect(apart.rules.some((rule) => rule.choiceRuleRecord === record)).toBe(false)
    expect(wounds(apart, { [legacy]: 1 })).toEqual([1])
    expect(wounds(ledAgents, {})).toEqual([1, 5])
    expect(wounds(ledAgents, { [legacy]: 0 })).toEqual([1, 4])
  })

  it('keeps each one-model bearer’s active copy of a shared record', () => {
    const list = led(/Astra Militarum/, 'Cadian Shock Troops', 'Ministorum Priest')
    const record = 'ability:astra-militarum.ministorum-priest.holy-piety'
    const [squad, priest] = list.picks
    const ownWound: CombatRuleEffect = { role: 'defender', phases: ['ranged'], wounds: 1 }
    const shared: CombatRuleEffect = { role: 'defender', phases: ['ranged'], invulnerable: 5 }
    const reading = (bearerOnly: boolean) => ({
      compiled: {
        choices: [{ label: 'Active', effects: [{ ...ownWound, ...(bearerOnly ? { bearerOnly: true as const } : {}) }, { ...shared }] }],
        defaultChoice: 1,
      },
      legacy: [],
      legacyDefault: 0,
      roles: ['defender' as const],
    })
    const facts = {
      ...loaded.vsRoster!.facts,
      [record]: {
        combat: {
          judging: { reachesAttached: true as const, target: null },
          readings: { 'unit:1:1': [0], 'attached:1:1': [0], 'attached:0:1': [1] },
          leaves: [reading(false), reading(true)],
        },
      },
    }
    const fixture = { ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }
    const picks = [squad!, priest!, priest!]
    const projection = rosterCombatant(fixture, rules, { ...list, detachmentIds: [], picks, pickIndex: 0 }, undefined, {
      attachmentChoices: false,
    })!
    expect(projection.attachmentErrors).toEqual([])
    const rulesAt = (pickIndex: number) => {
      const member = pickIndex ? projection.companions.find((each) => each.pickIndex === pickIndex)! : projection
      return activeCombatRules(
        member.rules.filter((rule) => rule.choiceRuleRecord === record),
        {},
      )
    }
    expect(rulesAt(0)).toMatchObject([{ effects: [shared] }])
    expect(rulesAt(1)).toMatchObject([{ ownerPick: 1, effects: [ownWound, shared] }])
    expect(rulesAt(2)).toMatchObject([{ ownerPick: 2, effects: [ownWound, shared] }])
  })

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

  // Mortal Sorcery (Aura), printed on the Exalted Sorcerer and the Rubric Marines alike, grants the led unit Mortal Sorcery,
  // and so does the Detachment's Infernal Pacts, both linking the aura's record: the chip holds that record for its text,
  // and the record gains no CP, so the led unit gains none from it.
  it('gives the chip of an ability a pair’s own rule grants the record its grant names, and no CP gain', () => {
    const sorcerer = led(/Thousand Sons/, 'Rubric Marines', 'Exalted Sorcerer', { detachment: 'Changehost of Deceit' })
    const chip = pickSheet(loaded, rules, { ...sorcerer, pickIndex: 0 })?.abilities.find(
      (ability) => ability.id.startsWith('granted:') && ability.name === 'Mortal Sorcery',
    )
    expect({ grantRecord: chip?.grantRecord, grantStatedIn: chip?.grantStatedIn, gains: pickCpGains(loaded, sorcerer).get(0) }).toEqual({
      grantRecord: 'thousand-sons.changehost-of-deceit.mortal-sorcery-aura',
      grantStatedIn: undefined,
      gains: undefined,
    })
  })

  // An Attached unit has every keyword of the units it is made of, and its models none but their own.
  describe('reading its own abilities by the keywords of the unit it leads', () => {
    const ruleOf = (member: { rules: readonly CombatRule[] } | undefined, name: string) => member?.rules.find((rule) => rule.name === name)

    it('gives a leader what Doctrina Imperatives add for a BATTLELINE unit only while it leads one', () => {
      const list = led(/Adeptus Mechanicus/, 'Skitarii Rangers', 'Tech-Priest Dominus')
      const alone = { ...list, picks: [{ ...list.picks[1]!, attachedTo: undefined }] }
      const conqueror = (member: { rules: readonly CombatRule[] }) =>
        battlePickOf(ruleOf(member, 'Doctrina Imperatives')!, ['CONQUEROR IMPERATIVE'])?.effects.flatMap(({ characteristic }) =>
          characteristic ? [characteristic.kind] : [],
        )
      expect([conqueror(combatantOf(list).companions[0]!), conqueror(combatantOf(alone))]).toEqual([
        ['weapon-skill', 'armour-penetration'],
        ['weapon-skill'],
      ])
    })

    it('keeps an ability for the models with a keyword off a leader without it', () => {
      const datasmith = combatantOf(led(/Adeptus Mechanicus/, 'Kastelan Robots', 'Cybernetica Datasmith')).companions[0]
      const reached = ruleOf(datasmith, 'Battle Protocols')?.reading?.compiled?.choices.flatMap(({ effects }) => effects)
      expect(reached?.map(({ modelKeywords }) => modelKeywords)).toEqual([['KASTELAN ROBOTS'], ['KASTELAN ROBOTS'], ['KASTELAN ROBOTS']])
    })

    // For the Greater Good leaves out the datasheets that don't print it, as Aun'Shi's.
    it('keeps an army rule a unit prints while a leader whose datasheet prints none leads it', () => {
      const strikeTeam = combatantOf(led(/T'au Empire/, 'Strike Team', 'Aun’Shi [Legends]'))
      expect([strikeTeam, strikeTeam.companions[0]].map((member) => Boolean(ruleOf(member, 'For the Greater Good')))).toEqual([true, false])
    })
  })

  // A VS pick fights from VS Data's lines, which print a save that holds only against some attacks as a rule.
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
    const sheet = pickSheet(loaded, rules, { ...ahriman, pickIndex: 0 })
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

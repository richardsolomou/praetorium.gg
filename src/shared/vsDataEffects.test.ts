import { describe, expect, it } from 'vitest'
import { DEFAULT_COMBAT_OPTIONS, hitRollNeeded } from '../core/combat'
import { weaponFixture } from '../core/combat.fixtures'
import { optimizeLoadout } from '../core/combatLoadouts'
import {
  combatMatchup,
  loadoutSides,
  noExclusions,
  resolveCombatRequest,
  type CombatantSnapshot,
  type CombatRequest,
} from '../core/combatMatchup'
import { combatWeapons } from '../core/combatProfiles'
import { combatRuleOptions, combatRuleProfiles, combatRuleSelections, combatRuleWeapons, type CombatRule } from '../core/combatRules'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { combatReadingFor } from '../core/combatReading'
import { actsOutsideCombat, textFactsOfVsData } from './vsDataEffects'
import { vsDataEffectBlocksSchema } from './vsDataEffectBlocks'

const reroll = { role: 'attacker', attacks: ['melee'], rolls: { hitReroll: 'ones' } }
/** A combat block whose one reading holds in an own and an aura context. */
const combat = (reading: Record<string, unknown>) => ({
  combat: { readings: [reading], trees: [[{ reading: 0 }]], contexts: { 'own.many.known': 0, 'aura.many.known': 0 } },
})

/** A combat block of effects that always hold. */
const always = (...effects: object[]) => combat({ choices: [{ conditions: [], effects }], default: 1 })
const option = (name: string, effect: object = reroll) => ({ option: name, conditions: [{ kind: 'option' }], effects: [effect] })
type Facts = ReturnType<typeof textFactsOfVsData>
const leafAt = (facts: Facts, placement: string) => facts.combat!.leaves[facts.combat!.readings[placement]![0] as number]!
const firstEffect = (facts: Facts) => facts.combat!.leaves[0]!.compiled!.choices[0]!.effects[0]!
const values = (stats: Record<string, string>) => Object.entries(stats).map(([name, value]) => ({ name, value }))
/** A rule on a unit of these keywords, for a reading to be found by. */
const ruleOn = (keywords: string[], over: Partial<CombatRule> = {}): CombatRule => ({
  id: 'rule',
  name: 'Rule',
  source: 'Unit',
  description: '',
  scope: 'unit',
  keywords,
  ...over,
})

it('starts a unit’s own ability on its unconditional choice', () => {
  const facts = textFactsOfVsData(always(reroll))
  expect(leafAt(facts, 'unit:0:1').compiled!.defaultChoice).toBe(1)
})

it('starts on the typed reading even when a conditional choice comes first', () => {
  const facts = textFactsOfVsData(
    combat({
      choices: [
        { conditions: [{ kind: 'enemy-status', status: 'ASSAILED' }], effects: [reroll] },
        { conditions: [], effects: [reroll] },
      ],
      default: 2,
    }),
  )
  expect(leafAt(facts, 'unit:0:1').compiled!.defaultChoice).toBe(2)
})

it('starts another unit’s aura off, whatever VS Data says holds', () => {
  const facts = textFactsOfVsData(always(reroll))
  expect(leafAt(facts, 'nearby:0:1').compiled!.defaultChoice).toBe(0)
})

it('starts a unit in the state its rule names', () => {
  const facts = textFactsOfVsData(combat({ choices: [option('Assault'), option('Defence')], default: 2 }))
  expect(leafAt(facts, 'nearby:0:1').compiled!.defaultChoice).toBe(2)
})

it('reads a Stratagem’s Fight phase placement', () => {
  const facts = textFactsOfVsData({
    combat: { readings: [{ choices: [], default: 0 }], trees: [[{ reading: 0 }]], contexts: { 'stratagem-fight.one.unknown': 0 } },
  })
  expect(Object.keys(facts.combat!.readings)).toEqual(['stratagem:1:0:melee'])
})

it('keeps attacker scope on its addressed effect across the combat projection', () => {
  const block = always({ role: 'defender', attacks: ['melee'], invulnerable: 4 }, { role: 'defender', attacks: ['melee'], feelNoPain: 5 })
  const combatAttackerScopes = [
    { reading: 0, choice: 0, index: 0, attackerScope: 'triggering-enemy' },
    { reading: 0, choice: 0, index: 1, attackerScope: 'all-attackers' },
  ]
  const facts = textFactsOfVsData({ ...block, combatAttackerScopes })
  const effects = facts.combat!.leaves[0]!.compiled!.choices[0]!.effects
  expect(effects.map((effect) => effect.allAttackers)).toEqual([undefined, true])
})

it('reads fight-on-death scope from the typed extra attack without changing its duration', () => {
  const facts = textFactsOfVsData({
    extraAttacks: [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', lasts: 'phase' }],
    stratagemTarget: { side: 'friendly', entity: 'unit', count: 1 },
    combatAttackerScopes: [{ extraAttack: 0, attackerScope: 'all-attackers' }],
  })
  expect(firstEffect(facts)).toMatchObject({ allAttackers: true, afterDestroyed: { when: 'after-attacker' } })
  expect(facts.stratagemCombat?.duration).toBe('phase')
})

const leadership = { role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'leadership', set: 6 } }

it('reads a characteristic a rule always sets on its own unit', () => {
  const facts = textFactsOfVsData(
    combat({ choices: [], default: 0, shown: { choices: [{ conditions: [], effects: [leadership] }], default: 1 } }),
  )
  expect(facts.characteristics).toEqual([{ kind: 'leadership', set: 6 }])
})

it('leaves a characteristic a condition changes to the simulator', () => {
  const facts = textFactsOfVsData(combat({ choices: [{ conditions: [{ kind: 'charged' }], effects: [leadership] }], default: 0 }))
  expect(facts.characteristics).toBeUndefined()
})

it('names a choice by its conditions', () => {
  const facts = textFactsOfVsData(
    combat({ choices: [{ conditions: [{ kind: 'charged' }, { kind: 'within', inches: 6 }], effects: [reroll] }], default: 0 }),
  )
  expect(facts.combat!.leaves[0]!.compiled!.choices[0]!.label).toBe('Charged this turn · Within 6"')
})

it.each([
  ['alone', [], { min: 1, max: 6, only: true }],
  ['beside a stated condition', [{ kind: 'stated' }], { min: 1, max: 6 }],
])('keeps on a choice the wounds VS Data types it holds under, %s', (_, others, woundsRemaining) => {
  const conditions = [{ kind: 'wounds-remaining', min: 1, max: 6 }, ...others]
  const facts = textFactsOfVsData(combat({ choices: [{ conditions, effects: [reroll] }], default: 0 }))
  expect(facts.combat!.leaves[0]!.compiled!.choices[0]!.woundsRemaining).toEqual(woundsRemaining)
})

it('gives a named weapon one bonus and the unit’s other melee weapons another', () => {
  const melee = (name: string) => ({
    id: name,
    name,
    type: 'Melee Weapons',
    count: 1,
    values: values({ A: '3', WS: '3+', S: '5', AP: '-1', D: '1', Keywords: '' }),
  })
  const sheet = datasheetFixture({ profiles: [melee('Chainsword'), melee('Thunder Hammer')] })
  const facts = textFactsOfVsData(
    combat({
      choices: [
        {
          conditions: [{ kind: 'charged' }],
          effects: [
            { role: 'attacker', attacks: ['melee'], weapon: 'Thunder Hammer', rolls: { hitModifier: 1 } },
            { role: 'attacker', attacks: ['melee'], excludedWeapons: ['Thunder Hammer'], characteristic: { name: 'damage', add: 1 } },
            { role: 'attacker', attacks: ['melee'], weaponAbility: 'SUSTAINED HITS 1' },
          ],
        },
      ],
      default: 0,
    }),
  )
  const active = [{ name: 'Full-throttle Assault', effects: facts.combat!.leaves[0]!.compiled!.choices[0]!.effects }]
  const used = combatWeapons(combatRuleProfiles(sheet, active, 'attacker'), [], 'melee').map((entry) => ({ ...entry, count: 1 }))
  expect(
    combatRuleWeapons(sheet, used, active, 'attacker', 'melee', []).map((weapon) => ({
      sustained: weapon.sustained,
      hitModifier: weapon.hitModifier ?? 0,
      damage: weapon.damage.bonus,
    })),
  ).toEqual([
    { sustained: 1, hitModifier: 0, damage: 2 },
    { sustained: 1, hitModifier: 1, damage: 1 },
  ])
})

it('reads a halved Attacks characteristic', () => {
  const halved = { role: 'attacker', attacks: ['ranged', 'melee'], characteristic: { name: 'attacks', divide: 2 } }
  const facts = textFactsOfVsData(always(halved))
  expect(firstEffect(facts).characteristic).toEqual({ kind: 'attacks', divide: 2 })
})

describe('a once-per-battle save that lasts one phase, as The Emperor’s Shield', () => {
  const unit = (name: string): CombatantSnapshot => ({
    sheet: datasheetFixture({
      id: name,
      name,
      keywords: ['Infantry'],
      profiles: [
        { id: `${name}:model`, name, type: 'Unit', values: values({ T: '9', Sv: '7+', W: '9' }) },
        { id: `${name}:gun`, name: 'Gun', type: 'Ranged Weapons', count: 1, values: values({ A: '6', BS: '3+', S: '5', AP: '0', D: '1' }) },
        {
          id: `${name}:sword`,
          name: 'Sword',
          type: 'Melee Weapons',
          count: 1,
          values: values({ A: '6', WS: '3+', S: '5', AP: '0', D: '1' }),
        },
      ],
    }),
    models: 1,
    carriers: [
      {
        name,
        models: 1,
        weapons: [
          { name: 'Gun', count: 1, profileIds: [`${name}:gun`] },
          { name: 'Sword', count: 1, profileIds: [`${name}:sword`] },
        ],
      },
    ],
  })
  /**
   * The defender's 3+ invulnerable save and -1 to be wounded in each phase alone and in each phase of the combined
   * estimate, and whether a combined loadout search scores what the combined estimate does; as the real record, the
   * activated choice repeats the -1 the ability always gives.
   */
  const defence = (activated: Record<string, unknown>, choice: number, attacks = ['ranged', 'melee']) => {
    const wounded = { role: 'defender', attacks, rolls: { woundModifier: -1 } }
    const facts = textFactsOfVsData({
      combat: {
        readings: [
          {
            choices: [
              { conditions: [], effects: [wounded] },
              { conditions: [activated], effects: [wounded, { role: 'defender', attacks, invulnerable: 3 }] },
            ],
            default: 0,
          },
        ],
        trees: [[{ reading: 0 }]],
        contexts: { 'own.one.known': 0 },
      },
    })
    const placed = ruleOn(['Infantry'], { id: 'shield', models: 1 })
    const rule = { ...placed, reading: combatReadingFor(facts.combat!, placed)! }
    const defender = { ...unit('Lion'), rules: combatRuleSelections([rule], { shield: choice }).active([rule]) }
    const attacker = unit('Attacker')
    const matchup = combatMatchup(attacker, defender, { preferences: {}, excluded: noExclusions(), allocation: [] })
    const request = matchup.request({})
    const phases = ({ ranged, melee }: Pick<CombatRequest, 'ranged' | 'melee'>) =>
      [ranged, melee].map((input) => [input?.target.groups[0]!.invulnerable, input?.options.woundModifier])
    const candidate = {
      pickIndex: 0,
      pick: { entryId: 'attacker' },
      models: 1,
      rules: [],
      carriers: [...attacker.carriers],
      sheet: attacker.sheet,
    }
    const searched = optimizeLoadout(
      { candidates: [{ members: [candidate] }] },
      { sheet: attacker.sheet, models: 1, preferences: {}, excluded: noExclusions(), ...loadoutSides(matchup, ['Infantry'], {}) },
    ).best?.result.meanDamage
    return {
      alone: phases(request),
      combined: phases(request.sequence ?? request),
      searched: searched !== undefined && Math.abs(searched - resolveCombatRequest(request).combined!.result!.meanDamage) < 1e-9,
    }
  }

  it('holds in the fight once switched on, in shooting once picked there, in the one phase it reaches, and in both without lasting a phase', () => {
    const both = [
      [3, -1],
      [3, -1],
    ]
    const shot = [
      [3, -1],
      [null, 0],
    ]
    expect({
      fight: defence({ kind: 'activated', lasts: 'phase' }, 2),
      shooting: defence({ kind: 'activated', lasts: 'phase' }, 3),
      everyPhase: defence({ kind: 'activated' }, 2),
      shootingOnly: defence({ kind: 'activated', lasts: 'phase' }, 2, ['ranged']),
    }).toEqual({
      fight: {
        alone: both,
        combined: [
          [null, -1],
          [3, -1],
        ],
        searched: true,
      },
      shooting: {
        alone: both,
        combined: [
          [3, -1],
          [null, -1],
        ],
        searched: true,
      },
      everyPhase: { alone: both, combined: both, searched: true },
      shootingOnly: { alone: shot, combined: shot, searched: true },
    })
  })
})

describe('a rule that changes the Damage of an attack to 0', () => {
  const zeroed = (over: object = {}) => ({
    role: 'defender',
    attacks: ['ranged', 'melee'],
    zeroDamage: { when: 'failed-save', attacks: 1 },
    ...over,
  })
  const reading = (effect: object, conditions: object[] = [{ kind: 'activated', lasts: 'phase' }]) =>
    textFactsOfVsData({
      combat: {
        readings: [{ choices: [{ conditions, effects: [effect] }], default: conditions.length ? 0 : 1, roles: ['defender'] }],
        trees: [[{ reading: 0 }]],
        contexts: { 'own.one.known': 0 },
      },
    })
  /** Two automatic hits of Damage 3 in each phase, wounding on 2+, at a model without a save. */
  const lost = (facts: Facts, choice?: number) => {
    const placed = ruleOn(['Infantry'], { id: 'ward', models: 1 })
    const rule = { ...placed, reading: combatReadingFor(facts.combat!, placed)! }
    const weapon = (id: string, type: string) => ({
      id,
      name: id,
      type,
      count: 1,
      values: values({ A: '2', BS: '2+', WS: '2+', S: '8', AP: '0', D: '3', Keywords: 'Torrent' }),
    })
    const snapshot: CombatantSnapshot = {
      sheet: datasheetFixture({
        keywords: ['Infantry'],
        profiles: [
          { id: 'model', name: 'Unit', type: 'Unit', values: values({ T: '4', Sv: '7+', W: '20' }) },
          weapon('Gun', 'Ranged Weapons'),
          weapon('Sword', 'Melee Weapons'),
        ],
      }),
      models: 1,
      carriers: [{ name: 'Unit', models: 1, weapons: ['Gun', 'Sword'].map((id) => ({ name: id, count: 1, profileIds: [id] })) }],
    }
    const rules = combatRuleSelections([rule], choice === undefined ? {} : { ward: choice }).active([rule])
    const matchup = combatMatchup(snapshot, { ...snapshot, rules }, { preferences: {}, excluded: noExclusions(), allocation: [] })
    const { ranged, melee, combined } = resolveCombatRequest(matchup.request({}))
    return [ranged, melee, combined].map((phase) => phase!.result!.meanDamage)
  }
  // Each phase wounds 5/3 times on average, and at least once 35/36 of the time.
  const [plain, spent] = [5, 5 - 3 * (35 / 36)] as const

  it('starts off, then covers one attack in the phase it is used in', () => {
    const facts = reading(zeroed())
    const near = (expected: number[]) => expected.map((mean) => expect.closeTo(mean))
    expect(lost(facts)).toEqual(near([plain, plain, 2 * plain]))
    expect(lost(facts, 2)).toEqual(near([spent, spent, plain + spent]))
  })

  it('covers one in every phase where it always applies', () => {
    expect(lost(reading(zeroed(), []))).toEqual([spent, spent, 2 * spent].map((mean) => expect.closeTo(mean)))
  })

  it('covers one in shooting and the fight together where it is counted by the turn', () => {
    const facts = reading(zeroed({ zeroDamage: { when: 'failed-save', attacks: 1, per: 'turn' } }), [])
    // Neither phase wounds 1/36² of the time, so one of the two spends it otherwise.
    expect(lost(facts)).toEqual([spent, spent, 2 * plain - 3 * (1 - 1 / 36 ** 2)].map((mean) => expect.closeTo(mean)))
  })

  it.each([
    ['against some weapons alone', { weaponHas: 'MELTA' }],
    ['on an attacker', { role: 'attacker' }],
  ])('is not calculated %s', (_, over) => {
    expect(reading(zeroed(over)).combat!.leaves[0]!.compiled).toBeNull()
  })
})

/** Grants given under one of a rule's options, to units the player picks each battle round. */
const optionGrants = {
  abilities: [
    {
      ability: 'Stealth',
      to: 'unit',
      named: true,
      option: 'Smoke Shells',
      picked: { timing: { at: 'round-start', turn: 'any' } },
      conditional: true,
    },
  ],
  keywords: [
    {
      keyword: 'HALO OVERRIDE',
      to: 'unit',
      picked: { count: 2, timing: { at: 'phase-start', phase: 'command', turn: 'own' } },
      conditional: true,
    },
  ],
}

it('reads a grant under a rule option, picked during the battle, as a grants block it can read', () => {
  expect(vsDataEffectBlocksSchema.shape.grants.safeParse(optionGrants).success).toBe(true)
})

it('keeps the rule option a grant holds under', () => {
  const underOption = { abilities: [{ ability: 'Stealth', to: 'unit', named: true, option: 'Smoke Shells', conditional: true }] }
  expect(textFactsOfVsData({ grants: underOption }).abilityGrants?.grants[0]).toMatchObject({ option: 'Smoke Shells' })
})

it('keeps a bodyguard’s grant that leaves out the bearer, or needs another model beside it', () => {
  const grant = { ability: 'Feel No Pain 4+', to: 'models', models: 'CHARACTER', named: true, whileAttached: true, conditional: true }
  const grants = {
    abilities: [
      { ...grant, exceptBearer: true },
      { ...grant, beside: ['CHARACTER'] },
    ],
  }
  expect(vsDataEffectBlocksSchema.shape.grants.safeParse(grants).success).toBe(true)
  const read = { name: 'Feel No Pain 4+', recipient: 'models', models: 'CHARACTER', attached: true, conditional: true }
  expect(textFactsOfVsData({ grants }).abilityGrants?.grants).toEqual([read, read])
})

it('offers no pick as the battle begins for units a rule picks during it', () => {
  expect(textFactsOfVsData({ grants: optionGrants }).pickedGrants).toBeUndefined()
})

it('reads a grant under a rule option that is not conditional as a grants block it cannot read', () => {
  const unconditional = { abilities: [{ ability: 'Stealth', to: 'unit', option: 'Smoke Shells' }] }
  expect(vsDataEffectBlocksSchema.shape.grants.safeParse(unconditional).success).toBe(false)
})

it('offers no pick as the battle begins for units a rule picks only under one of its options', () => {
  const underOption = { abilities: [{ ability: 'Stealth', to: 'unit', option: 'Smoke Shells', picked: { count: 2 }, conditional: true }] }
  expect(textFactsOfVsData({ grants: underOption }).pickedGrants).toBeUndefined()
})

it('reads the abilities a rule takes away', () => {
  const facts = textFactsOfVsData({
    removes: { abilities: [{ ability: 'Stealth', to: 'bearer' }], keywords: [{ keyword: 'INFANTRY', to: 'bearer' }] },
  })
  expect(facts.abilityRemovals).toEqual([{ ability: 'Stealth', recipient: 'bearer' }])
})

it('reads how many of a rule’s options a player applies together', () => {
  const facts = textFactsOfVsData(combat({ choices: [option('Warp Blades'), option('Martial Excellence')], default: 0, picks: { max: 2 } }))
  expect(facts.combat!.leaves[0]!.picks).toBe(2)
})

it('reads the summary VS Data gives each option of a rule', () => {
  const facts = textFactsOfVsData({
    combat: {
      ...combat({ choices: [option('TAKE AIM!'), option('FIX BAYONETS!')], default: 0 }).combat,
      optionSummaries: { 'TAKE AIM!': 'Ranged attacks get +1 BS.' },
    },
  })
  expect(facts.combat!.leaves[0]!.optionSummaries).toEqual({ 'TAKE AIM!': 'Ranged attacks get +1 BS.' })
})

it('reads a change scaled by the unit’s size for the simulator alone, and prints none of it', () => {
  const per = { models: 5, in: ['unit'] }
  const strength = { role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', add: 1, per } }
  const scaledLeadership = { role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'leadership', add: -1, per } }
  const choices = [{ conditions: [], effects: [strength, scaledLeadership] }]
  const facts = textFactsOfVsData(combat({ choices, default: 1, shown: { choices, default: 1 } }))
  expect(leafAt(facts, 'unit:0:1').compiled!.choices[0]!.effects).toEqual([
    { role: 'attacker', phases: ['melee'], characteristic: { kind: 'strength', add: 1, per } },
  ])
  expect([facts.weaponChanges, facts.statChanges, facts.characteristics]).toEqual([undefined, undefined, undefined])
})

it.each([
  [
    'a defender’s change scaled by the unit’s size',
    { role: 'defender', attacks: ['melee'], characteristic: { name: 'damage', add: -1, per: { models: 5, in: ['unit'] } } },
  ],
  [
    'a set change scaled by the unit’s size',
    { role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', set: 6, per: { models: 5, in: ['unit'] } } },
  ],
  [
    'a dice change scaled by the unit’s size',
    {
      role: 'attacker',
      attacks: ['melee'],
      characteristic: { name: 'attacks', add: { dice: 1, sides: 3, bonus: 0 }, per: { models: 5, in: ['unit'] } },
    },
  ],
  [
    'mortal wounds VS Data places outside the attacks',
    {
      role: 'attacker',
      attacks: ['ranged'],
      mortalWounds: { timing: 'outside-attacks', rolls: 1, outcomes: [{ min: 4, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }] },
    },
  ],
  ['wounds the models regain', { role: 'defender', attacks: ['ranged', 'melee'], regainWounds: 1 }],
])('reads %s as not calculated', (_, effect) => {
  const facts = textFactsOfVsData(always(effect))
  expect(facts.combat!.leaves[0]!.compiled).toBeNull()
})

it('reads a combat block VS Data holds back as not calculated', () => {
  const unread = textFactsOfVsData({ combat: { unresolved: 'Not read yet.' } }).combat!
  expect(unread.leaves[unread.readings['nearby:0:1']![0] as number]).toEqual({
    compiled: null,
    legacy: [],
    legacyDefault: 0,
    roles: ['attacker', 'defender'],
  })
})

it('reads a reminder’s turn as Praetorium names it', () => {
  const facts = textFactsOfVsData({ reminder: { timings: [{ at: 'phase-start', phase: 'shooting', turn: 'opponent' }] } })
  expect(facts.reminder).toEqual({ timings: [{ moment: 'phase-start', phase: 'shooting', turn: 'opponent-turn' }] })
})

it('uses a stated reminder event even when an effect suggested another boundary', () => {
  const afterAttacks = { at: 'after-fight-attacks' }
  const opponentStep = { at: 'battle-shock-step', turn: 'opponent' }
  const heals = { entries: [{ kind: 'model', to: 'bearer', wounds: 1, when: { phase: 'fight', turn: 'any' } }] }
  const legacy = textFactsOfVsData({ heals }).reminder
  const eventsOnly = textFactsOfVsData({ heals, reminder: { events: [afterAttacks] } }).reminder
  const current = textFactsOfVsData({
    heals,
    reminder: {
      events: [afterAttacks, opponentStep],
      timings: [{ at: 'phase-end', phase: 'fight', turn: 'any' }],
    },
  }).reminder
  expect(legacy?.timings).toEqual([{ moment: 'phase-start', phase: 'fight', turn: 'either' }])
  expect(eventsOnly?.timings).toEqual([{ moment: 'phase-end', phase: 'fight', turn: 'either' }])
  expect(current?.timings).toEqual([
    { moment: 'phase-end', phase: 'fight', turn: 'either' },
    { moment: 'phase-start', phase: 'command', turn: 'opponent-turn' },
  ])
})

it('infers reminders from current effects only for the two records waiting on typed reminders', () => {
  const record = 'ability:other-army.terminatus-assault'
  const deathwatch = 'ability:deathwatch.deathwatch-terminator-squad.terminatus-assault'
  const kaptaris = 'ability:adeptus-custodes.shadowkeepers.favoured-katah-kaptaris'
  const charge = { battleShock: { tests: [{ to: 'engaged', after: 'charge-move' }] } }
  const fight = { battleShock: { tests: [{ to: 'engaged', when: { phase: 'fight', turn: 'any' }, conditional: true }] } }
  const read = (blocks: Record<string, unknown>, release: string, id = record) =>
    textFactsOfVsData(blocks, { release, record: id }).reminder?.timings
  const chargeEnd = [{ moment: 'phase-end', phase: 'charge', turn: 'your-turn' }]
  const fightStart = [{ moment: 'phase-start', phase: 'fight', turn: 'either' }]

  expect(read(charge, '1.13.0')).toEqual(chargeEnd)
  expect(read(charge, '1.14.0')).toBeUndefined()
  expect(read(charge, 'rules-mfm-1-7-v2.0.0')).toBeUndefined()
  expect(read(charge, '1.14.0', deathwatch)).toEqual(chargeEnd)
  expect(read(fight, '1.14.0', kaptaris)).toEqual(fightStart)
  expect(read({ ...charge, reminder: { events: [{ at: 'after-charge-move' }] } }, '1.15.0', deathwatch)).toEqual(chargeEnd)
  expect(read({ ...fight, reminder: { timings: [{ at: 'phase-start', phase: 'fight', turn: 'any' }] } }, '1.15.0', kaptaris)).toEqual(
    fightStart,
  )
  expect(read({ ...fight, reminder: { timings: [] } }, '1.15.0', kaptaris)).toEqual([])
})

it('keeps one Fight alert for both fight moves and places after-shooting in the owner’s turn by default', () => {
  const facts = textFactsOfVsData({ reminder: { events: [{ at: 'pile-in' }, { at: 'consolidation' }, { at: 'after-shooting' }] } })
  expect(facts.reminder?.timings).toEqual([
    { moment: 'phase-start', phase: 'fight', turn: 'either' },
    { moment: 'phase-end', phase: 'shooting', turn: 'your-turn' },
  ])
})

it('opens an advance alert for a Command window and for selecting a unit to move', () => {
  const facts = textFactsOfVsData({
    reminder: {
      events: [
        { at: 'during-command-phase', turn: 'own' },
        { at: 'unit-selected-to-move', turn: 'own' },
      ],
    },
  })
  expect(facts.reminder?.timings).toEqual([
    { moment: 'phase-start', phase: 'command', turn: 'your-turn' },
    { moment: 'phase-start', phase: 'movement', turn: 'your-turn' },
  ])
})

it('reads a Stratagem on a destroyed model, its Deadly Demise picked or rolled around it, as not calculated', () => {
  const effect = (fields: object) => ({ role: 'attacker', attacks: ['ranged', 'melee'], ...fields })
  const around = { timing: 'outside-attacks', rolls: 1, to: 'around-destroyed', withinInches: 6 }
  const outcomes = [{ min: 4, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }]
  const detonator = (mortalWounds: object) =>
    combat({
      choices: [
        { conditions: [{ kind: 'stated', label: 'Has Deadly Demise' }], effects: [effect({ deadlyDemise: { results: [1, 6] } })] },
        { conditions: [{ kind: 'stated', label: 'No Deadly Demise' }], effects: [effect({ mortalWounds })] },
      ],
      default: 0,
    })
  const read = detonator({ ...around, outcomes })
  expect(vsDataEffectBlocksSchema.safeParse(read).success).toBe(true)
  expect(textFactsOfVsData(read).combat!.leaves[0]!.compiled).toBeNull()
  const { withinInches: _range, ...unmeasured } = around
  expect(vsDataEffectBlocksSchema.safeParse(detonator({ ...unmeasured, outcomes })).success).toBe(false)
})

it('calculates the rest of a rule whose models also regain wounds, as Feel No Pain beside it', () => {
  const feelNoPain = { role: 'defender', attacks: ['ranged', 'melee'], feelNoPain: 6 }
  const facts = textFactsOfVsData(
    combat({
      choices: [
        { conditions: [], effects: [feelNoPain] },
        { conditions: [{ kind: 'charged' }], effects: [feelNoPain, { role: 'defender', attacks: ['ranged', 'melee'], regainWounds: 1 }] },
      ],
      default: 1,
    }),
  )
  expect(firstEffect(facts).feelNoPain).toBe(6)
})

it("reads an attachment list that replaces its bearer's and holds only for some bearers", () => {
  const facts = textFactsOfVsData({ attachment: { units: ['RAVENERS'], replaces: true, bearerKeywords: ['INFANTRY'] } })
  expect(facts.attachment).toEqual({ names: ['RAVENERS'], replaces: true, bearerKeywords: ['INFANTRY'] })
})

it('reads the role an attachment list names', () => {
  const role = (given: string) => textFactsOfVsData({ attachment: { units: ['DESTROYERS'], role: given } }).attachment?.kind
  expect([role('supports'), role('leads')]).toEqual(['support', 'leader'])
})

it('refuses a role VS Data does not name, or one without units', () => {
  const read = (attachment: Record<string, unknown>) => textFactsOfVsData({ attachment })
  expect([
    read({ units: ['DESTROYERS'], role: 'support' }).attachment,
    read({ substitutes: ['TACTICAL SQUAD'], role: 'supports' }).substitutes,
  ]).toEqual([undefined, undefined])
})

it('refuses a role beside a replacing or bearer-limited list, which attachment legality cannot place yet', () => {
  const read = (attachment: Record<string, unknown>) => textFactsOfVsData({ attachment }).attachment
  expect([
    read({ units: ['DESTROYERS'], role: 'supports', replaces: true }),
    read({ units: ['DESTROYERS'], role: 'supports', bearerKeywords: ['INFANTRY'] }),
    read({ units: ['DESTROYERS'], role: 'supports' })?.names,
  ]).toEqual([undefined, undefined, ['DESTROYERS']])
})

it('reads an Order allowance that holds only while leading', () => {
  const facts = textFactsOfVsData({ options: { allowances: [{ options: 'Orders', limit: 2, whileLeading: true }] } })
  expect(facts.battleChoiceAllowances).toEqual([{ options: 'Orders', limit: 2, leading: true }])
})

it('reads the rules whose options a rule gives a unit its own pick of', () =>
  expect(textFactsOfVsData({ options: { picks: [{ rule: 'Combat Doctrines', to: 'unit' }] } }).choicePicks).toEqual([
    { rule: 'Combat Doctrines', to: 'unit' },
  ]))

it('holds back a pick for units by keyword that names none, and one for other recipients that names some', () => {
  const pick = (extra: object) =>
    vsDataEffectBlocksSchema.shape.options.safeParse({ picks: [{ rule: 'Combat Doctrines', ...extra }] }).success
  expect([
    pick({ to: 'units', recipientKeywords: ['INFANTRY'] }),
    pick({ to: 'units' }),
    pick({ to: 'unit', recipientKeywords: ['INFANTRY'] }),
  ]).toEqual([true, false, false])
})

it('rolls mortal wounds once per point of Toughness where VS Data says so', () => {
  const mortals = {
    timing: 'before',
    rolls: 1,
    perToughness: true,
    max: 6,
    outcomes: [{ min: 5, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }],
  }
  const facts = textFactsOfVsData(always({ role: 'attacker', attacks: ['melee'], mortalWounds: mortals }))
  expect(firstEffect(facts).mortalWounds).toMatchObject({ perToughness: true, limit: 6 })
})

it('gives the defender its single save re-roll', () => {
  const rolls = { singleRerolls: ['save'] }
  const facts = textFactsOfVsData(always({ role: 'defender', attacks: ['ranged'], rolls }))
  expect(firstEffect(facts).options).toEqual({ singleRerolls: ['save'] })
})

it('gives a keyword a rule grants as an ability of that name', () => {
  const facts = textFactsOfVsData({ grants: { keywords: [{ keyword: 'MOBILE', to: 'unit' }] } })
  expect(facts.abilityGrants!.grants).toEqual([{ written: 'Mobile', recipient: 'unit', keyword: true }])
})

it('reads a grant VS Data types as a core ability, and refuses a value that core ability does not take', () => {
  const deepStrike = { ability: 'Deep Strike', to: 'unit', core: { ability: 'deep-strike' } }
  expect(textFactsOfVsData({ grants: { abilities: [deepStrike] } }).abilityGrants!.grants).toEqual([
    { written: 'Deep Strike', recipient: 'unit', core: { ability: 'deep-strike' } },
  ])
  const valued = { ...deepStrike, core: { ability: 'deep-strike', inches: 9 } }
  expect(vsDataEffectBlocksSchema.shape.grants.safeParse({ abilities: [valued] }).success).toBe(false)
})

it('leaves out a deployment ability VS Data grants conditionally, as after a return from Strategic Reserves, by the core ability it types', () => {
  const typed = { ability: 'Teleport Strike', to: 'unit', conditional: true, core: { ability: 'deep-strike' } }
  const named = { ability: 'Deep Strike', to: 'unit', conditional: true }
  expect(textFactsOfVsData({ grants: { abilities: [typed, named] } }).abilityGrants!.grants).toEqual([
    { written: 'Deep Strike', recipient: 'unit', conditional: true },
  ])
})

it('leaves out a grant only the units the player picks gain, and keeps the rest of the block', () => {
  const picked = {
    ability: 'Deep Strike',
    to: 'unit',
    picked: { count: 1, limited: true },
    conditional: true,
    recipientKeywords: ['GRAVIS'],
  }
  const facts = textFactsOfVsData({ grants: { abilities: [picked, { ability: 'Stealth', to: 'unit' }] } })
  expect(facts.abilityGrants!.grants).toEqual([{ written: 'Stealth', recipient: 'unit' }])
})

it('keeps the units a grant is for, as a Detachment rule names them', () => {
  const grant = { ability: 'Stealth', to: 'unit', recipientKeywords: ['INFANTRY'] }
  expect(textFactsOfVsData({ grants: { abilities: [grant] } }).abilityGrants!.grants).toEqual([
    { written: 'Stealth', recipient: 'unit', recipients: ['INFANTRY'] },
  ])
})

it('offers a grant only the units the player picks gain, for the units it names', () => {
  const picked = { ability: 'Deep Strike', to: 'unit', picked: { count: 1 }, conditional: true, recipientKeywords: ['GRAVIS', 'PHOBOS'] }
  expect(textFactsOfVsData({ grants: { abilities: [picked] } }).pickedGrants).toEqual([
    { ability: 'Deep Strike', recipients: ['GRAVIS', 'PHOBOS'], count: 1 },
  ])
})

it('keeps a conditional grant whose condition is the unit it attaches to', () => {
  const grant = {
    ability: 'Deep Strike',
    to: 'bearer',
    conditional: true,
    core: { ability: 'deep-strike' },
    counterpart: ['WORLD EATERS POSSESSED'],
  }
  const facts = textFactsOfVsData({ grants: { abilities: [grant] } })
  expect(facts.abilityGrants!.grants).toHaveLength(1)
})

it('keeps another ability VS Data grants conditionally, as Feel No Pain to the Officers a bodyguard shares a unit with', () => {
  const grant = { ability: 'Feel No Pain 4+', to: 'models', models: 'OFFICER', conditional: true }
  expect(textFactsOfVsData({ grants: { abilities: [grant] } }).abilityGrants!.grants).toHaveLength(1)
})

it('marks a grant VS Data makes conditional, as Lone Operative while near another unit', () => {
  const grant = { ability: 'Lone Operative', to: 'bearer', named: true, conditional: true }
  expect(textFactsOfVsData({ grants: { abilities: [grant] } }).abilityGrants!.grants).toEqual([
    { written: 'Lone Operative', recipient: 'bearer', explicit: true, conditional: true },
  ])
})

it('shows an ability an effect gives some models as theirs alone', () => {
  const stealth = { role: 'defender', attacks: ['ranged'], ability: 'Stealth', modelKeywords: ['INFANTRY'] }
  const facts = textFactsOfVsData(always(stealth))
  expect(facts.abilityGrants!.grants).toEqual([{ name: 'Stealth', recipient: 'models', models: 'INFANTRY' }])
})

it('keeps cover from Ignores Cover only where an effect takes it from Stealth, as Smoke Grenades will beside its plain cover', () => {
  const cover = { role: 'defender', attacks: ['ranged'], rolls: { cover: true } }
  const coverFrom = { kind: 'core-ability', id: 'stealth' }
  const needed = (...effects: object[]) => {
    const active = [
      { name: 'Smoke Grenades', effects: leafAt(textFactsOfVsData(always(...effects)), 'unit:0:1').compiled!.choices[0]!.effects },
    ]
    const options = { ...DEFAULT_COMBAT_OPTIONS, ...combatRuleOptions(active, 'defender', 'ranged') }
    return hitRollNeeded(weaponFixture({ skill: 3, ignoresCover: true }), options)
  }
  expect(needed(cover)).toBe(3)
  expect(needed(cover, { ...cover, coverFrom })).toBe(4)
})

it('refuses a cover source on an effect that gives no ranged cover', () => {
  const cover = { role: 'defender', attacks: ['ranged'], rolls: { cover: true }, coverFrom: { kind: 'core-ability', id: 'stealth' } }
  const accepts = (effect: object) => vsDataEffectBlocksSchema.safeParse(always(effect)).success
  expect(accepts(cover)).toBe(true)
  expect(
    [{ role: 'attacker' }, { attacks: ['ranged', 'melee'] }, { rolls: { cover: false } }].map((over) => accepts({ ...cover, ...over })),
  ).toEqual([false, false, false])
})

it('projects standing Stealth from the typed cover source even when the effect label changes', () => {
  const cover = { role: 'defender', attacks: ['ranged'], rolls: { cover: true } }
  const stealth = { ...cover, ability: 'Renamed defence', coverFrom: { kind: 'core-ability', id: 'stealth' } }
  expect(textFactsOfVsData(always(stealth, cover)).abilityGrants?.grants).toMatchObject([
    { written: 'Stealth' },
    { written: 'Benefit of Cover' },
  ])
})

it('keeps current ordinary cover ordinary under the name Stealth', () => {
  const record = 'ability:example.holy-cover'
  const cover = { role: 'defender', attacks: ['ranged'], rolls: { cover: true }, ability: 'Stealth' }
  const options = (release: string) => {
    const facts = textFactsOfVsData(always(cover), { release, record })
    const effects = leafAt(facts, 'unit:0:1').compiled!.choices[0]!.effects
    return combatRuleOptions([{ name: 'Stealth', effects }], 'defender', 'ranged')
  }
  expect(options('1.19.0')).toMatchObject({ cover: true, stealth: true })
  expect(options('1.20.0')).toMatchObject({ cover: true })
  expect(options('1.20.0').stealth).toBeUndefined()
})

it('answers a keyword question VS Data spells with a typographic apostrophe', () => {
  const facts = textFactsOfVsData({
    combat: {
      readings: [{ choices: [{ conditions: [], effects: [reroll] }], default: 1 }, {}],
      trees: [[{ ask: { unitHas: 'T’AU EMPIRE' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
      contexts: { 'own.many.known': 0 },
    },
  }).combat!
  expect(combatReadingFor(facts, ruleOn(["T'au Empire", 'Infantry']))!.compiled).not.toBeNull()
})

it('offers a choice for MOUNTED units only to a unit that is MOUNTED, as Spear Thrust and Sabre Swing gives both', () => {
  const lance = { role: 'attacker', attacks: ['melee'], weaponAbility: 'LANCE' }
  const lethal = { role: 'attacker', attacks: ['melee'], weaponAbility: 'LETHAL HITS' }
  const facts = textFactsOfVsData({
    combat: {
      readings: [
        {
          choices: [
            { conditions: [{ kind: 'option' }], option: 'LANCE', effects: [lance] },
            {
              conditions: [{ kind: 'option' }, { kind: 'for-units', keywords: ['MOUNTED'] }],
              option: 'LETHAL HITS and LANCE',
              effects: [lethal, lance],
            },
          ],
          default: 0,
        },
      ],
      trees: [[{ reading: 0 }]],
      contexts: { 'own.many.known': 0 },
    },
  }).combat!
  const options = (keywords: string[]) => combatReadingFor(facts, ruleOn(keywords))!.compiled!.choices.map((choice) => choice.option)
  expect([options(['Infantry']), options(['Mounted'])]).toEqual([['LANCE'], ['LANCE', 'LETHAL HITS and LANCE']])
})

it('offers a choice for a model carrying some wargear only where one model carries all of it, as Thundercharge needs both weapons', () => {
  const [chainsword, spear] = ['knights.destrier.chainsword', 'knights.destrier.spear']
  const carries = { kind: 'carries', wargear: [chainsword, spear], names: ['Bellatus reaper chainsword', 'Thundershock spear'] }
  const facts = textFactsOfVsData(combat({ choices: [{ conditions: [carries], effects: [reroll] }], default: 0 })).combat!
  const labels = (carried?: string[][]) =>
    combatReadingFor(facts, ruleOn(['Vehicle'], carried ? { carried } : {}))?.compiled?.choices.map((choice) => choice.label)
  const label = 'Carries Bellatus reaper chainsword and Thundershock spear'
  // Each model line's wargear where a VS pick fields it; none where Praetorium doesn't know the loadout.
  expect([labels([[chainsword]]), labels([[chainsword], [spear]]), labels([[spear, chainsword]]), labels()]).toEqual([
    [],
    [],
    [label],
    [label],
  ])
})

it('offers a choice that needs some copies of a piece only where one model carries that many, as Devoted to Pain two macro-scalpels', () => {
  const scalpel = 'drukhari.talos.macro-scalpel'
  const carries = { kind: 'carries', wargear: [scalpel], count: 2, names: ['Macro-scalpel'] }
  const facts = textFactsOfVsData(combat({ choices: [{ conditions: [carries], effects: [reroll] }], default: 0 })).combat!
  const labels = (carried: string[][]) =>
    combatReadingFor(facts, ruleOn(['Monster'], { carried }))?.compiled?.choices.map((choice) => choice.label)
  expect([labels([[scalpel]]), labels([[scalpel], [scalpel]]), labels([[scalpel, scalpel]])]).toEqual([
    [],
    [],
    ['Carries 2 × Macro-scalpel'],
  ])
})

it('reads a weapon ability the attacks lose', () => {
  const lost = { role: 'attacker', attacks: ['ranged'], lostWeaponAbility: 'LETHAL HITS' }
  const facts = textFactsOfVsData(combat({ choices: [{ conditions: [], effects: [lost] }], default: 1, roles: ['attacker'] })).combat!
  expect(facts.leaves[0]!.compiled!.choices[0]!.effects[0]!.lostKeyword).toBe('Lethal Hits')
})

it('keeps a save only units with some keywords have apart from one the whole unit has', () => {
  expect(textFactsOfVsData({ invulnerableSave: { roll: 5, keywords: ['INFANTRY'] } }).invulnerableSaveFor).toEqual({
    value: '5+',
    keywords: ['INFANTRY'],
  })
})

it('shows no invulnerable save on the datasheet when it holds against ranged attacks alone', () => {
  expect(textFactsOfVsData({ invulnerableSave: { roll: 4, against: 'ranged' } }).invulnerableSave).toBeUndefined()
})

const ignoresCover = { role: 'attacker', attacks: ['ranged'], weaponAbility: 'IGNORES COVER', excludedModelKeywords: ['CHARACTER'] }

it('keeps a weapon ability a rule always gives its own unit’s weapons, with the models it leaves out', () => {
  const facts = textFactsOfVsData(always(ignoresCover))
  expect(facts.weaponChanges).toEqual([
    { scope: 'own', excludedModelKeywords: ['CHARACTER'], profileTypes: ['Ranged Weapons'], keyword: 'Ignores Cover' },
  ])
})

it('keeps a named weapon’s characteristic a rule changes for its bearer under one of its options', () => {
  const stronger = {
    role: 'attacker',
    attacks: ['melee'],
    bearerOnly: true,
    characteristic: { name: 'strength', add: 2 },
    weapon: 'hellforged weapons',
  }
  const facts = textFactsOfVsData(
    combat({ choices: [{ option: 'KHORNE', conditions: [{ kind: 'option' }], effects: [stronger] }], default: 0 }),
  )
  expect(facts.weaponChanges).toEqual([
    {
      scope: 'own',
      option: 'KHORNE',
      bearerOnly: true,
      profileTypes: ['Melee Weapons'],
      characteristic: { kind: 'strength', add: 2 },
      weapon: 'hellforged weapons',
    },
  ])
})

it('keeps the characteristics a shown reading changes, under an option, and marks one the simulator makes itself', () => {
  const tougher = { role: 'defender', attacks: ['ranged', 'melee'], toughness: 1 }
  const faster = { role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'movement', add: 2 } }
  const facts = textFactsOfVsData(
    combat({
      choices: [option('NURGLE', tougher)],
      default: 0,
      shown: { choices: [option('NURGLE', tougher), option('SLAANESH', faster)], default: 0 },
    }),
  )
  expect(facts.statChanges).toEqual([
    { scope: 'own', option: 'NURGLE', kind: 'toughness', add: 1, inCombat: true },
    { scope: 'own', option: 'SLAANESH', kind: 'movement', add: 2 },
  ])
})

it('keeps the units a Detachment rule’s weapon change reaches, by the keywords its tree asks', () => {
  const longer = { role: 'attacker', attacks: ['ranged'], characteristic: { name: 'range', add: 6 } }
  const facts = textFactsOfVsData({
    combat: {
      readings: [
        { choices: [{ conditions: [], effects: [longer] }], default: 1 },
        { choices: [], default: 0 },
      ],
      trees: [[{ ask: { unitHas: 'BATTLESUIT CHARACTER' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
      contexts: { 'army.many.known': 0 },
    },
  })
  expect(facts.weaponChanges).toEqual([
    {
      scope: 'army',
      profileTypes: ['Ranged Weapons'],
      characteristic: { kind: 'range', add: 6 },
      units: [{ has: ['BATTLESUIT CHARACTER'], lacks: [] }],
    },
  ])
})

it('keeps a weapon ability against some targets as one naming them, but no characteristic changed against them alone', () => {
  const excluded = { role: 'attacker', attacks: ['ranged'], weaponAbility: 'LETHAL HITS', excludedTargetKeywords: ['MONSTER', 'VEHICLE'] }
  const stronger = { role: 'attacker', attacks: ['ranged'], characteristic: { name: 'strength', add: 1 }, targetKeywords: ['VEHICLE'] }
  expect(textFactsOfVsData(always(excluded, stronger)).weaponChanges).toEqual([
    { scope: 'own', profileTypes: ['Ranged Weapons'], keyword: 'Lethal Hits: Non-Monster/Vehicle' },
  ])
})

it('keeps the Save a rule always sets on its own unit, which the simulator makes itself', () => {
  const armoured = { role: 'defender', attacks: ['ranged', 'melee'], save: 3 }
  expect(textFactsOfVsData(always(armoured)).statChanges).toEqual([{ scope: 'own', kind: 'save', set: 3, inCombat: true }])
})

it('keeps an invulnerable save a reading shows against every attack, and a change held only while leading', () => {
  const blessed = { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }
  const vector = { role: 'attacker', attacks: ['melee'], weaponAbility: 'LANCE' }
  const facts = textFactsOfVsData(combat({ choices: [{ conditions: [{ kind: 'leading' }], effects: [blessed, vector] }], default: 0 }))
  expect({ weapons: facts.weaponChanges, stats: facts.statChanges }).toEqual({
    weapons: [{ scope: 'own', whileLeading: true, profileTypes: ['Melee Weapons'], keyword: 'Lance' }],
    stats: [{ scope: 'own', whileLeading: true, kind: 'invulnerable-save', set: 4, inCombat: true }],
  })
})

it('reminds a player of the Battle-shock tests and moves a rule gives, where it names no moment of its own', () => {
  expect(
    textFactsOfVsData({
      battleShock: { tests: [{ battleShockStep: 'opponent', to: 'within', withinInches: 6 }] },
      movement: [
        { kind: 'extra-move', to: 'unit', move: 'normal', distance: 6, when: 'after-shooting' },
        { kind: 'extra-move', to: 'unit', move: 'normal', when: 'enemy-ended-move-within', enemyWithinInches: 9 },
      ],
    }).reminder,
  ).toEqual({
    timings: [
      { moment: 'phase-start', phase: 'command', turn: 'opponent-turn' },
      { moment: 'phase-end', phase: 'shooting', turn: 'your-turn' },
    ],
  })
})

it('keeps the moment a rule names over those its moves imply', () => {
  expect(
    textFactsOfVsData({
      reminder: { timings: [{ at: 'turn-start', turn: 'own' }] },
      movement: [{ kind: 'extra-move', to: 'unit', move: 'normal', when: 'after-shooting' }],
    }).reminder,
  ).toEqual({ timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }] })
})

it('holds back a Battle-shock test that names more than one trigger', () => {
  const battleShock = { tests: [{ to: 'within', withinInches: 6, battleShockStep: 'own', after: 'shooting' }] }
  expect(textFactsOfVsData({ battleShock }).reminder).toBeUndefined()
})

// An entry with no trigger takes its Stratagem's When (vs-data#337), where the battle already offers the Stratagem.
it('suggests no moment for a Battle-shock entry with no trigger, while reading the rest of its block', () => {
  const battleShock = { tests: [{ to: 'hit' }], clears: [{ to: 'unit', after: 'shooting' }] }
  expect(textFactsOfVsData({ battleShock }).reminder).toEqual({ timings: [{ moment: 'phase-end', phase: 'shooting', turn: 'your-turn' }] })
})

it('keeps a save limited to some targets, models or weapons as a rule, not as every model’s save', () => {
  const limited = [
    { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4, targetKeywords: ['MONSTER'] },
    { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4, modelKeywords: ['CHARACTER'] },
    { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4, weapon: 'lance' },
    { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4, weaponHas: 'PSYCHIC' },
    { role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4, weaponLacks: 'PSYCHIC' },
  ]
  expect(limited.map((effect) => textFactsOfVsData(always(effect)).statChanges)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ])
})

it('keeps a question about every model apart from one about any model', () => {
  const faster = { role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'movement', add: 1 } }
  const facts = textFactsOfVsData({
    combat: {
      readings: [
        { choices: [{ conditions: [], effects: [faster] }], default: 1 },
        { choices: [], default: 0 },
      ],
      trees: [[{ ask: { everyModelHas: 'CHARACTER' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
      contexts: { 'own.many.known': 0 },
    },
  })
  expect(facts.statChanges).toEqual([{ scope: 'own', kind: 'movement', add: 1, units: [{ has: [], lacks: [], every: ['CHARACTER'] }] }])
})

// VS Data states a rule it has read takes no part in combat by a null combat block; one with no block states nothing.
it('reads a null combat block as taking no part in combat, and a missing one as unstated', () => {
  const stated = textFactsOfVsData({ references: ['tau-empire.auxiliary-cadre'], combat: null })
  const unstated = textFactsOfVsData({ references: ['tau-empire.auxiliary-cadre'] })
  // VS Data's word that a rule takes no part stands over a field Praetorium cannot read.
  const statedBeside = textFactsOfVsData({ combat: null, unread: ['teleports'] })
  expect([
    vsDataEffectBlocksSchema.safeParse({ combat: null }).success,
    [stated.combat, stated.noCombat, actsOutsideCombat(stated)],
    [unstated.combat, unstated.noCombat, actsOutsideCombat(unstated)],
    actsOutsideCombat(statedBeside),
  ]).toEqual([true, [null, true, true], [null, undefined, false], true])
})

// What a rule grants, or an invulnerable save of any shape, can still act in a fight beside VS Data's null combat block.
it('keeps a rule that takes no part in combat listed for its grants and its invulnerable save', () => {
  const grant = (ability: string, recipient: string) => ({ ability, named: true, recipientKeywords: [recipient], to: 'unit' })
  // Infernal Pacts' shape: grants and a save only some models have against some attacks.
  const pacts = textFactsOfVsData({
    combat: null,
    grants: { abilities: [grant('Daemonic Illusions', 'SCINTILLATING LEGIONS'), grant('Mortal Sorcery', 'THOUSAND SONS')] },
    invulnerableSave: { against: 'ranged', conditional: true, keywords: ['THOUSAND SONS PSYKER'], roll: 4 },
  })
  const grantsOnly = textFactsOfVsData({ combat: null, grants: { abilities: [grant('Fights First', 'ADEPTUS CUSTODES')] } })
  expect([pacts.fightBlocks, actsOutsideCombat(pacts), grantsOnly.fightBlocks, actsOutsideCombat(grantsOnly)]).toEqual([
    ['grants', 'invulnerableSave'],
    false,
    ['grants'],
    false,
  ])
})

// A Detachment's rule letting only some units Advance and charge, as Murderer's Cowl's shape once VS Data scopes it.
it('reads Advance and charge from a movement entry only with the keywords it is scoped to', () => {
  // oxlint-disable-next-line unicorn/no-thenable -- VS Data names the field; the entry is never awaited.
  const allows = { kind: 'allows', to: 'friendly', move: 'advance', then: ['charge'] }
  const recipientKeywords = ['SHADOW LEGION KHORNE']
  // No `combat` block, so only the scoped movement it reads places the rule outside a fight.
  const scoped = textFactsOfVsData({ movement: [{ ...allows, recipientKeywords }] })
  expect([scoped.scopedMovementTools, actsOutsideCombat(scoped)]).toEqual([
    [{ tool: 'Advance and charge', recipients: recipientKeywords }],
    true,
  ])
  // Unscoped, only under a condition, only within range of another unit, or only for a Leader, it is no movement the
  // friendly units its keywords name always have.
  expect(
    [
      allows,
      { ...allows, recipientKeywords, conditional: true },
      { ...allows, recipientKeywords, withinInches: 6 },
      { ...allows, recipientKeywords, to: 'leader' },
    ].map((entry) => textFactsOfVsData({ movement: [entry] }).scopedMovementTools),
  ).toEqual([undefined, undefined, undefined, undefined])
})

// Sigismund's Heir's shape: +1 to its own unit's charge rolls.
it('reads a charge bonus only from what a movement entry always adds to its own unit, leaving fights unchanged', () => {
  const roll = { kind: 'roll', to: 'unit', roll: 'charge', modifier: 1 }
  const own = textFactsOfVsData({ movement: [roll, { ...roll, modifier: 2, conditional: true }] })
  // A rule whose one effect is a charge bonus stays listed as not calculated.
  expect([own.chargeBonus, actsOutsideCombat(own)]).toEqual([1, false])
  // Only under a condition, only within range of another unit, for other units, or a re-roll, it is no bonus the unit
  // always has.
  expect(
    [
      { ...roll, conditional: true },
      { ...roll, withinInches: 6 },
      { ...roll, to: 'friendly', recipientKeywords: ['AELDARI'] },
      { kind: 'roll', to: 'unit', roll: 'charge', reroll: true },
      { ...roll, roll: 'advance' },
    ].map((entry) => textFactsOfVsData({ movement: [entry] }).chargeBonus),
  ).toEqual([undefined, undefined, undefined, undefined, undefined])
})

// A record Praetorium cannot read all of may act in a fight, however much of it it can read.
it('leaves no rule out with an effect it cannot read, nor one that only removes a keyword', () => {
  // A rule whose one effect it reads is movement outside a fight, which alone it would leave out.
  const movement = { roster: { movement: ['advance-and-charge'] } }
  expect(actsOutsideCombat(textFactsOfVsData(movement))).toBe(true)
  expect([
    actsOutsideCombat(textFactsOfVsData({ ...movement, unread: ['teleports'] })),
    actsOutsideCombat(textFactsOfVsData({ ...movement, grants: { unresolved: 'Praetorium cannot read this grants block' } })),
    actsOutsideCombat({ keywordRemovals: [{ keyword: 'Infantry', recipient: 'unit' }] }),
  ]).toEqual([false, false, false])
})

// VS Data's Orders, army resources and statuses (vs-data#533) act through the rules that name them, so the simulator leaves
// a rule that states only these out, and lists it again where a block holds something Praetorium does not know.
it('leaves out a rule that only issues Orders, gains or spends a resource, or gives a status', () => {
  const when = { phase: 'movement', turn: 'own' }
  const orders = { issues: { count: 2, recipientKeywords: ['REGIMENT'], only: ['Take Aim!'] }, withinInches: 24, embarked: true }
  const uses = { count: 2, per: 'battle' }
  const gain = {
    resource: 'Miracle dice',
    count: 1,
    after: 'rule-used',
    rule: { kind: 'ability', id: 'adepta-sororitas.acts-of-faith' },
    uses,
  }
  const resources = {
    gains: [gain, { resource: 'Pain token', count: { dice: 1, sides: 3, bonus: 0 }, when, roll: { min: 4 } }],
    spends: [{ resource: 'Pain token', count: 1, when, conditional: true }],
  }
  const given = { status: 'RILED UP', to: 'friendly', count: 1, withinInches: 6, recipientKeywords: ['ORKS'], when, lasts: 'next-own-turn' }
  const statuses = {
    gives: [{ ...given, ends: ['BATTLE-SHOCKED'], conditional: true }],
    areas: [{ area: 'SHADOW OF CHAOS', withinInches: 6 }],
  }
  const outside = (blocks: object) => actsOutsideCombat(textFactsOfVsData(blocks as Record<string, unknown>))
  expect(
    [
      { orders },
      { resources },
      { statuses },
      { resources, statuses, movement: [{ kind: 'roll', to: 'unit', roll: 'advance', fixed: 8 }] },
    ].map(outside),
  ).toEqual([true, true, true, true])
  expect([{ orders: { ...orders, echoes: true } }, { statuses: { gives: [{ ...given, to: 'attacker' }] } }].map(outside)).toEqual([
    false,
    false,
  ])
})

// What a rule does to enemy units outside attacks (vs-data#540) is no part of a fight. Attacks out of turn and limits on who
// can target a unit by its detection range are (vs-data#534), and the simulator calculates neither, so a rule with either
// stays listed.
it('leaves out a rule that only changes enemy units outside attacks, and lists one with extra attacks or a detection range', () => {
  const pinned = {
    units: 'hit',
    after: 'shooting',
    weapon: 'doomweaver',
    select: 'one',
    excludedKeywords: ['MONSTER'],
    roll: { min: 4 },
    changes: { move: -2, charge: -2 },
    lasts: 'next-own-turn',
    state: 'PINNED',
  }
  const picked = { units: 'selected', withinInches: 12, visible: true, when: { phase: 'movement', turn: 'own' }, lasts: 'turn' }
  const changes = [
    pinned,
    { ...picked, lasts: 'phase', changes: { move: -2 } },
    { units: 'engaged', changes: { objectiveControlDivisor: 2 } },
  ]
  const revealed = [{ ...picked, changes: { detectionRange: 3 } }]
  const fallBack = {
    kind: 'fall-back',
    to: 'enemy',
    must: 'desperate-escape',
    engaged: true,
    asBattleShocked: true,
    battleShockedModifier: -1,
  }
  const held = { kind: 'fall-back', to: 'enemy', must: 'remain-stationary', withinInches: 6, unlessTest: 'leadership', conditional: true }
  const stays = { kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', destroyedBy: 'melee', roll: { min: 3 } }
  const attacked = { to: 'friendly', withinInches: 6, recipientKeywords: ['KROOT INFANTRY'], destroyed: true }
  const answers = {
    kind: 'reaction',
    attack: 'shoot',
    to: 'bearer',
    after: 'enemy-attacked',
    attacked,
    onlyTriggering: true,
    limit: 'turn',
  }
  const hidden = [{ to: 'unit', attacks: ['ranged'], onlyWithinInches: 18, detectionRange: -3 }]
  const read = (blocks: object) => {
    const facts = textFactsOfVsData(blocks as Record<string, unknown>)
    return [actsOutsideCombat(facts), facts.uncalculated ?? false]
  }
  expect([{ enemyChanges: changes }, { movement: [fallBack, held] }].map(read)).toEqual([
    [true, false],
    [true, false],
  ])
  expect(
    [
      { extraAttacks: [stays, answers] },
      { targeting: hidden },
      { enemyChanges: changes, targeting: hidden },
      { enemyChanges: revealed },
    ].map(read),
  ).toEqual([
    [false, true],
    [false, true],
    [false, true],
    [false, true],
  ])
  // A value Praetorium does not know holds the block back, so the rule is listed.
  expect(
    [
      { enemyChanges: [{ ...pinned, changes: { attacks: -1 } }] },
      { movement: [{ ...fallBack, must: 'surrender' }] },
      { extraAttacks: [{ ...stays, when: 'at-once' }] },
    ].map(read),
  ).toEqual([
    [false, false],
    [false, false],
    [false, false],
  ])
})

// Mortal wounds outside the attacks and a changed Deadly Demise roll are typed but not calculated.
it('reads mortal wounds to other units and a changed Deadly Demise roll without calculating them', () => {
  const outcomes = [{ min: 5, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }]
  const mortals = (wounds: object) => ({ mortalWounds: { timing: 'outside-attacks', rolls: 1, outcomes, ...wounds } })
  const reading = (role: 'attacker' | 'defender', effect: object) => {
    const effects = [{ role, attacks: ['ranged'], ...effect }]
    const read = textFactsOfVsData({
      combat: {
        contexts: { 'own.one.known': 0 },
        readings: [{ choices: [{ conditions: [], effects }], default: 1, roles: [role] }],
        trees: [[{ reading: 0 }]],
      },
    })
    return read.combat?.leaves.map(({ compiled, roles }) => [compiled, roles])
  }
  expect([
    reading('attacker', mortals({ to: 'each-enemy-within', withinInches: 6 })),
    reading('defender', { deadlyDemise: { min: 4 } }),
  ]).toEqual([[[null, ['attacker']]], [[null, ['defender']]]])
  // A recipient Praetorium does not know holds the block back, as does one VS Data measures a distance for that gives none.
  expect([reading('attacker', mortals({ to: 'bystanders' })), reading('attacker', mortals({ to: 'each-enemy-within' }))]).toEqual([
    [[null, ['attacker', 'defender']]],
    [[null, ['attacker', 'defender']]],
  ])
})

// Rolled for the target and each unit near it on its own (vs-data#540), so the target suffers its own roll alone: once for
// the attacking unit, however many of its members attack, and only where an attack reaches it.
describe('mortal wounds rolled for each unit around the target', () => {
  const outcomes = [{ min: 5, max: 6, damage: { dice: 1, sides: 3, bonus: 0 } }]
  const mortalWounds = { timing: 'after', to: 'around-target', withinInches: 3, enemyOnly: true, rolls: 1, outcomes }
  const facts = textFactsOfVsData({
    combat: {
      contexts: { 'own.many.known': 0 },
      readings: [
        {
          choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged'], mortalWounds }] }],
          default: 1,
          roles: ['attacker'],
        },
      ],
      trees: [[{ reading: 0 }]],
    },
  })
  const { label, effects } = facts.combat!.leaves[0]!.compiled!.choices[0]!
  const member = (name: string, range: string): CombatantSnapshot => ({
    sheet: datasheetFixture({
      id: name,
      name,
      profiles: [
        { id: `${name}:model`, name, type: 'Unit', values: values({ T: '4', Sv: '7+', W: '9' }) },
        {
          id: `${name}:gun`,
          name: `${name} gun`,
          type: 'Ranged Weapons',
          count: 1,
          values: values({ Range: range, A: '1', BS: '3+', S: '4', AP: '0', D: '1' }),
        },
      ],
    }),
    models: 1,
    carriers: [{ name, models: 1, weapons: [{ name: `${name} gun`, count: 1, profileIds: [`${name}:gun`] }] }],
    rules: [{ name: 'Harvester of Souls', source: 'Leader', effects }],
  })
  const attacker = { ...member('Unit', '12"'), companions: [member('Leader', '36"')] }
  const mortals = (distance?: number) =>
    resolveCombatRequest({
      ...combatMatchup(attacker, member('Target', '12"'), { preferences: {}, excluded: noExclusions(), allocation: [] }).request(
        distance ? { ranged: { distance } } : {},
      ),
      breakdown: true,
    }).ranged?.result?.breakdown?.mortalWounds

  it('says it is the target’s roll alone', () => expect(label).toBe('Target’s roll only'))
  // A 5+ for D3 is two thirds of a wound.
  it('rolls once for the attached unit', () => expect(mortals()).toBeCloseTo(2 / 3, 9))
  it('rolls while the farthest weapon reaches, and not past it', () => {
    expect(mortals(36)).toBeCloseTo(2 / 3, 9)
    expect(mortals(37)).toBe(0)
  })
})

// What destroyed models do to their attackers (vs-data#534, vs-data#540), which `combatRetaliations` works out: read whole or
// not at all, for the unit the rule is on, and on where nothing leaves it to the player.
it('reads a rule that lets destroyed models attack, and leaves one it can’t work out listed', () => {
  const entry = { kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', destroyedBy: 'melee', roll: { min: 3 } }
  const read = (...entries: object[]) => {
    const facts = textFactsOfVsData({ extraAttacks: entries })
    const scopes = [...new Set(Object.keys(facts.combat?.readings ?? {}).map((placement) => placement.split(':')[0]))]
    const compiled = facts.combat?.leaves[0]!.compiled
    return facts.uncalculated ? 'listed' : [scopes, compiled!.defaultChoice, compiled!.choices[0]!.effects]
  }
  const effect = { role: 'defender', phases: ['melee'], afterDestroyed: { when: 'after-attacker', min: 3 } }
  expect(read(entry)).toEqual([['unit', 'attached'], 1, [effect]])
  expect(read({ ...entry, to: 'led-unit', optional: true })).toEqual([['attached'], 0, [effect]])
  expect(read({ ...entry, to: 'bearer', roll: undefined, when: 'with-unit' })).toEqual([
    ['unit', 'attached'],
    1,
    [{ role: 'defender', phases: ['melee'], afterDestroyed: { when: 'with-unit' }, bearerOnly: true }],
  ])
  const reaction = { kind: 'reaction', attack: 'fight', to: 'bearer', after: 'enemy-attacked', attacked: { to: 'unit' } }
  expect([
    read(entry, entry),
    read(reaction),
    read({ ...entry, attack: 'shoot', destroyedBy: 'ranged' }),
    read({ ...entry, conditional: true }),
    read({ ...entry, to: 'friendly', withinInches: 6 }),
  ]).toEqual(['listed', 'listed', 'listed', 'listed', 'listed'])
})

// A unit only models close by can target (vs-data#534): the reading holds for the unit the rule says, on where nothing else
// decides it.
it('reads a limit on how far away a unit can be targeted from for the units it protects', () => {
  const read = (entry: object) => {
    const facts = textFactsOfVsData({ targeting: [{ attacks: ['ranged'], onlyWithinInches: 18, ...entry }] })
    const scopes = new Set(Object.keys(facts.combat?.readings ?? {}).map((placement) => placement.split(':')[0]))
    const compiled = facts.combat?.leaves[0]!.compiled
    return [[...scopes], compiled?.defaultChoice, compiled?.choices[0]!.label, compiled?.choices[0]!.effects]
  }
  const label = 'Targetable only within 18"'
  const effects = [{ role: 'defender', phases: ['ranged'], options: { targetableWithin: 18 } }]
  expect([
    read({ to: 'unit' }),
    read({ to: 'led-unit', attacks: ['ranged', 'melee'] }),
    read({ to: 'friendly', withinInches: 6, recipientKeywords: ['SHADOW LEGION'], conditional: true }),
    read({ to: 'unit', attacks: ['melee'] }),
  ]).toEqual([
    [['unit', 'attached'], 1, label, effects],
    [['attached'], 1, label, effects],
    [['unit', 'nearby'], 0, label, effects],
    [[], undefined, undefined, undefined],
  ])
})

it('reads the weapon a rule gives of one mode, and none it has in place of its own or with several modes', () => {
  const blade = { range: 'melee', attacks: 4, skill: 2, strength: 5, armourPenetration: -2, damage: 2, keywords: ['lance'] }
  const given = (block: object) => textFactsOfVsData({ givenWeapon: { weapon: 'Blade', ...block } }).givenWeapon
  expect(given({ profiles: [blade] })).toEqual({ weapon: 'Blade', profile: blade })
  expect(given({ profiles: [blade, { ...blade, attacks: 2 }] })).toBeUndefined()
  expect(given({ profiles: [blade], replaces: 'Sword' })).toBeUndefined()
})

it('leaves no uncalculated reading beside a weapon upgrade, whose own line holds the gain', () => {
  const weaponUpgrade = { weapon: 'Plasma Rifle', add: { strength: 2 } }
  const unread = { readings: [{ roles: ['attacker'] }], trees: [[{ reading: 0 }]], contexts: { 'own.many.known': 0 } }
  expect(textFactsOfVsData({ weaponUpgrade, combat: unread })).toMatchObject({ weaponUpgrade, combat: null })
  expect(textFactsOfVsData({ combat: unread }).combat).not.toBeNull()
  // One VS Data holds back may do more than the gain, so it stays uncalculated.
  expect(textFactsOfVsData({ weaponUpgrade, combat: { unresolved: 'Not read' } }).combat).not.toBeNull()
})

// What VS Data types of a CP gain since vs-data#551. One the battle can't tell stays a claim, so a rule VS Data left
// unresolved before keeps the claim it had; only one that comes by itself at a fixed moment is asked about alone.
it('keeps a CP gain a roll, an event or a condition decides for its side to claim, with what decides it', () => {
  const read = (cpGain: object) => {
    const { cpGain: asked, cpGainEvent, cpGainClaim, cpGainTerms, reminder } = textFactsOfVsData({ cpGain })
    return { asked, event: cpGainEvent?.event, claim: cpGainClaim, terms: cpGainTerms, reminder: reminder?.timings }
  }
  const ends = { moment: 'phase-end', phase: 'command', turn: 'your-turn' }
  const timing = { at: 'phase-end', phase: 'command', turn: 'own' }
  const needs = { roll: { min: 4, bonus: 1 }, conditional: true }
  expect([
    read({ timing, condition: 'on-battlefield' }),
    read({ timing, ...needs }),
    read({ when: { phase: 'command', turn: 'own' }, roll: { min: 7, dice: 2 } }),
    read({ event: 'stratagem-target', subject: 'friendly', withinInches: 6, recipientKeywords: ['GROT'], roll: { min: 5 } }),
    read({ event: 'enemy-model-destroyed', subject: 'bearer', targetKeywords: ['CHARACTER'] }),
    read({ event: 'oath-deed-completed' }),
  ]).toEqual([
    { asked: { timing: ends, condition: 'on-battlefield' } },
    { asked: { timing: ends, ...needs }, claim: true, terms: { timing: ends, ...needs } },
    {
      claim: true,
      terms: { during: { phase: 'command', turn: 'your-turn' }, roll: { min: 7, dice: 2 } },
      reminder: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
    },
    { claim: true, terms: { event: 'stratagem-target', subject: 'friendly', withinInches: 6, recipients: ['GROT'], roll: { min: 5 } } },
    { claim: true, terms: { event: 'enemy-model-destroyed', subject: 'bearer', targets: ['CHARACTER'] } },
    { event: 'oath-deed-completed' },
  ])
})

// Fields of vs-data#566 and #567, which a strict reader would refuse the whole block for. A gain outside the 1 CP a battle
// round is its side's to record as exempt, so it is neither asked about nor claimed.
it('reads who embarks with whom, and a CP gain outside the round’s limit, from their typed fields', () => {
  const read = (block: Record<string, unknown>) => {
    const { unreadEffects, embarking, cpGain, cpGainEvent, cpGainClaim, cpGainTerms } = textFactsOfVsData(block)
    return { unreadEffects, embarking, cpGain, cpGainEvent, cpGainClaim, cpGainTerms }
  }
  const none = { unreadEffects: undefined, embarking: undefined, cpGain: undefined, cpGainEvent: undefined }
  const deed = { event: 'oath-deed-completed', conditional: true, outsideLimit: true, cpInstead: 2 }
  const timing = { at: 'phase-end', phase: 'command', turn: 'own' }
  expect([
    read({ embarking: { with: 'own-unit', models: ['GRAVIS VETERAN'], space: 2 } }),
    read({ embarking: { with: 'attached-unit', space: 3 } }),
    read({ cpGain: deed }),
    read({ cpGain: { timing, roll: { min: 4 }, outsideLimit: true } }),
  ]).toEqual([
    { ...none, embarking: { with: 'own-unit', models: ['GRAVIS VETERAN'], space: 2 } },
    { ...none, embarking: { with: 'attached-unit', space: 3 } },
    none,
    none,
  ])
  // The release is compacted through the same schema, which would otherwise hold the whole block back.
  expect(vsDataEffectBlocksSchema.shape.cpGain.safeParse(deed).data).toEqual(deed)
  expect(actsOutsideCombat(textFactsOfVsData({ embarking: { with: 'attached-unit' } }))).toBe(true)
  // A rule with models that embark with the rest of their unit names them.
  expect(read({ embarking: { with: 'own-unit' } }).embarking).toBeUndefined()
})

// Forms of vs-data#550 and #551 no screen shows yet: each is read whole, and reminds of the phase it names.
it('reads the newer heals, Battle-shock tests and moves, with the phase each names', () => {
  const heal = { kind: 'model', wounds: 'all', to: 'bearer', conditional: true }
  const read = (block: Record<string, unknown>) => {
    const { unreadEffects, statesElsewhere, reminder } = textFactsOfVsData(block)
    return [unreadEffects, statesElsewhere, reminder?.timings.map(({ moment, phase, turn }) => [moment, phase, turn].join(' '))]
  }
  expect([
    read({ heals: { entries: [{ ...heal, when: { phase: 'fight', turn: 'any', end: true } }] } }),
    read({ heals: { entries: [{ ...heal, after: 'enemy-model-destroyed', excludedTargetKeywords: ['PSYKER'] }] } }),
    read({ battleShock: { tests: [{ to: 'within', withinInches: 12, visible: true, when: { phase: 'shooting', turn: 'own' } }] } }),
    read({ battleShock: { tests: [{ to: 'hit', weapon: 'Tremor Shells', after: 'shooting', conditional: true }] } }),
    read({ movement: [{ kind: 'fight-move', to: 'unit', moves: ['pile-in'], distance: 6 }] }),
    read({
      movement: [
        {
          kind: 'extra-move',
          to: 'unit',
          move: 'normal',
          distance: { dice: 1, sides: 6, bonus: 0 },
          distanceInstead: { distance: 6, conditions: [{ kind: 'stated' }] },
          when: 'stratagem-used',
        },
      ],
    }),
    read({ enemyChanges: [{ units: 'selected', withinInches: 12, after: 'stratagem-used', lasts: 'phase', changes: { charge: -1 } }] }),
    read({ coreStratagems: [{ stratagem: 'fire-overwatch', target: 'enemy', denied: true, lasts: 'turn' }] }),
  ]).toEqual([
    [undefined, true, ['phase-end fight either']],
    [undefined, true, undefined],
    [undefined, true, ['phase-start shooting your-turn']],
    [undefined, true, ['phase-end shooting your-turn']],
    [undefined, true, ['phase-start fight either']],
    [undefined, true, undefined],
    [undefined, true, undefined],
    [undefined, true, undefined],
  ])
  // Two moments can't both be when a test is taken, nor two distances how far a unit piles in.
  const both = { to: 'engaged', after: 'fighting', when: { phase: 'fight', turn: 'any' } }
  expect(vsDataEffectBlocksSchema.shape.battleShock.safeParse({ tests: [both] }).success).toBe(false)
  const move = { kind: 'fight-move', to: 'unit', moves: ['pile-in'], distance: 6, add: 3 }
  expect(vsDataEffectBlocksSchema.shape.movement.safeParse([move]).success).toBe(false)
})

// A Stratagem's destroyed models that fight (vs-data#550), even where its record says no attack changes: off until the
// player uses it, for the units it can target, on the roll the unit's keywords or the player's pick give.
it('works out what a Stratagem lets destroyed models do, for the units it can be used on', () => {
  const entry = { kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', lasts: 'phase', roll: { min: 4 } }
  const target = { keywords: ['HERETIC ASTARTES'], anyOf: [{ keywords: ['INFANTRY'] }, { keywords: ['MOUNTED'] }] }
  const read = (extra: object, stratagemTarget: object | undefined = target) =>
    textFactsOfVsData({ extraAttacks: [{ ...entry, ...extra }], combat: null, ...(stratagemTarget ? { stratagemTarget } : {}) })
  const choices = (facts: ReturnType<typeof read>, keywords: string[]) => {
    const { compiled } = combatReadingFor(facts.combat!, ruleOn(keywords, { scope: 'stratagem', phases: ['melee'] }))!
    return [compiled!.defaultChoice, ...compiled!.choices.map(({ label }) => label)]
  }
  const instead = (condition: object) => ({ rollInstead: { min: 3, conditions: [condition] } })
  const khorne = read(instead({ kind: 'for-units', keywords: ['KHORNE'] }))
  const usual = 'Destroyed models fight on 4+, once the attackers finish'
  const better = 'Destroyed models fight on 3+, once the attackers finish'

  expect(khorne.combat!.judging.target).toEqual({
    allowed: [
      ['heretic astartes', 'infantry'],
      ['heretic astartes', 'mounted'],
    ],
    excluded: [],
  })
  expect([choices(khorne, ['INFANTRY']), choices(khorne, ['INFANTRY', 'KHORNE'])]).toEqual([
    [0, usual],
    [0, better],
  ])
  expect(choices(read(instead({ kind: 'own-status', status: 'RILED UP' })), [])).toEqual([0, usual, `This unit is riled up · ${better}`])
  // Some models' own roll, a target VS Data doesn't type and an answer to an enemy's shooting stay listed.
  const shot = textFactsOfVsData({
    extraAttacks: [{ kind: 'reaction', attack: 'shoot', to: 'unit', after: 'stratagem-used', onlyTriggering: true }],
    combat: null,
  })
  const listed = [read(instead({ kind: 'for-models', keywords: ['CHARACTER'] })), read({}, { unresolved: 'Not typed.' }), shot]
  expect(listed.map((facts) => [facts.uncalculated, facts.combat, actsOutsideCombat(facts)])).toEqual(listed.map(() => [true, null, false]))
})

// A Stratagem without a combat block has only its record's target to say which units it is for (vs-data#550).
it('gives a Stratagem its target’s units where all it does is done by or to that unit', () => {
  const scouts = { keywords: ['PHOBOS'], excludedKeywords: ['MONSTER'] }
  const move = { kind: 'extra-move', to: 'unit', move: 'normal', distance: 6, when: 'stratagem-used' }
  const units = (movement: object[], stratagemTarget: object = scouts, beside: object = {}) =>
    textFactsOfVsData({ movement, stratagemTarget, ...beside }).stratagemTarget
  expect([
    units([move]),
    units([move], { oneOf: [scouts, { keywords: ['WYCHES'] }] }),
    units([move], { count: 1, entity: 'unit', side: 'friendly', upTo: true, conditions: ['unengaged'], more: true }),
    units([{ ...move, move: 'embark' }]),
    units([{ ...move, to: 'friendly', withinInches: 6 }]),
    units([move], scouts, { combat: { unresolved: 'Not read.' } }),
    units([move], scouts, { targeting: { unresolved: 'Not read.' } }),
    units([move], { unresolved: 'Not typed.' }),
  ]).toEqual([
    { allowed: [['phobos']], excluded: ['monster'] },
    { allowed: [['phobos'], ['wyches']], excluded: [] },
    { allowed: [], excluded: [] },
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ])
  const heals = { entries: [{ kind: 'model', wounds: 1, to: 'friendly', when: { phase: 'command', turn: 'own' } }] }
  expect(units([move], scouts, { heals })).toBeUndefined()
  // A target the reader can't read is never one that names no keyword, which any unit answers.
  const unread = [
    { oneOf: [{ unresolved: 'Not typed.' }, scouts] },
    { oneOf: [{ oneOf: [scouts] }, scouts] },
    { anyOf: [] },
    { ...scouts, orKeywords: ['WYCHES'] },
  ]
  const enemies = [{ side: 'enemy', ...scouts }, { oneOf: [scouts, { side: 'enemy', keywords: ['WYCHES'] }] }]
  const read = [...unread, ...enemies].filter((target) => units([move], target))
  expect(read).toEqual([])
})

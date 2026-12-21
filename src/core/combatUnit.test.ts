import { describe, expect, it } from 'vitest'
import { DEFAULT_COMBAT_OPTIONS, calculateCombat, calculateCombatSequence, type CombatInput } from './combat'
import type { CombatAdjustments } from './combatAdjustments'
import { attackSequence, sampleCombat } from './combatReference.fixtures'
import { combatUnitTarget, combatUnitSequenceError, type CombatMember } from './combatUnit'
import { attachedProfilePrefix, combatAttacks } from './combatScenario'
import { namespaceCarriers, namespaceSheet } from './combatLoadouts'
import { combatMatchup, noExclusions, resolveCombatRequest } from './combatMatchup'
import { activeCombatRules, combatRuleChoices, combatRuleHasAppliedSharedDefence, withModelAttacks, type CombatRule } from './combatRules'
import { carriedWargear, type CombatCarrier } from './combatLoadout'
import type { Datasheet } from './datasheet'
import { normalizeCombatKeyword } from './combatKeywords'
import { datasheetFixture } from './datasheet.fixtures'

/**
 * Each weapon an attack fires as `[count, value]`, by count then value: weapons attack in the order of their
 * characteristics, which no test here is about.
 */
const byCount = (
  weapons: readonly CombatInput['weapons'][number][] | undefined,
  value: (weapon: CombatInput['weapons'][number]) => number,
) => weapons?.map((weapon) => [weapon.count, value(weapon)]).toSorted(([a, b], [c, d]) => a! - c! || b! - d!)

function member(name: string, models = 1, save = '7+'): CombatMember {
  const sheet: Datasheet = datasheetFixture({
    id: name,
    name,
    slug: name,
    keywords: ['Infantry'],
    profiles: [
      {
        id: `${name}:model`,
        name,
        type: 'Unit',
        values: Object.entries({ T: '4', Sv: save, W: '2' }).map(([characteristic, value]) => ({ name: characteristic, value })),
      },
      {
        id: `${name}:weapon`,
        name: 'Rifle',
        type: 'Ranged Weapons',
        count: models,
        values: Object.entries({ A: '1', BS: '3+', S: '4', AP: '0', D: '1' }).map(([characteristic, value]) => ({
          name: characteristic,
          value,
        })),
      },
    ],
  })
  return { sheet, models, carriers: [{ name, models, weapons: [{ name: 'Rifle', count: models, profileIds: [`${name}:weapon`] }] }] }
}

it('includes squad, leader and support attacks without sharing personal buffs', () => {
  const squad = member('Squad', 5)
  const leader = member('Leader')
  leader.rules = [{ name: 'Personal accuracy', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitModifier: 1 } }] }]
  squad.companions = [leader, member('Support')]
  const attacks = combatAttacks(squad, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] })
  const base = attacks.ranged.base
  // By profile, so the leader's buff stays pinned to the leader whatever order the weapons attack in.
  expect(Object.fromEntries(base?.profileIds.map((id, at) => [id, base.weapons[at]!.hitModifier ?? 0]) ?? [])).toEqual({
    'Squad:weapon': 0,
    'Leader:weapon': 1,
    'Support:weapon': 0,
  })
})

describe('shooting type', () => {
  const attached = () => {
    const squad = member('Squad', 5)
    const leader = member('Leader')
    leader.sheet.profiles[1]!.values.push({ name: 'Keywords', value: 'Pistol' })
    squad.companions = [leader]
    return squad
  }
  const shots = (preferences: Record<string, string>) =>
    combatAttacks(attached(), { keywords: [], rules: [] }, preferences, { ranged: [], melee: [] }).ranged
  it('is one choice for the whole attached unit, from what any member carries', () => {
    expect(
      shots({})
        .plan.choices.filter((choice) => choice.key.endsWith('shooting-type'))
        .map((choice) => [choice.key, choice.options.map((option) => option.value)]),
    ).toEqual([['ranged:shooting-type', ['normal', 'close-quarters']]])
  })
  it('offers shooting at an engaged target only against a Monster or Vehicle', () => {
    const offered = (keywords: string[]) =>
      combatAttacks(attached(), { keywords, rules: [] }, {}, { ranged: [], melee: [] }).ranged.plan.choices[0]?.options.map(
        (option) => option.value,
      )
    expect({ infantry: offered(['Infantry']), vehicle: offered(['Vehicle']) }).toEqual({
      infantry: ['normal', 'close-quarters'],
      vehicle: ['normal', 'engaged-target', 'close-quarters'],
    })
  })
  it('applies to every member of the attached unit', () => {
    expect(shots({ 'ranged:shooting-type': 'close-quarters' }).base?.weapons.map((weapon) => weapon.count)).toEqual([1])
  })
  it('falls back to normal shooting when the unit cannot use the saved type', () => {
    expect(byCount(shots({ 'ranged:shooting-type': 'assault' }).base?.weapons, (weapon) => weapon.strength)).toEqual([
      [1, 4],
      [5, 4],
    ])
  })
})

it('rolls each per-model mortal wound effect the whole attached unit shares as one pool under one cap', () => {
  const pooled = (): NonNullable<CombatMember['rules']>[number] => ({
    name: 'Pooled',
    effects: (['before', 'after'] as const).map((timing) => ({
      role: 'attacker',
      phases: ['ranged'],
      mortalWounds: {
        timing,
        rolls: 1,
        perModel: true,
        limit: 3,
        outcomes: [{ min: 3, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }],
      },
    })),
  })
  const squad = member('Squad', 5)
  const leader = member('Leader')
  squad.rules = [pooled()]
  leader.rules = [pooled()]
  squad.companions = [leader]
  const { base } = combatAttacks(squad, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).ranged
  expect(base?.mortalWounds.map(({ timing, rolls, limit }) => [timing, rolls, limit])).toEqual([
    ['before', 6, 3],
    ['after', 6, 3],
  ])
})

const sacrifice = (unit: CombatMember) => {
  unit.rules = [
    {
      name: 'Self-sacrifice',
      effects: [
        {
          role: 'attacker',
          phases: ['ranged'],
          mortalWounds: {
            timing: 'before',
            rolls: 1,
            sacrifice: 1,
            outcomes: [{ min: 2, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }],
          },
        },
      ],
    },
  ]
  const { base } = combatAttacks(unit, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).ranged
  return [base?.weapons.map((weapon) => weapon.count), base?.mortalWounds.length]
}

it('attacks without the model a mortal-wound ability destroys', () => expect(sacrifice(member('Swarm', 3))).toEqual([[2], 1]))

it('leaves out a model-destroying ability when which model goes would change the weapons left', () => {
  const swarm = member('Swarm', 3)
  swarm.carriers[0]!.weapons[0]!.count = 2
  swarm.sheet.profiles[1]!.count = 2
  expect(sacrifice(swarm)).toEqual([[2], 0])
})

it('preserves separate weapon mode choices for each attached model', () => {
  const squad = member('Squad')
  const leader = member('Leader')
  for (const unit of [squad, leader]) {
    unit.sheet.profiles.push({ ...unit.sheet.profiles[1]!, id: `${unit.sheet.id}:alternate`, name: 'Rifle – alternate' })
    unit.carriers[0]!.weapons[0]!.profileIds!.push(`${unit.sheet.id}:alternate`)
  }
  squad.companions = [leader]
  const attacks = combatAttacks(
    squad,
    { keywords: [], rules: [] },
    { 'attached:1:ranged:0:rifle': 'Leader:alternate' },
    { ranged: [], melee: [] },
  )
  expect(attacks.ranged.plan.active.map((entry) => entry.profile.id)).toEqual(['Squad:weapon', 'Leader:alternate'])
})

it('keeps a leader’s damage reduction on its defence group', () => {
  const squad = member('Squad', 5)
  const leader = member('Leader')
  leader.sheet.keywords.push('Character')
  leader.rules = [
    {
      name: 'Resilience',
      effects: combatRuleChoices({
        id: 'resilience',
        name: 'Resilience',
        source: 'Leader',
        scope: 'unit',
        models: 1,
        description: 'Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.',
      })[0]!.effects,
    },
  ]
  squad.companions = [leader]
  expect(combatUnitTarget(squad, 'ranged').target?.groups.map((group) => [group.models, group.damageReduction])).toEqual([
    [5, 0],
    [1, 1],
  ])
})

describe('a Feel No Pain a joined model gives to models with a keyword', () => {
  const command = () => {
    const squad = member('Command', 3)
    squad.sheet.profiles.unshift({
      id: 'Command:officer',
      name: 'Officer',
      type: 'Unit',
      values: Object.entries({ T: '4', Sv: '7+', W: '3' }).map(([characteristic, value]) => ({ name: characteristic, value })),
    })
    squad.sheet.abilities.push({
      id: 'granted:bodyguard',
      name: 'Feel No Pain 4+',
      source: 'Ogryn Bodyguard',
      description: null,
      kind: 'core',
      models: 'Officer',
    })
    squad.carriers = [
      { name: 'Officer', models: 1, weapons: [], modelProfileIds: ['Command:officer'], keywords: ['Character', 'Officer'] },
      { name: 'Command', models: 2, weapons: [], modelProfileIds: ['Command:model'] },
    ]
    const protector = member('Protector')
    protector.sheet.abilities.push({ id: 'bodyguard', name: 'Ogryn Bodyguard', description: '', kind: 'datasheet' })
    return { squad, protector }
  }
  const sources = (unit: CombatMember) =>
    combatUnitTarget(unit).target?.groups.map((group) => [group.unit, group.models, group.feelNoPainSources ?? []])

  it('protects only the models with that keyword, while its source stands', () => {
    const { squad, protector } = command()
    squad.companions = [protector]
    expect(sources(squad)).toEqual([
      ['Command', 1, [{ unit: 'Protector', value: 4 }]],
      ['Command', 2, []],
      ['Protector', 1, []],
    ])
  })

  it('protects nobody without its source in the unit', () => {
    const { squad } = command()
    squad.companions = [member('Other')]
    expect(sources(squad)).toEqual([
      ['Command', 1, []],
      ['Command', 2, []],
      ['Other', 1, []],
    ])
  })
})

it('refuses an attached member whose surviving weapons need allocation', () => {
  const squad = member('Squad')
  squad.companions = [{ ...member('Leader'), allocationRequired: true }]
  expect(combatUnitTarget(squad).target).toBeNull()
})

it('bounds the total models across all attached members', () => {
  const squad = member('Squad', 100)
  squad.companions = [member('Leader')]
  expect(combatUnitTarget(squad).target).toBeNull()
})

const sharedProtection: CombatRule = {
  id: 'shared-protection',
  name: 'Protection',
  source: 'Leader',
  scope: 'attached',
  description: 'While this model is leading a unit, models in that unit have the Feel No Pain 5+ ability.',
}

it('tracks shared defensive profile changes already applied by projection', () => {
  expect(combatRuleHasAppliedSharedDefence({ ...sharedProtection, appliedDefences: ['toughness'] })).toBe(true)
  expect(combatRuleHasAppliedSharedDefence(sharedProtection)).toBe(false)
})

it('refuses combined estimates when a shared defence already in a characteristic can be destroyed', () => {
  const squad = member('Squad')
  squad.companions = [{ ...member('Leader'), appliedDefenceSources: ['Squad'] }]
  expect(combatUnitSequenceError(squad)).toMatch(/shared defensive ability/)
})

it('refuses two turns against an attached unit whose shared defence the sequence cannot end', () => {
  const squad = member('Squad')
  squad.companions = [{ ...member('Leader'), appliedDefenceSources: ['Squad'] }]
  const matchup = combatMatchup(member('Attacker', 5), squad, { preferences: {}, excluded: noExclusions(), allocation: [] })
  expect(resolveCombatRequest(matchup.sustainedRequest({}, ['ranged'], [])).sustained?.error).toMatch(/shared defensive ability/)
})

it('permits a shared defensive source allocated after every other member', () => {
  const squad = member('Squad')
  squad.appliedDefenceSources = ['Leader']
  squad.companions = [member('Leader')]
  expect(combatUnitSequenceError(squad)).toBeUndefined()
})

describe('a defence the bodyguards share with their leader', () => {
  const guarded = () => {
    const squad = member('Squad')
    const leader = member('Leader')
    leader.rules = [{ name: 'Guard', source: 'Squad', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: 2 }] }]
    squad.companions = [leader]
    return squad
  }

  it('keeps the combined estimate', () => expect(combatUnitSequenceError(guarded())).toBeUndefined())

  it('leaves the leader in melee once shooting destroys them', () => {
    const request = combatMatchup(member('Attacker', 5), guarded(), { preferences: {}, excluded: noExclusions(), allocation: [] }).request(
      {},
    )
    expect(request.meleeAfterLosses?.map(({ units, input }) => [units, input.target.groups.at(-1)?.invulnerable])).toEqual([
      [['Squad'], null],
    ])
  })

  it('ends the shared save before the second turn’s shooting once the first destroys the bodyguards', () => {
    // Two shots a turn, each landing 1/3 of the time: the bodyguards' two wounds come first, then their leader's. Turn
    // one takes 2/3. In turn two, bodyguards that lost nothing (4/9) take 2/3 more. With one wound left (4/9) they take
    // 5/9; when both shots land (1/9), the saves resolve lowest first (05.04), so the bodyguard takes the lower die and
    // the leader, still behind its 2+ save this phase, fails only on a pair of 1s (1/36): 1/324. Destroyed in turn one
    // (1/9), they leave the leader without the save, so it takes 2/3. In all, 937/729; keeping the save gives 892/729.
    const matchup = combatMatchup(member('Attacker', 2), guarded(), { preferences: {}, excluded: noExclusions(), allocation: [] })
    expect(resolveCombatRequest(matchup.sustainedRequest({}, ['ranged'], [])).sustained?.result?.meanDamage).toBeCloseTo(937 / 729, 6)
  })

  it('protects the leader until the attacks that destroy them resolve', () => {
    const phase = (attacks: number): CombatInput => ({
      target: {
        groups: [
          { models: 2, toughness: 4, save: 7, invulnerable: null, wounds: 1, unit: 'Squad' },
          { models: 1, toughness: 4, save: 7, invulnerable: null, feelNoPain: 4, wounds: 3, unit: 'Leader' },
        ],
        feelNoPain: null,
      },
      weapons: [
        { ...structuredClone(scenario().weapons[0]!), torrent: true, strength: 100, attacks: { dice: 0, sides: 6, bonus: attacks } },
      ],
      options: DEFAULT_COMBAT_OPTIONS,
    })
    const unguarded = (input: CombatInput) => {
      const after = structuredClone(input)
      after.target.groups[1]!.feelNoPain = null
      return [{ units: ['Squad'], input: after }]
    }
    // Each attack wounds on a 2+ and kills a bodyguard, so the leader is unguarded in melee only when shooting wounds twice.
    const melee = phase(1)
    expect(calculateCombatSequence([phase(2), melee], undefined, [[], unguarded(melee)]).meanDamage).toBeCloseTo(5 / 2, 12)
    const longer = phase(2)
    expect(calculateCombatSequence([phase(1), longer], undefined, [[], unguarded(longer)]).meanDamage).toBeCloseTo(955 / 432, 12)
  })
})

function bodyguardProtection(): CombatInput {
  const squad = member('Bodyguard')
  squad.sheet.profiles[0]!.values.find((value) => value.name === 'W')!.value = '1'
  squad.sheet.abilities.push({ id: 'protection', name: 'Protection', kind: 'datasheet', description: 'Protects the leader.' })
  const leader = member('Leader')
  leader.sheet.abilities.push({ id: 'granted:protection', name: 'Feel No Pain 4+', source: 'Protection', kind: 'core', description: null })
  squad.companions = [leader]
  const weapon = structuredClone(scenario().weapons[0]!)
  weapon.torrent = true
  weapon.strength = 100
  return {
    target: combatUnitTarget(squad).target!,
    weapons: [weapon],
    options: DEFAULT_COMBAT_OPTIONS,
  }
}

it('retains the bodyguard’s protection until the attacking unit finishes its attacks', () => {
  const input = bodyguardProtection()
  input.weapons[0]!.attacks.bonus = 2
  expect(calculateCombat(input).meanDamage).toBeCloseTo(95 / 72, 12)
})

it('removes bodyguard-granted Feel No Pain before the next phase', () => {
  const input = bodyguardProtection()
  expect(calculateCombatSequence([input, input]).meanDamage).toBeCloseTo(5 / 3, 12)
})

it('retains a better personal Feel No Pain after the bodyguard is destroyed', () => {
  const input = bodyguardProtection()
  input.target.groups[1]!.feelNoPain = 2
  expect(calculateCombatSequence([input, input]).meanDamage).toBeCloseTo(235 / 216, 12)
})

it('matches the independent roller with bodyguard-granted Feel No Pain', () => {
  const input = bodyguardProtection()
  input.weapons[0]!.attacks.bonus = 2
  const sampled = sampleCombat(input, 40_000)
  expect(sampled.damage.reduce((total, chance, wounds) => total + chance * wounds, 0)).toBeCloseTo(95 / 72, 1)
})

it('keeps a surviving source’s Feel No Pain when another source is destroyed', () => {
  const input = bodyguardProtection()
  input.target.groups[1]!.feelNoPainSources!.push({ unit: 'Leader', value: 5 })
  expect(calculateCombatSequence([input, input]).meanDamage).toBeCloseTo(10 / 36 + (25 / 36) * (1 + 2 / 3), 12)
})

it('reads a granted Feel No Pain by the roll VS Data types for it over the one its name prints', () => {
  const squad = member('Bodyguard')
  squad.sheet.abilities.push({ id: 'protection', name: 'Protection', kind: 'datasheet', description: 'Protects the leader.' })
  const leader = member('Leader')
  const core = { ability: 'feel-no-pain' as const, threshold: 5 }
  leader.sheet.abilities.push({
    id: 'granted:protection',
    name: 'Feel No Pain 4+',
    source: 'Protection',
    kind: 'core',
    description: null,
    core,
  })
  squad.companions = [leader]
  expect(combatUnitTarget(squad).target!.groups[1]!.feelNoPainSources).toEqual([{ unit: 'Bodyguard', value: 5 }])
})

it('refuses a shared Feel No Pain grant without its source', () => {
  const input = bodyguardProtection()
  input.target.groups[1]!.feelNoPainSources![0]!.unit = 'Missing'
  expect(() => calculateCombat(input)).toThrow('missing from the target')
})

for (const timing of ['before', 'after'] as const) {
  it(`refuses unresolved shared defence timing around separate ${timing}-attack mortal wounds`, () => {
    const input = bodyguardProtection()
    input.mortalWounds = [{ timing, rolls: 1, outcomes: [{ min: 1, max: 6, damage: { dice: 0, sides: 6, bonus: 1 } }] }]
    expect(() => calculateCombat(input)).toThrow('during separate mortal-wound abilities')
  })
}

it('permits combined estimates with personal defensive protections', () => {
  const squad = member('Squad')
  squad.companions = [member('Leader')]
  expect(combatUnitSequenceError(squad)).toBeUndefined()
})

function scenario(): CombatInput {
  const squad = member('Squad')
  return {
    target: {
      groups: [
        { models: 1, toughness: 4, save: 7, invulnerable: null, wounds: 1, bodyguard: true },
        { models: 1, toughness: 8, save: 7, invulnerable: null, wounds: 3, character: true, damageReduction: 1, feelNoPain: 5 },
      ],
      feelNoPain: null,
    },
    weapons: combatAttacks(squad, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).ranged.base!.weapons,
    options: DEFAULT_COMBAT_OPTIONS,
  }
}

it('uses bodyguard Toughness until only attached characters remain', () => {
  const input = scenario()
  input.weapons[0]!.torrent = true
  input.weapons[0]!.damage.bonus = 1
  input.target.groups[1]!.damageReduction = 0
  input.target.groups[1]!.feelNoPain = null
  expect(calculateCombatSequence([input, input]).meanDamage).toBeCloseTo(0.5 + 0.5 * 0.5 + 0.5 / 6, 12)
})

it('matches independent dice rolling across personal protections and wounded characters', () => {
  const input = scenario()
  input.target.groups[1]!.damage = 1
  input.weapons[0]!.attacks.bonus = 4
  input.weapons[0]!.damage.bonus = 3
  const exact = calculateCombat(input)
  const sampled = sampleCombat(input, 40_000)
  expect(sampled.damage.reduce((total, chance, wounds) => total + chance * wounds, 0)).toBeCloseTo(exact.meanDamage, 1)
})

it('applies mortal wound prevention to the current recipient after spilling through the squad', () => {
  const input = scenario()
  input.weapons = []
  input.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 1, max: 6, damage: { dice: 0, sides: 6, bonus: 2 } }] }]
  expect(calculateCombat(input).meanDamage).toBeCloseTo(1 + 4 / 6, 12)
})

it('starts only the first model in a wounded defence group with lost wounds', () => {
  const input = scenario()
  input.target.groups = [{ models: 2, toughness: 4, save: 7, invulnerable: null, wounds: 2, damage: 1 }]
  input.weapons = []
  input.mortalWounds = [{ timing: 'before', rolls: 1, outcomes: [{ min: 1, max: 6, damage: { dice: 0, sides: 6, bonus: 3 } }] }]
  expect(attackSequence(input, () => 0)).toEqual({ damage: 3, killed: 2 })
})

it('refuses phases that start with different wounds on an attached character', () => {
  const shooting = scenario()
  const melee = scenario()
  melee.target.groups[1]!.damage = 1
  expect(() => calculateCombatSequence([shooting, melee])).toThrow('same starting wounds')
})

it('keeps devastating damage reduction on the model receiving the packet', () => {
  const input = scenario()
  input.weapons[0]!.attacks.bonus = 4
  input.weapons[0]!.damage.bonus = 3
  input.weapons[0]!.devastating = true
  input.weapons[0]!.criticalWound = 2
  const exact = calculateCombat(input)
  const sampled = sampleCombat(input, 40_000)
  expect(sampled.damage.reduce((total, chance, wounds) => total + chance * wounds, 0)).toBeCloseTo(exact.meanDamage, 1)
})

it('applies a leader’s reduction only after the bodyguard takes damage', () => {
  const input = scenario()
  input.weapons[0]!.torrent = true
  input.weapons[0]!.strength = 100
  input.weapons[0]!.attacks.bonus = 2
  input.weapons[0]!.damage.bonus = 3
  input.target.groups[1]!.feelNoPain = null
  expect(calculateCombat(input).meanDamage).toBeCloseTo(10 / 36 + (25 / 36) * 3, 12)
})

describe('a leader’s bearer-only effect', () => {
  const attached = (rules: NonNullable<CombatMember['rules']>) => {
    const squad = member('Squad', 5)
    const leader = member('Leader')
    leader.sheet.keywords.push('Character')
    squad.rules = rules
    leader.rules = rules
    squad.companions = [leader]
    return squad
  }
  it('improves only the leader’s own attacks', () => {
    const squad = attached([
      {
        name: 'Aim',
        source: 'Leader',
        effects: [{ role: 'attacker', phases: ['ranged'], bearerOnly: true, characteristic: { kind: 'strength', add: 2 } }],
      },
    ])
    const attacks = combatAttacks(squad, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] })
    expect(byCount(attacks.ranged.base?.weapons, (weapon) => weapon.strength)).toEqual([
      [1, 6],
      [5, 4],
    ])
  })
  it('protects only the leader', () => {
    const squad = attached([
      { name: 'Ward', source: 'Leader', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, damageReduction: 1 }] },
    ])
    expect(combatUnitTarget(squad, 'ranged').target?.groups.map((group) => group.damageReduction)).toEqual([0, 1])
  })
})

describe('a change for every so many models in the attacking unit', () => {
  const strengths = (unit: CombatMember) =>
    combatAttacks(unit, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).ranged.base?.weapons.map((weapon) => weapon.strength)
  const powered = (models: number): CombatMember => ({
    ...member('Squad', models),
    rules: [
      {
        name: 'Powers',
        effects: [{ role: 'attacker', phases: ['ranged'], characteristic: { kind: 'strength', add: 1, per: { models: 5, in: ['unit'] } } }],
      },
    ],
  })
  it('holds once for every whole so many models, and not at all below them', () => {
    expect(strengths(powered(4))).toEqual([4])
    expect(strengths(powered(10))).toEqual([6])
  })
  it('counts the leader of an attached unit among them', () =>
    expect(
      byCount(
        combatAttacks({ ...powered(4), companions: [member('Leader')] }, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).ranged
          .base?.weapons,
        (weapon) => weapon.strength,
      ),
    ).toEqual([
      [1, 4],
      [4, 5],
    ]))
  it('adds beside the flat part of the rule the catalogue already prints', () => {
    const squad = powered(10)
    const rifle = squad.sheet.profiles[1]!
    rifle.values = rifle.values.map((value) =>
      value.name === 'S' ? { ...value, value: '5', baseValue: '4', modifiers: ['Powers'] } : value,
    )
    squad.rules = [
      {
        ...squad.rules![0]!,
        effects: [{ role: 'attacker', phases: ['ranged'], characteristic: { kind: 'strength', add: 1 } }, ...squad.rules![0]!.effects],
      },
    ]
    expect(strengths(squad)).toEqual([7])
  })
})

describe('a defence against attacks by some models alone', () => {
  const invulnerable = (keywords: string[]) => {
    const attacker = member('Attacker', 5)
    attacker.sheet.keywords.push(...keywords)
    const defender: CombatMember = {
      ...member('Inquisitor'),
      rules: [
        {
          name: 'Malefic Wardings',
          effects: [{ role: 'defender', phases: ['ranged', 'melee'], attackerKeywords: ['DAEMON'], invulnerable: 4 }],
        },
      ],
    }
    return combatMatchup(attacker, defender, { preferences: {}, excluded: noExclusions(), allocation: [] }).defencesIn('ranged', {})
      ?.groups[0]?.invulnerable
  }
  it('holds against an attacker with one of those keywords', () => expect(invulnerable(['Daemon'])).toBe(4))
  it('does not hold against any other attacker', () => expect(invulnerable([])).toBeNull())
  it('takes no defence that holds against some weapons alone, as the attack may make none of them', () => {
    const defender: CombatMember = {
      ...member('Inquisitor'),
      rules: [
        {
          name: 'Malefic Wardings',
          effects: [
            { role: 'defender', phases: ['ranged'], invulnerable: 6 },
            { role: 'defender', phases: ['ranged'], requiresWeaponKeyword: 'Psychic', invulnerable: 4 },
          ],
        },
      ],
    }
    const matchup = combatMatchup(member('Attacker', 5), defender, { preferences: {}, excluded: noExclusions(), allocation: [] })
    expect(matchup.defencesIn('ranged', {})?.groups[0]?.invulnerable).toBe(6)
  })
})

describe('an effect for some models in a unit', () => {
  /** Nine troopers with rifles and a sergeant with a sword, who alone holds a shield. */
  const squad = (rules: NonNullable<CombatMember['rules']>): CombatMember => {
    const unit = member('Squad', 9)
    unit.sheet.profiles.push({
      id: 'Squad:sword',
      name: 'Sword',
      type: 'Melee Weapons',
      count: 1,
      values: Object.entries({ A: '2', WS: '3+', S: '4', AP: '0', D: '1' }).map(([name, value]) => ({ name, value })),
    })
    return {
      ...unit,
      models: 10,
      rules,
      carriers: [
        {
          name: 'Trooper',
          models: 9,
          modelProfileIds: ['Squad:model'],
          weapons: [{ name: 'Rifle', count: 9, profileIds: ['Squad:weapon'] }],
        },
        {
          name: 'Sergeant',
          models: 1,
          modelProfileIds: ['Squad:model'],
          abilities: { shield: 1 },
          weapons: [{ name: 'Sword', count: 1, profileIds: ['Squad:sword'] }],
        },
      ],
    }
  }

  it('reaches only the weapons of the models it names', () => {
    const unit = squad([
      { name: 'Drill', effects: [{ role: 'attacker', phases: ['melee'], modelKeywords: ['SERGEANT'], options: { hitReroll: 'failed' } }] },
    ])
    expect(
      combatAttacks(unit, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).melee.base?.weapons.map((weapon) => weapon.hitReroll),
    ).toEqual(['failed'])
  })

  it("protects only the models holding the wargear whose bearer's it is", () => {
    const unit = squad([
      { name: 'Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, invulnerable: 4 }] },
    ])
    expect(combatUnitTarget(unit, 'ranged').target?.groups.map((group) => [group.models, group.invulnerable])).toEqual([
      [9, null],
      [1, 4],
    ])
  })

  it('keeps the Feel No Pain of the models holding the wargear in an attached unit', () => {
    const unit = squad([
      { name: 'Charm', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, feelNoPain: 5 }] },
    ])
    unit.companions = [member('Leader')]
    expect(combatUnitTarget(unit, 'ranged').target?.groups.map((group) => [group.models, group.feelNoPain])).toEqual([
      [9, null],
      [1, 5],
      [1, null],
    ])
  })

  it('counts no more holders of a wargear than the models still in the unit', () => {
    const unit = squad([
      {
        name: 'Banner',
        heldBy: 'banner',
        effects: [{ role: 'attacker', phases: ['ranged'], bearerOnly: true, options: { hitReroll: 'failed' } }],
      },
    ])
    const survivor = {
      ...unit.carriers[0]!,
      models: 4,
      abilities: { banner: 9 },
      weapons: [{ name: 'Rifle', count: 4, profileIds: ['Squad:weapon'] }],
    }
    // Every model left holds the banner, so its re-roll is the whole unit's.
    expect(withModelAttacks({ ...unit, models: 4, carriers: [survivor] }).rules?.[0]?.effects).toHaveLength(1)
  })

  it('gives each of two wargear only as many models as hold it', () => {
    const unit = squad([
      { name: 'Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, invulnerable: 4 }] },
      { name: 'Charm', heldBy: 'charm', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, feelNoPain: 5 }] },
    ])
    const carrier = { ...unit.carriers[0]!, models: 10, abilities: { shield: 1, charm: 2 } }
    const groups = combatUnitTarget({ ...unit, models: 10, carriers: [carrier] }, 'ranged').target?.groups
    expect(groups?.reduce((total, group) => total + (group.feelNoPain === 5 ? group.models : 0), 0)).toBe(2)
  })
})

// Devoted to Pain gives Twin-linked to the macro-scalpels of a Talos that carries two of them (vs-data#331).
describe('a choice that needs some copies of a piece of wargear', () => {
  const scalpel = 'drukhari.talos.macro-scalpel'
  const talos = (scalpels: readonly number[]): CombatMember => {
    const carriers: CombatCarrier[] = scalpels.map((held) => ({
      name: 'Talos',
      models: 1,
      modelProfileIds: ['Talos:model'],
      weapons: [
        { name: 'Macro-scalpel', count: held, profileIds: ['Talos:scalpel'], wargear: [scalpel] },
        ...(held < 2 ? [{ name: 'Chain-flails', count: 1, profileIds: ['Talos:flails'], wargear: ['drukhari.talos.chain-flails'] }] : []),
      ],
    }))
    const melee = (id: string, name: string, count: number) => ({
      id,
      name,
      type: 'Melee Weapons',
      count,
      values: Object.entries({ A: '4', WS: '3+', S: '7', AP: '-2', D: '2' }).map(([characteristic, value]) => ({
        name: characteristic,
        value,
      })),
    })
    const sheet = datasheetFixture({
      id: 'Talos',
      name: 'Talos',
      slug: 'talos',
      keywords: ['Monster'],
      profiles: [
        {
          id: 'Talos:model',
          name: 'Talos',
          type: 'Unit',
          values: [
            { name: 'T', value: '9' },
            { name: 'Sv', value: '3+' },
            { name: 'W', value: '7' },
          ],
        },
        melee(
          'Talos:scalpel',
          'Macro-scalpel',
          scalpels.reduce((total, held) => total + held, 0),
        ),
        ...(scalpels.some((held) => held < 2) ? [melee('Talos:flails', 'Chain-flails', 1)] : []),
      ],
    })
    const rule: CombatRule = {
      id: 'unit:vs:drukhari.talos.devoted-to-pain',
      name: 'Devoted to Pain',
      source: 'Talos',
      description: '',
      scope: 'unit',
      carried: carriedWargear(carriers),
      reading: {
        compiled: {
          choices: [
            {
              label: 'Carries 2 × Macro-scalpel',
              effects: [{ role: 'attacker', phases: ['melee'], weapon: 'Macro-scalpel', keyword: 'Twin-linked' }],
              carries: [scalpel],
              carriesCounts: { [scalpel]: 2 },
            },
          ],
          defaultChoice: 1,
        },
        legacy: [],
        legacyDefault: 0,
        roles: ['attacker'],
      },
    }
    return { sheet, models: scalpels.length, carriers, rules: activeCombatRules([rule], {}) }
  }
  const twinLinked = (unit: CombatMember) =>
    combatAttacks(unit, { keywords: [], rules: [] }, {}, { ranged: [], melee: [] }).melee.base?.weapons.map((weapon) => weapon.twinLinked)

  it('reaches no macro-scalpel of a model carrying one, though another model of the unit carries two', () =>
    expect(twinLinked(talos([2, 1]))).toEqual([false, false]))
  it('reaches the macro-scalpels where every model carries two', () => expect(twinLinked(talos([2, 2]))).toEqual([true]))
})

describe('a shield’s Wounds in the line the catalogue prints for its bearers', () => {
  // A squad of two whose second model takes a storm shield and stands on a line printing its Wound.
  function shielded(bearerLines?: Record<string, string[]>) {
    const squad = member('Squad', 2)
    squad.sheet.profiles.push({
      id: 'Squad:shield',
      name: 'Squad w/ Storm Shield',
      type: 'Unit',
      values: Object.entries({ T: '4', Sv: '7+', W: '3' }).map(([characteristic, value]) => ({ name: characteristic, value })),
    })
    if (bearerLines) squad.sheet.bearerLines = bearerLines
    squad.carriers = [
      { name: 'Squad', models: 1, modelProfileIds: ['Squad:model'], weapons: [{ name: 'Rifle', count: 1, profileIds: ['Squad:weapon'] }] },
      {
        name: 'Squad',
        models: 1,
        modelProfileIds: ['Squad:shield'],
        abilities: { shield: 1 },
        weapons: [{ name: 'Rifle', count: 1, profileIds: ['Squad:weapon'] }],
      },
    ]
    squad.rules = [
      { name: 'Storm Shield', heldBy: 'shield', effects: [{ role: 'defender', phases: ['ranged'], bearerOnly: true, wounds: 1 }] },
    ]
    return squad
  }
  const wounds = (squad: CombatMember) =>
    combatUnitTarget(squad, 'ranged')
      .target!.groups.map((group) => group.wounds)
      .toSorted((a, b) => a - b)

  // The line's name names the shield, but nothing records it as the shield bearers' line.
  it('adds them to bearers on a line not recorded as theirs, whatever its name', () => {
    expect(wounds(shielded())).toEqual([2, 4])
  })

  it('adds the printed Wounds back onto Wounds another rule sets', () => {
    const squad = shielded({ shield: ['Squad:shield'] })
    squad.rules = [
      ...squad.rules!,
      { name: 'Giant', effects: [{ role: 'defender', phases: ['ranged'], unitStat: { kind: 'wounds', set: 4 } }] },
    ]
    expect(wounds(squad)).toEqual([4, 5])
  })

  const credited = (squad: CombatMember) =>
    (squad.sheet.profiles.find((profile) => profile.id === 'Squad:shield')!.values[2] = {
      name: 'W',
      value: '3',
      baseValue: '2',
      modifiers: ['Storm Shield'],
    })

  // Both models take a shield: one on the line printing its Wound, the other on the squad's own line.
  const bothShielded = () => {
    const squad = shielded()
    squad.carriers = squad.carriers.map((carrier) => ({ ...carrier, abilities: { shield: 1 } }))
    return squad
  }

  it('adds them to the bearers on another line than one the sheet records as the shield bearers’', () => {
    const squad = bothShielded()
    squad.sheet.bearerLines = { shield: ['Squad:shield'] }
    expect(wounds(squad)).toEqual([3, 3])
  })

  // As a Deathwatch Terminator Squad's Sergeant's line credits his Storm Shield, which a Terminator on the squad's line also takes.
  it('counts a change a line credits only for the bearers on that line', () => {
    const squad = bothShielded()
    credited(squad)
    expect(wounds(squad)).toEqual([3, 3])
  })

  // The shield's line is recorded for its bearers, and its one bearer stands on it, found as the target finds it.
  it.each([
    { found: 'by its model', carrier: { name: 'Squad w/ Storm Shield' } },
    {
      found: 'by its characteristics, where the sheet kept an equal line’s ID',
      carrier: {
        modelProfileIds: ['Squad:merged'],
        modelProfileStats: [JSON.stringify([normalizeCombatKeyword('Squad w/ Storm Shield'), '4', '7+', '3'])],
      },
    },
  ])('reads them in a bearer’s line found $found', ({ carrier }) => {
    const squad = shielded({ shield: ['Squad:shield'] })
    squad.carriers = [
      squad.carriers[0]!,
      { name: 'Squad', models: 1, abilities: { shield: 1 }, weapons: squad.carriers[1]!.weapons, ...carrier },
    ]
    expect(wounds(squad)).toEqual([2, 3])
  })

  it('reads the line recorded for an attached member’s bearers under its own profile IDs', () => {
    const prefix = attachedProfilePrefix(1)
    const squad = shielded({ shield: ['Squad:shield'] })
    const attached = { ...squad, sheet: namespaceSheet(squad.sheet, prefix), carriers: namespaceCarriers(squad.carriers, prefix) }
    expect(wounds({ ...member('Host'), companions: [attached] })).toEqual([2, 2, 3])
  })
})

describe('Command Re-rolls in a matchup', () => {
  // A defender who can make its 4+ save, so a save re-roll changes the outcome.
  const matchup = combatMatchup(member('Attacker', 5), member('Defender', 5, '4+'), {
    preferences: {},
    excluded: noExclusions(),
    allocation: [],
  })
  const damage = (adjustments: CombatAdjustments) => calculateCombat(matchup.request(adjustments).ranged!).meanDamage

  it("spends the defender's on a save beside the attacker's own", () => {
    const both = damage({ ranged: { commandReroll: 'hit' }, target: { commandReroll: true } })
    expect(both).toBeLessThan(damage({ ranged: { commandReroll: 'hit' } }))
    expect(both).toBeGreaterThan(damage({ target: { commandReroll: true } }))
  })

  // Saved settings from before the save moved to the defender hold it among the attacker's choices.
  it("spends a save chosen among the attacker's modifiers once, as the defender's", () => {
    const defenders = damage({ target: { commandReroll: true } })
    expect(defenders).toBeLessThan(damage({}))
    expect(damage({ ranged: { commandReroll: 'save' } })).toBe(defenders)
    expect(damage({ ranged: { commandReroll: 'save' }, target: { commandReroll: true } })).toBe(defenders)
  })
})

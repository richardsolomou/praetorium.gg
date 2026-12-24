import { describe, expect, it } from 'vitest'
import { calculateCombat, calculateCombatSequence, calculateCombatSteps, hitRollNeeded, type CombatInput } from './combat'
import { combatMatchup, noExclusions, resolveCombatRequest, strongestWeaponPreferences, type CombatantSnapshot } from './combatMatchup'
import { combatAttacks, sequenceKey, sequencePreference } from './combatScenario'
import { adjustCombatWeapon } from './combatAdjustments'
import { ignoredAdjustments } from './combatAdjustmentEffects'
import { SHOOTING_TYPE_KEY } from './combatProfiles'
import type { Datasheet } from './datasheet'
import { datasheetFixture } from './datasheet.fixtures'

const phase = (name: CombatInput['options']['phase'], attacks = 2): CombatInput => ({
  target: { groups: [{ models: 5, toughness: 4, save: 4, invulnerable: null, wounds: 2 }], feelNoPain: null },
  weapons: [
    {
      count: 5,
      attacks: { dice: 0, sides: 6, bonus: attacks },
      skill: 3,
      strength: 4,
      ap: -1,
      damage: { dice: 0, sides: 6, bonus: 1 },
      torrent: false,
      lethal: false,
      sustained: 0,
      devastating: false,
      criticalWound: 6,
      twinLinked: false,
      ignoresCover: false,
      psychic: false,
      blast: 0,
      rapidFire: 0,
      melta: 0,
      heavy: false,
      lance: false,
    },
  ],
  options: {
    phase: name,
    cover: false,
    halfRange: false,
    heavy: false,
    charged: false,
    hitModifier: 0,
    woundModifier: 0,
    hitReroll: 'none',
    woundReroll: 'none',
    lethal: false,
  },
})

it('carries shooting into melee when both phases resolve', () => {
  const ranged = phase('ranged')
  const melee = phase('melee', 1)
  expect(resolveCombatRequest({ ranged, melee }).combined).toEqual({ result: calculateCombatSequence([ranged, melee]) })
})

it('keeps each phase while refusing a combined estimate the sequence cannot represent', () => {
  const ranged = phase('ranged')
  expect(resolveCombatRequest({ ranged, melee: phase('melee'), sequenceError: 'Shared defence.' })).toEqual({
    ranged: { result: calculateCombat(ranged) },
    melee: { result: calculateCombat(phase('melee')) },
    combined: { error: 'Shared defence.' },
  })
})

it('refuses a phase whose work exceeds the given bound', () => {
  expect(resolveCombatRequest({ ranged: phase('ranged'), melee: null }, 1).ranged).toEqual({
    error: 'This attack is too large to simulate. Select fewer weapons or models.',
  })
})

// Each attack hits automatically and wounds a lone two-wound model with no save on a 4+, so two of them leave it unhurt,
// wounded or destroyed with 1/4, 1/2 and 1/4: the second meets both states the first leaves, never their average.
it('carries every state one attacker leaves into the next', () => {
  const base = phase('ranged', 1)
  const attack: CombatInput = {
    ...base,
    target: { groups: [{ ...base.target.groups[0]!, models: 1, save: 7 }], feelNoPain: null },
    weapons: [{ ...base.weapons[0]!, count: 1, torrent: true, ap: 0 }],
  }
  const { results, failed } = calculateCombatSteps([attack, attack])
  expect(failed).toBeUndefined()
  expect(results.map((result) => result.damage.map((chance) => Number(chance.toFixed(12))))).toEqual([
    [0.5, 0.5, 0],
    [0.25, 0.5, 0.25],
  ])
  expect(results[1]!.wipe).toBeCloseTo(0.25, 12)

  const refused = calculateCombatSteps([attack, { ...attack, options: { ...attack.options, commandReroll: 'damage' } }])
  expect(refused.results.map((result) => result.damage.map((chance) => Number(chance.toFixed(12))))).toEqual([[0.5, 0.5, 0]])
  expect(refused.failed).toMatchObject({ phase: 1, error: expect.stringContaining('Command Re-roll on a damage roll') })
})

it('does not combine a single phase', () => {
  expect(resolveCombatRequest({ ranged: phase('ranged'), melee: null })).not.toHaveProperty('combined')
})

describe('the hit roll a weapon needs', () => {
  const weapon = phase('ranged').weapons[0]!
  const options = phase('ranged').options

  it('is one worse with a penalty on the weapon', () => {
    expect(hitRollNeeded({ ...weapon, hitModifier: -1 }, options)).toBe(4)
  })

  it('cancels a penalty against a bonus', () => {
    expect(hitRollNeeded({ ...weapon, hitModifier: -1 }, { ...options, hitModifier: 1 })).toBe(3)
  })

  it('stays on a 6 because an unmodified 6 always hits', () => {
    expect(hitRollNeeded({ ...weapon, skill: 6, hitModifier: -1 }, options)).toBe(6)
  })

  it('ignores a penalty on a psychic weapon', () => {
    expect(hitRollNeeded({ ...weapon, psychic: true, hitModifier: -1 }, options)).toBe(3)
  })

  it('is nothing for a weapon that never rolls to hit', () => {
    expect(hitRollNeeded({ ...weapon, torrent: true, hitModifier: -1 }, options)).toBeNull()
  })

  it('takes Plunging Fire off the BS, but not for Indirect Fire', () => {
    const plunging = { ...options, plungingFire: true }
    expect(hitRollNeeded(weapon, plunging)).toBe(2)
    expect(hitRollNeeded({ ...weapon, indirectFire: true, skill: 5 }, { ...plunging, indirectFire: 'spotted' })).toBe(6)
  })

  it('offsets every BS modifier before keeping it between 2+ and 6+', () => {
    const covered = { ...options, cover: true }
    const steady = { ...weapon, skill: 2 }
    expect(hitRollNeeded(steady, { ...covered, plungingFire: true })).toBe(2)
    expect(hitRollNeeded(adjustCombatWeapon(steady, { skill: 1 }), covered)).toBe(2)
    const poor = adjustCombatWeapon({ ...weapon, skill: 6 }, { skill: -1 })
    expect([hitRollNeeded(poor, options), hitRollNeeded(poor, { ...options, plungingFire: true })]).toEqual([6, 6])
  })
})

describe('Fire Overwatch and Plunging Fire in a matchup', () => {
  const values = (entries: Record<string, string>) => Object.entries(entries).map(([name, value]) => ({ name, value }))
  const armed = (keywords: string[], snapShooting?: number): CombatantSnapshot => ({
    sheet: datasheetFixture({
      keywords,
      profiles: [
        { id: 'model', name: 'Unit', type: 'Unit', values: values({ T: '4', Sv: '3+', W: '2' }) },
        {
          id: 'gun',
          name: 'Gun',
          type: 'Ranged Weapons',
          count: 1,
          values: values({ Range: '36"', A: '2', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Heavy' }),
        },
        {
          id: 'carbine',
          name: 'Carbine',
          type: 'Ranged Weapons',
          count: 1,
          values: values({ Range: '24"', A: '2', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Assault' }),
        },
      ],
    }),
    models: 1,
    carriers: [
      {
        name: 'Unit',
        models: 1,
        weapons: [
          { name: 'Gun', count: 1, profileIds: ['gun'] },
          { name: 'Carbine', count: 1, profileIds: ['carbine'] },
        ],
      },
    ],
    ...(snapShooting
      ? { rules: [{ name: 'Fire Overwatch', effects: [{ role: 'attacker', phases: ['ranged'], options: { snapShooting } }] }] }
      : {}),
  })
  const target = armed(['Infantry'])
  const adjusted = {
    ranged: { plungingFire: true, cover: true, hitModifier: 1, lethal: false },
    weapons: { ranged: { skill: 1, sustained: 1 } },
  }
  const matchup = (attacker: CombatantSnapshot, defender = target, preferences = {}) =>
    combatMatchup(attacker, defender, { preferences, excluded: noExclusions(), allocation: [] })

  it('gives no Plunging Fire where either unit is an AIRCRAFT unit', () => {
    const plunging = (attacker: string[], defender: string[]) =>
      matchup(armed(attacker), armed(defender)).options('ranged', adjusted).plungingFire
    expect([
      plunging(['Vehicle'], ['Infantry']),
      plunging(['Vehicle', 'Aircraft'], ['Infantry']),
      plunging(['Infantry'], ['Aircraft']),
    ]).toEqual([true, undefined, undefined])
  })

  it('names every modifier Fire Overwatch leaves without effect, Plunging Fire among them', () => {
    const { scenario } = matchup(armed(['Infantry'], 5))
    expect(scenario('ranged', adjusted)).toEqual(scenario('ranged', {}))
    const reason = expect.stringContaining('Fire Overwatch hits on its own unmodified roll')
    expect(ignoredAdjustments({ ...adjusted, ranged: { ...adjusted.ranged, commandReroll: 'hit' } }, scenario)).toEqual([
      { modifier: 'ranged.plungingFire', value: true, reason },
      { modifier: 'ranged.cover', value: true, reason },
      { modifier: 'ranged.hitModifier', value: 1, reason },
      { modifier: 'ranged.commandReroll', value: 'hit', reason },
      { modifier: 'weapons.ranged.skill', value: 1, reason },
      { modifier: 'weapons.ranged.sustained', value: 1, reason },
    ])
  })

  it('names a manual BS step past 2+ as doing nothing unless Cover takes it up', () => {
    const { scenario } = matchup(armed(['Infantry']))
    const ignored = (cover: boolean) =>
      ignoredAdjustments({ ranged: { cover }, weapons: { all: { skill: 1 }, ranged: { skill: 1 } } }, scenario).map(
        ({ modifier }) => modifier,
      )
    expect([ignored(false), ignored(true)]).toEqual([['weapons.all.skill', 'weapons.ranged.skill'], []])
  })

  it('fires every weapon in Fire Overwatch, whatever shooting type the unit was left on', () => {
    const fired = (attacker: CombatantSnapshot) =>
      matchup(attacker, target, { [SHOOTING_TYPE_KEY]: 'assault' }).scenario('ranged', {})!.weapons.length
    expect([fired(armed(['Infantry'])), fired(armed(['Infantry'], 6))]).toEqual([1, 2])
  })
})

describe("a datasheet's order of weapons", () => {
  const values = (entries: Record<string, string>) => Object.entries(entries).map(([name, value]) => ({ name, value }))
  const weapon = (id: string, name: string, damage: string) => ({
    id,
    name,
    type: 'Ranged Weapons',
    count: 1,
    values: values({ A: '1', BS: '2+', S: '8', AP: '0', D: damage }),
  })
  const unit = (profiles: Datasheet['profiles'], weapons: CombatantSnapshot['carriers'][number]['weapons']): CombatantSnapshot => ({
    sheet: datasheetFixture({
      keywords: ['Infantry'],
      profiles: [{ id: 'model', name: 'Unit', type: 'Unit', values: values({ T: '4', Sv: '3+', W: '2' }) }, ...profiles],
    }),
    models: 1,
    carriers: [{ name: 'Unit', models: 1, weapons }],
  })
  // Two three-wound models with no save: the 3-damage shot first leaves the 1-damage shot the second model, while the
  // other way round the 3-damage shot loses a wound on the first.
  const light = weapon('a', 'Light gun', '1')
  const heavy = weapon('b', 'Heavy gun', '3')
  const guns = (profiles: Datasheet['profiles']) =>
    unit(
      profiles,
      profiles.map((profile) => ({ name: profile.name, count: 1, profileIds: [profile.id] })),
    )
  const target: CombatantSnapshot = {
    sheet: datasheetFixture({
      id: 'target',
      keywords: ['Infantry'],
      profiles: [{ id: 'target', name: 'Target', type: 'Unit', values: values({ T: '4', Sv: '7+', W: '3' }) }],
    }),
    models: 2,
    carriers: [],
  }
  const choices = { preferences: {}, excluded: noExclusions(), allocation: [] }
  const shooting = async (attacker: CombatantSnapshot) => {
    const preferences = await strongestWeaponPreferences(attacker, target, choices, {}, async (requests) =>
      requests.map((request) => resolveCombatRequest(request)),
    )
    return resolveCombatRequest(combatMatchup(attacker, target, { ...choices, preferences }).request({})).ranged?.result
  }

  it('never changes a fight, which attacks in the order that does most', async () => {
    const listed = await shooting(guns([light, heavy]))
    const reversed = await shooting(guns([heavy, light]))
    const unsearched = resolveCombatRequest(combatMatchup(guns([light, heavy]), target, choices).request({})).ranged?.result
    expect(reversed).toEqual(listed)
    expect(listed!.meanDamage).toBeGreaterThan(unsearched!.meanDamage)
  })

  it('attacks one model in the order that does most past it, whichever the unit lists first', async () => {
    // Every order destroys one three-wound model alike, so only the uncapped figures, read as if more models stood behind
    // it, tell them apart: the 3-damage shot first wastes nothing, while after the 1-damage shot it loses a wound.
    const one: CombatantSnapshot = { ...target, models: 1 }
    const uncapped = (attacker: CombatantSnapshot, preferences: Record<string, string>) =>
      resolveCombatRequest(combatMatchup(attacker, one, { ...choices, preferences }).request({})).ranged?.result?.uncappedDamage
    const searched = async (attacker: CombatantSnapshot) =>
      uncapped(
        attacker,
        await strongestWeaponPreferences(attacker, one, choices, {}, async (requests) =>
          requests.map((request) => resolveCombatRequest(request)),
        ),
      )
    const attacker = guns([light, heavy])
    const ranged = sequenceKey('ranged')
    const inOrder = (order: string[]) => uncapped(attacker, { [ranged]: sequencePreference(order) })!
    const lightFirst = inOrder(['a', 'b'])
    const heavyFirst = inOrder(['b', 'a'])
    expect(heavyFirst).toBeGreaterThan(lightFirst)
    expect(await searched(attacker)).toBeCloseTo(heavyFirst, 9)
    expect(await searched(guns([heavy, light]))).toBeCloseTo(heavyFirst, 9)
  })

  it('never changes a fight of four or more weapons, whose order is placed a weapon at a time', async () => {
    const gun = (id: string, characteristics: Record<string, string>) => ({ ...weapon(id, id, '1'), values: values(characteristics) })
    // Against five three-wound models with no save, placing these one at a time from the order the unit lists them in
    // settled on fewer kills when they were listed the other way round.
    const profiles = [
      gun('a', { A: '2', BS: '3+', S: '6', AP: '-2', D: '2' }),
      gun('b', { A: '4', BS: '4+', S: '8', AP: '0', D: '1' }),
      gun('c', { A: '2', BS: '4+', S: '6', AP: '-3', D: '1' }),
      gun('d', { A: '3', BS: '3+', S: '4', AP: '-2', D: '1' }),
    ]
    const five: CombatantSnapshot = { ...target, models: 5 }
    const read = async (listed: Datasheet['profiles']) => {
      const attacker = guns(listed)
      const preferences = await strongestWeaponPreferences(attacker, five, choices, {}, async (requests) =>
        requests.map((request) => resolveCombatRequest(request)),
      )
      const result = resolveCombatRequest(combatMatchup(attacker, five, { ...choices, preferences }).request({})).ranged?.result
      return [result!.wipe, result!.meanKills, result!.meanDamage]
    }
    const listed = await read(profiles)
    const reversed = await read(profiles.toReversed())
    for (const [at, value] of listed.entries()) expect(reversed[at]).toBeCloseTo(value, 9)
  })

  const mode = (id: string, attacks: string, damage: string) => ({
    ...weapon(id, id, damage),
    values: values({ A: attacks, BS: '2+', S: '8', AP: '0', D: damage }),
  })
  // One two-wound model: any 2-damage wound destroys it, a 1-damage wound only with another. With the other launcher at
  // its first mode, the beta launcher does most with two 1-damage shots, yet with the alpha's two 2-damage shots its
  // single 2-damage shot does more.
  const launchers = {
    alpha: { name: 'Alpha', modes: [mode('alpha single', '1', '1'), mode('alpha twin', '2', '2')] },
    beta: { name: 'Beta', modes: [mode('beta heavy', '1', '2'), mode('beta twin', '2', '1')] },
  }
  const squad = (carriers: { name: string; modes: Datasheet['profiles'] }[]): CombatantSnapshot => ({
    ...unit(
      carriers.flatMap(({ modes }) => modes),
      [],
    ),
    models: carriers.length,
    carriers: carriers.map(({ name, modes }) => ({
      name,
      models: 1,
      weapons: [{ name: `${name} launcher`, count: 1, profileIds: modes.map(({ id }) => id) }],
    })),
  })
  const twoWounds: CombatantSnapshot = {
    ...target,
    sheet: { ...target.sheet, profiles: [{ id: 'target', name: 'Target', type: 'Unit', values: values({ T: '4', Sv: '7+', W: '2' }) }] },
    models: 1,
  }

  it('settles choices that interact the same whichever carrier the unit lists first', async () => {
    const destroys = async (attacker: CombatantSnapshot) => {
      const preferences = await strongestWeaponPreferences(attacker, twoWounds, choices, {}, async (requests) =>
        requests.map((request) => resolveCombatRequest(request)),
      )
      return resolveCombatRequest(combatMatchup(attacker, twoWounds, { ...choices, preferences }).request({})).ranged?.result?.wipe
    }
    const best = 1 - (1 - (5 / 6) ** 2) ** 3
    expect(await destroys(squad([launchers.alpha, launchers.beta]))).toBeCloseTo(best, 9)
    expect(await destroys(squad([launchers.beta, launchers.alpha]))).toBeCloseTo(best, 9)
  })

  it('settles up to 16 combinations of choices together, and more one at a time', async () => {
    // Two identical modes that wound the target only on a 6, so they barely move what the launchers do.
    const sidearm = (name: string) => ({
      name,
      modes: ['a', 'b'].map((at) => ({
        ...weapon(`${name} ${at}`, `${name} ${at}`, '1'),
        values: values({ A: '1', BS: '2+', S: '1', AP: '0', D: '1' }),
      })),
    })
    const search = async (attacker: CombatantSnapshot) => {
      let scenarios = 0
      const preferences = await strongestWeaponPreferences(attacker, twoWounds, choices, {}, async (requests) => {
        scenarios += requests.length
        return requests.map((request) => resolveCombatRequest(request))
      })
      const picked = combatMatchup(attacker, twoWounds, { ...choices, preferences }).plans.ranged?.active.map(({ profile }) => profile.id)
      return { picked, scenarios }
    }
    // Four two-mode weapons make 16 combinations, every one scored, so the beta launcher listed first still keeps the
    // heavy mode that does most beside the alpha's twin shots.
    const sixteen = await search(squad([launchers.beta, launchers.alpha, sidearm('Left'), sidearm('Right')]))
    expect(sixteen.picked).toEqual(expect.arrayContaining(['beta heavy', 'alpha twin']))
    // A fifth makes 32, settled one choice at a time: scoring every combination would ask for at least 32 scenarios.
    const thirtyTwo = await search(squad([launchers.beta, launchers.alpha, sidearm('Left'), sidearm('Right'), sidearm('Rear')]))
    expect(thirtyTwo.picked).toHaveLength(5)
    expect(thirtyTwo.scenarios).toBeLessThan(32)
  })

  const fired = (profiles: Datasheet['profiles'], keywords: string[] = []) =>
    combatAttacks(
      unit(profiles, [{ name: 'Launcher', count: 1, profileIds: profiles.map(({ id }) => id) }]),
      { keywords, rules: [] },
      {},
      noExclusions(),
    ).ranged.plan.active.map(({ profile }) => profile.id)

  it("fires a weapon's first mode until one is picked, whatever its profiles' IDs and names", () => {
    // A unit's catalogue and VS Data builds list its modes alike, under IDs and names that sort them apart.
    const catalogue = [weapon('b2', 'Launcher - krak', '3'), weapon('a1', 'Launcher - frag', '1')]
    const vsData = [weapon('launcher.krak', 'Launcher – Krak', '3'), weapon('launcher.frag', 'Launcher – Frag', '1')]
    expect([fired(catalogue), fired(vsData)]).toEqual([['b2'], ['launcher.krak']])
  })

  it('fires a Hunter mode at a target it names, though another mode comes first', () => {
    const modes = [weapon('plain', 'Launcher', '1'), weapon('hunter', 'Launcher HUNTER:Vehicle', '3')]
    expect([fired(modes, ['Vehicle']), fired(modes, ['Infantry'])]).toEqual([['hunter'], ['plain']])
  })

  it("fights with the mode that does most, though another weapon is the carrier's first", async () => {
    const melee = (id: string, name: string, damage: string) => ({
      ...weapon(id, name, damage),
      type: 'Melee Weapons',
      values: values({ A: '1', WS: '2+', S: '8', AP: '0', D: damage }),
    })
    // The axe is the carrier's first, so no model fights with the hammer and it shows no choice of mode: the weapon
    // choice offers only its blunt mode, which does less than the axe.
    const fighter = unit(
      [melee('axe', 'Axe', '2'), melee('blunt', 'Hammer - blunt', '1'), melee('smash', 'Hammer - smash', '3')],
      [
        { name: 'Axe', count: 1, profileIds: ['axe'] },
        { name: 'Hammer', count: 1, profileIds: ['blunt', 'smash'] },
      ],
    )
    const fought = async (attacker: CombatantSnapshot) => {
      const preferences = await strongestWeaponPreferences(attacker, target, choices, {}, async (requests) =>
        requests.map((request) => resolveCombatRequest(request)),
      )
      return combatMatchup(attacker, target, { ...choices, preferences }).plans.melee?.active.map(({ profile }) => profile.id)
    }
    // Attached to a leader, the fighter's choices carry its member's prefix and still link the mode to the weapon.
    const leader = unit([melee('fist', 'Fist', '1')], [{ name: 'Fist', count: 1, profileIds: ['fist'] }])
    expect(await fought(fighter)).toEqual(['smash'])
    expect(await fought({ ...leader, companions: [fighter] })).toEqual(['fist', 'smash'])
  })

  it('splits the weapons two models share when one each does most', async () => {
    const melee = (id: string, skill: string, damage: string) => ({
      ...weapon(id, id, damage),
      type: 'Melee Weapons',
      count: 2,
      values: values({ A: '1', WS: skill, S: '8', AP: '0', D: damage }),
    })
    // One three-wound model: only the sure 1-damage blow and the unsure 2-damage blow together destroy it.
    const pair: CombatantSnapshot = {
      ...unit([melee('sure', '2+', '1'), melee('heavy', '4+', '2')], []),
      models: 2,
      carriers: [0, 1].map(() => ({
        name: 'Unit',
        models: 1,
        weapons: [
          { name: 'sure', count: 1, profileIds: ['sure'] },
          { name: 'heavy', count: 1, profileIds: ['heavy'] },
        ],
      })),
    }
    const lone: CombatantSnapshot = {
      ...target,
      sheet: { ...target.sheet, profiles: [{ id: 'target', name: 'Target', type: 'Unit', values: values({ T: '4', Sv: '7+', W: '3' }) }] },
      models: 1,
    }
    const preferences = await strongestWeaponPreferences(pair, lone, choices, {}, async (requests) =>
      requests.map((request) => resolveCombatRequest(request)),
    )
    const wipe = resolveCombatRequest(combatMatchup(pair, lone, { ...choices, preferences }).request({})).melee?.result?.wipe
    expect(wipe).toBeCloseTo((25 / 36) * (15 / 36), 9)
  })
})

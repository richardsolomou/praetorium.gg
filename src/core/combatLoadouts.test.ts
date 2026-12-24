import { describe, expect, it } from 'vitest'
import type { Datasheet } from './datasheet'
import type { CombatResult } from './combat'
import type { CombatCarrier } from './combatLoadout'
import { calculateCombatSequence, DEFAULT_COMBAT_OPTIONS } from './combat'
import { combatAttackInput, combatAttacks } from './combatScenario'
import {
  compareLoadouts,
  compareOrders,
  compareOutcomes,
  estimateKey,
  loadoutMemo,
  loadoutOdds,
  loadoutProfileOdds,
  loadoutSheet,
  optionEstimates,
  optimizeLoadout,
  namespaceLoadoutSpace,
  type LoadoutScore,
  type LoadoutScoring,
  type LoadoutCandidates,
} from './combatLoadouts'
import { datasheetFixture } from './datasheet.fixtures'

const result = (wipe: number, meanKills = 0, meanDamage = 0): CombatResult => ({ kills: [], damage: [], wipe, meanKills, meanDamage })
const squad = (weapons: Record<string, number>, models = 5): CombatCarrier[] => [
  { name: 'Trooper', models, weapons: Object.entries(weapons).map(([name, count]) => ({ name, count })) },
]

describe('optimization phase', () => {
  const weapon = (name: string, phase: 'ranged' | 'melee', attacks: string): Datasheet['profiles'][number] => ({
    id: name,
    name,
    type: phase === 'ranged' ? 'Ranged Weapons' : 'Melee Weapons',
    count: 1,
    values: Object.entries({ A: attacks, [phase === 'ranged' ? 'BS' : 'WS']: '2+', S: '8', AP: '-3', D: '1', Keywords: '-' }).map(
      ([characteristic, value]) => ({ name: characteristic, value }),
    ),
  })
  const candidate = (entryId: string, ranged: string, melee: string) => ({
    members: [
      {
        pickIndex: 0,
        pick: { entryId },
        models: 1,
        rules: [],
        carriers: squad({ Gun: 1, Blade: 1 }, 1),
        sheet: datasheetFixture({
          name: 'Walker',
          profiles: [weapon('Gun', 'ranged', ranged), weapon('Blade', 'melee', melee)],
        }),
      },
    ],
  })
  const space: LoadoutCandidates = { candidates: [candidate('melee', '1', '8'), candidate('ranged', '4', '1')] }
  const setup = {
    target: { groups: [{ models: 20, toughness: 4, save: 3, invulnerable: null, wounds: 1 }], feelNoPain: null },
    options: DEFAULT_COMBAT_OPTIONS,
    adjustment: {},
  }
  const scoring: LoadoutScoring = {
    sheet: space.candidates[0]!.members[0]!.sheet,
    models: 1,
    rules: [],
    opponent: { keywords: [], rules: [] },
    preferences: {},
    excluded: { ranged: [], melee: [] },
    phases: { ranged: setup, melee: setup },
  }
  it('ranks both phases together by default', () => {
    expect(optimizeLoadout(space, scoring).best?.picks[0]?.pick.entryId).toBe('melee')
  })
  it('chooses the better ranged loadout despite its weaker combined attack', () => {
    expect(optimizeLoadout(space, scoring, 'ranged').best?.picks[0]?.pick.entryId).toBe('ranged')
  })
  it('chooses the better melee loadout despite its weaker ranged attack', () => {
    expect(
      optimizeLoadout({ candidates: [candidate('ranged', '8', '1'), candidate('melee', '1', '4')] }, scoring, 'melee').best?.picks[0]?.pick
        .entryId,
    ).toBe('melee')
  })
  it('returns only the selected phase’s damage', () => {
    expect(optimizeLoadout(space, scoring, 'ranged').best?.result.meanDamage).toBeCloseTo(4 * (5 / 6) ** 3, 10)
  })
  it('reports the uncapped kills of the best loadout, which the search ranks without', () => {
    const one = { ...setup, target: { ...setup.target, groups: [{ ...setup.target.groups[0]!, models: 1 }] } }
    const best = optimizeLoadout(space, { ...scoring, phases: { ranged: one, melee: one } }, 'ranged').best
    expect(best?.result.uncappedKills).toBeCloseTo(4 * (5 / 6) ** 3, 10)
  })
  it('picks the same loadout whether its rivals are scored together or apart', () => {
    const shooter = (entryId: string, guns: [id: string, damage: string, skill: string, ap?: string][]) => ({
      members: [
        {
          pickIndex: 0,
          pick: { entryId },
          models: 1,
          rules: [],
          carriers: squad(Object.fromEntries(guns.map(([id]) => [id, 1])), 1),
          sheet: datasheetFixture({
            name: 'Walker',
            profiles: guns.map(([id, damage, skill, ap = '0']) => ({
              id,
              name: id,
              type: 'Ranged Weapons',
              count: 1,
              values: Object.entries({ A: '1', BS: skill, S: '8', AP: ap, D: damage }).map(([name, value]) => ({ name, value })),
            })),
          }),
        },
      ],
    })
    // Against two three-wound models, the ordered loadout's 3-damage shot wastes a wound when it follows the 1-damage
    // shot, as it does in the order of their characteristics the search ranks by, but not before it, as reported; the
    // steady one's 3-damage shot comes first in that order too, by its AP, which the saveless target ignores, so that is
    // its best order. So it reports more damage than the steady one, yet ranks below it.
    const ordered = shooter('ordered', [
      ['a-light', '1', '2+'],
      ['b-heavy', '3', '2+'],
    ])
    const steady = shooter('steady', [
      ['a-heavy', '3', '2+', '-1'],
      ['b-light', '1', '4+'],
    ])
    const two = { ...setup, target: { ...setup.target, groups: [{ ...setup.target.groups[0]!, models: 2, save: 7, wounds: 3 }] } }
    const options = { ...scoring, phases: { ranged: two, melee: null } }
    const [first, second] = [ordered, steady].map((one) => optimizeLoadout({ candidates: [one] }, options, 'ranged').best)
    expect(first!.result.meanDamage).toBeGreaterThan(second!.result.meanDamage)
    const apart = compareLoadouts(first!, second!) >= 0 ? first : second
    expect(apart?.picks[0]?.pick.entryId).toBe(
      optimizeLoadout({ candidates: [ordered, steady] }, options, 'ranged').best?.picks[0]?.pick.entryId,
    )
    // The simulator's own result for the current loadout carries no ranking, so it compares by what is fielded.
    expect(compareLoadouts(first!, { ...second!, ranking: undefined })).toBeGreaterThan(0)
  })
  it('finds what trying every weapon mode afresh finds, with a leader and what earlier loadouts worked out', () => {
    const mode = (
      piece: string,
      name: string,
      phase: 'ranged' | 'melee',
      values: Record<string, string>,
    ): Datasheet['profiles'][number] => ({
      id: `${piece}-${name}`,
      name: `➤ ${piece} - ${name}`,
      type: phase === 'ranged' ? 'Ranged Weapons' : 'Melee Weapons',
      count: 1,
      values: Object.entries({ A: '2', [phase === 'ranged' ? 'BS' : 'WS']: '3+', S: '5', AP: '-1', D: '1', Keywords: '-', ...values }).map(
        ([characteristic, value]) => ({ name: characteristic, value }),
      ),
    })
    const member = (name: string, attacks: string) => {
      const profiles = [
        mode('Gun', 'spread', 'ranged', { A: attacks }),
        mode('Gun', 'focused', 'ranged', { AP: '-3', D: '2' }),
        mode('Cannon', 'frag', 'ranged', { A: 'D6', S: '4' }),
        mode('Cannon', 'krak', 'ranged', { A: '1', S: '9', D: 'D6' }),
        mode('Blade', 'sweep', 'melee', { A: '6' }),
        mode('Blade', 'strike', 'melee', { D: '3' }),
      ]
      return { sheet: datasheetFixture({ name, profiles }), carriers: squad({ Gun: 1, Cannon: 1, Blade: 1 }, 1), models: 1, rules: [] }
    }
    const loadout = (entryId: string, attacks: string) => ({
      members: [
        { pickIndex: 0, pick: { entryId }, ...member('Squad', attacks) },
        { pickIndex: 1, pick: { entryId: 'leader' }, ...member('Leader', '3') },
      ],
    })
    const candidates = [loadout('first', '4'), loadout('second', '5'), loadout('third', '4')]
    const tough = { ...setup, target: { ...setup.target, groups: [{ ...setup.target.groups[0]!, models: 6, wounds: 3 }] } }
    const options = { ...scoring, phases: { ranged: tough, melee: tough } }
    const afresh = (tried: (typeof candidates)[number]) => {
      const [unit, leader] = tried.members
      const attacker = { ...unit!, companions: [leader!] }
      const attacks = (preferences: Record<string, string>) => combatAttacks(attacker, scoring.opponent, preferences, scoring.excluded)
      const found: { preferences: Record<string, string>; outcome: CombatResult }[] = []
      const walk = (preferences: Record<string, string>) => {
        const { ranged, melee } = attacks(preferences)
        const open = [...ranged.plan.choices, ...melee.plan.choices].find(({ key }) => !(key in preferences))
        if (open) return open.options.forEach(({ value }) => walk({ ...preferences, [open.key]: value }))
        const inputs = [ranged, melee].map((attack) => combatAttackInput(attack, tough.target, tough.options, {})!)
        found.push({ preferences, outcome: calculateCombatSequence(inputs, undefined, [], { uncapped: false }) })
      }
      walk({})
      expect(found.length).toBeGreaterThan(16)
      return found.reduce((best, one) => (compareOutcomes(one.outcome, best.outcome) > 0 ? one : best))
    }
    const memo = loadoutMemo()
    for (const tried of candidates) {
      const { preferences, outcome } = afresh(tried)
      const best = optimizeLoadout({ candidates: [tried] }, options, 'combined', undefined, memo).best!
      expect(best.preferences).toEqual(preferences)
      expect(best.ranking).toEqual({ wipe: outcome.wipe, meanKills: outcome.meanKills, meanDamage: outcome.meanDamage })
      expect(best).toEqual(optimizeLoadout({ candidates: [tried] }, options).best)
    }
  })
  it('keeps the shooting type the player chose', () => {
    const gun = weapon('Gun', 'ranged', '8')
    const pistol = {
      ...weapon('Sidearm', 'ranged', '1'),
      values: [...weapon('Sidearm', 'ranged', '1').values.slice(0, -1), { name: 'Keywords', value: 'Pistol' }],
    }
    const member = {
      ...candidate('engaged', '1', '1').members[0]!,
      carriers: squad({ Gun: 1, Sidearm: 1 }, 1),
      sheet: datasheetFixture({ name: 'Trooper', profiles: [gun, pistol] }),
    }
    const preferences = { 'ranged:shooting-type': 'close-quarters' }
    expect(
      optimizeLoadout({ candidates: [{ members: [member] }] }, { ...scoring, preferences }, 'ranged').best?.preferences[
        'ranged:shooting-type'
      ],
    ).toBe('close-quarters')
  })
  it('scores ranged loadouts when melee is unsupported', () => {
    expect(
      optimizeLoadout({ candidates: [candidate('ranged', '4', '?')] }, { ...scoring, phases: { ranged: setup, melee: null } }, 'ranged')
        .best?.picks[0]?.pick.entryId,
    ).toBe('ranged')
  })
  it('scores melee loadouts when ranged is unsupported', () => {
    expect(
      optimizeLoadout({ candidates: [candidate('melee', '?', '4')] }, { ...scoring, phases: { ranged: null, melee: setup } }, 'melee').best
        ?.picks[0]?.pick.entryId,
    ).toBe('melee')
  })
  it('does not apply combined-sequence restrictions to one phase', () => {
    expect(optimizeLoadout(space, { ...scoring, sequenceError: 'Shared defence can expire.' }, 'ranged').best?.picks[0]?.pick.entryId).toBe(
      'ranged',
    )
  })
  it('leaves out an unsupported loadout and keeps the best supported one', () => {
    expect(
      optimizeLoadout({ candidates: [candidate('unsupported', '?', '4'), candidate('ranged', '4', '1')] }, scoring, 'ranged'),
    ).toMatchObject({
      best: { picks: [{ pick: { entryId: 'ranged' } }] },
      skipped: 1,
    })
  })
  it('still refuses unsupported weapons in the selected phase', () => {
    expect(optimizeLoadout({ candidates: [candidate('ranged', '?', '4')] }, scoring, 'ranged').reason).toContain(
      'Optimization could not finish.',
    )
  })
})

describe('loadout datasheets', () => {
  it('namespaces defensive model identities alongside an attached member’s loadout', () => {
    expect(
      namespaceLoadoutSpace(
        { carriers: [{ name: 'Leader', models: 1, modelProfileIds: ['leader-model'], weapons: [] }], weapons: [], choices: [] },
        'attached:1:',
      ).carriers[0]?.modelProfileIds,
    ).toEqual(['attached:1:leader-model'])
  })
  const profile = (name: string): Datasheet['profiles'][number] => ({ id: name, name, type: 'Ranged Weapons', values: [] })
  const sheet = datasheetFixture({
    name: 'Squad',
    profiles: [{ id: 'unit', name: 'Squad', type: 'Unit', values: [] }],
  })
  it('counts each weapon profile from the models that carry it', () => {
    const counted = loadoutSheet(sheet, [profile('Boltgun'), profile('Plasma gun')], squad({ Boltgun: 4, 'Plasma gun': 1 }))
    expect(counted.profiles.map((entry) => [entry.name, entry.count])).toEqual([
      ['Squad', undefined],
      ['Boltgun', 4],
      ['Plasma gun', 1],
    ])
  })
  it("keeps profile variants the matchup's own datasheet tells apart", () => {
    const variants = {
      ...sheet,
      profiles: [...sheet.profiles, { ...profile('Blade'), id: 'trooper-blade' }, { ...profile('Blade'), id: 'leader-blade' }],
    }
    const carriers: CombatCarrier[] = [
      { name: 'Trooper', models: 4, weapons: [{ name: 'Blade', count: 4, profileIds: ['trooper-blade'] }] },
      { name: 'Leader', models: 1, weapons: [{ name: 'Blade', count: 1, profileIds: ['leader-blade'] }] },
    ]
    expect(
      loadoutSheet(variants, [{ ...profile('Blade'), id: 'trooper-blade' }], carriers).profiles.map((entry) => [entry.id, entry.count]),
    ).toEqual([
      ['unit', undefined],
      ['trooper-blade', 4],
      ['leader-blade', 1],
    ])
  })
  it('leaves out weapons nobody carries', () => {
    expect(
      loadoutSheet(sheet, [profile('Boltgun'), profile('Meltagun')], squad({ Boltgun: 5 })).profiles.map((entry) => entry.name),
    ).toEqual(['Squad', 'Boltgun'])
  })
})

describe('outcome order', () => {
  it('prefers the likelier wipe over more models destroyed', () => {
    expect(compareOutcomes(result(0.5, 1), result(0.4, 3))).toBeGreaterThan(0)
  })
  it('prefers more models destroyed when the wipe chance is equal', () => {
    expect(compareOutcomes(result(0, 2, 2), result(0, 1, 5))).toBeGreaterThan(0)
  })
  it('falls back to wounds when wipes and models are equal', () => {
    expect(compareOutcomes(result(0, 1, 3), result(0, 1, 2))).toBeGreaterThan(0)
  })
})

describe('attack order', () => {
  const order = (wipe: number, uncappedKills?: number, uncappedDamage?: number): CombatResult => ({
    ...result(wipe, 1, 2),
    ...(uncappedKills === undefined ? {} : { uncappedKills, uncappedDamage }),
  })
  it('breaks a tie on uncapped kills, then uncapped damage, after the attack itself', () => {
    expect(compareOrders(order(1, 3, 4), order(1, 2, 9))).toBeGreaterThan(0)
    expect(compareOrders(order(1, 2, 5), order(1, 2, 4))).toBeGreaterThan(0)
    expect(compareOrders(order(0.5, 1, 1), order(0.4, 9, 9))).toBeGreaterThan(0)
  })
  it('ranks an order whose uncapped means wiping the larger target hides above one showing them', () =>
    expect(compareOrders(order(1), order(1, 9, 9))).toBeGreaterThan(0))
  // A search keeps the first of tied orders, so a comparison that isn't transitive picks by the order it met them in.
  it('ranks any orders consistently, with means left out or apart by less than rounding', () => {
    const orders = [order(1, 2, 3), order(1), order(1, 2, 2), order(1, 2, 3 + 0.6e-9), order(1, 2, 3 + 1.2e-9)]
    const atLeast = (left: CombatResult, right: CombatResult) => compareOrders(left, right) >= 0
    const inconsistent = orders
      .flatMap((left) => orders.flatMap((middle) => orders.map((right) => [left, middle, right] as const)))
      .filter(([left, middle, right]) => atLeast(left, middle) && atLeast(middle, right) && !atLeast(left, right))
    expect(inconsistent).toEqual([])
  })
})

describe('option estimates', () => {
  const now = { ranged: result(0.2), melee: result(0.5) }
  const option = (entry: string, score: LoadoutScore, step: -1 | 0 | 1 = 0) => ({ group: 'pistol', entry, step, score })
  const pistol = [
    option('bolt', now),
    option('plasma', { ranged: result(0.4), melee: result(0.5) }),
    option('grip', { ranged: result(0.2), melee: result(0.5) }),
  ]
  const found = optionEstimates([pistol], now)
  it('estimates the option the unit already carries', () => {
    expect(found.get(estimateKey('pistol', 'bolt'))?.phases.ranged?.result.wipe).toBe(0.2)
  })
  it('marks the strongest option of a choice', () => {
    expect(found.get(estimateKey('pistol', 'plasma'))?.phases.ranged?.best).toBe(true)
  })
  it('leaves weaker options unmarked', () => {
    expect(found.get(estimateKey('pistol', 'grip'))?.phases.ranged?.best).toBe(false)
  })
  it('says nothing about a phase the choice does not change', () => {
    expect(found.get(estimateKey('pistol', 'plasma'))?.phases.melee).toBeUndefined()
  })
  it('marks the strongest option however small its lead', () => {
    const close = optionEstimates([[pistol[0]!, option('plasma', { ranged: result(0.201), melee: null })]], now)
    expect(close.get(estimateKey('pistol', 'plasma'))?.phases.ranged?.best).toBe(true)
  })
  it('marks the option the unit already carries when nothing beats it', () => {
    const weaker = optionEstimates([[pistol[0]!, option('grip', { ranged: result(0.1), melee: null })]], now)
    expect(weaker.get(estimateKey('pistol', 'bolt'))?.phases.ranged?.best).toBe(true)
  })
  it('compares options only within their own choice', () => {
    const other = { group: 'sword', entry: 'axe', step: 0 as const, score: { ranged: result(0.9), melee: null } }
    const apart = optionEstimates([pistol, [{ ...other, entry: 'blade', score: now }, other]], now)
    expect(apart.get(estimateKey('pistol', 'plasma'))?.phases.ranged?.best).toBe(true)
  })
  it('describes a squad option as one more model', () => {
    const step = optionEstimates([[option('bolt', now), option('plasma', { ranged: result(0.3), melee: null }, 1)]], now)
    expect(step.get(estimateKey('pistol', 'plasma'))?.step).toBe(1)
  })
})

describe('weapon profile odds', () => {
  const weapon = (id: string, carried?: number): Datasheet['profiles'][number] => ({
    id,
    name: id,
    type: 'Ranged Weapons',
    ...(carried ? { count: carried } : {}),
    values: Object.entries({ A: '2', BS: '3+', S: '4', AP: '-1', D: '1', Keywords: '-' }).map(([name, value]) => ({ name, value })),
  })
  const attacker = datasheetFixture({
    name: 'Squad',
    profiles: [weapon('Boltgun', 5)],
  })
  const target = { groups: [{ models: 10, toughness: 4, save: 3, invulnerable: null, wounds: 1 }], feelNoPain: null }
  const odds = loadoutProfileOdds(
    { carriers: squad({ Boltgun: 5 }), choices: [], weapons: [weapon('Boltgun'), weapon('Plasma gun')] },
    {
      sheet: attacker,
      models: 5,
      rules: [],
      opponent: { keywords: [], rules: [] },
      preferences: {},
      excluded: { ranged: [], melee: [] },
      phases: { ranged: { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} }, melee: null },
    },
  )
  it('leaves out weapons the chosen shooting type cannot fire', () => {
    const sidearm = {
      ...weapon('Sidearm', 5),
      values: [...weapon('Sidearm', 5).values.slice(0, -1), { name: 'Keywords', value: 'Pistol' }],
    }
    const engaged = loadoutProfileOdds(
      { carriers: squad({ Boltgun: 5, Sidearm: 5 }), choices: [], weapons: [weapon('Boltgun'), sidearm] },
      {
        sheet: datasheetFixture({ name: 'Squad', profiles: [weapon('Boltgun', 5), sidearm] }),
        models: 5,
        rules: [],
        opponent: { keywords: [], rules: [] },
        preferences: { 'ranged:shooting-type': 'close-quarters' },
        excluded: { ranged: [], melee: [] },
        phases: { ranged: { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} }, melee: null },
      },
    )
    expect([...engaged.keys()]).toEqual(['Sidearm'])
  })
  it('resolves a carried weapon at the count the unit carries', () => {
    expect(odds.get('Boltgun')?.result.meanDamage).toBeCloseTo(5 * 2 * (4 / 6) * (3 / 6) * (3 / 6), 10)
  })
  it("marks the strongest of one weapon's profiles", () => {
    const mode = (id: string, strength: string): Datasheet['profiles'][number] => ({
      id,
      name: `➤ Launcher - ${id}`,
      type: 'Ranged Weapons',
      count: 1,
      values: Object.entries({ A: '1', BS: '3+', S: strength, AP: '0', D: '1', Keywords: '-' }).map(([name, value]) => ({ name, value })),
    })
    const modes = loadoutProfileOdds(
      { carriers: [], choices: [], weapons: [] },
      {
        sheet: { ...attacker, profiles: [mode('Frag', '3'), mode('Krak', '8')] },
        models: 1,
        rules: [],
        opponent: { keywords: [], rules: [] },
        preferences: {},
        excluded: { ranged: [], melee: [] },
        phases: { ranged: { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} }, melee: null },
      },
    )
    expect([modes.get('Frag')?.best, modes.get('Krak')?.best]).toEqual([false, true])
  })
  it('names the models that carry a weapon', () => {
    expect(odds.get('Boltgun')?.models).toBe(5)
  })
  it('counts a model carrying two of one weapon once', () => {
    const twin = loadoutProfileOdds(
      { carriers: [{ name: 'Gunslinger', models: 1, weapons: [{ name: 'Boltgun', count: 2 }] }], choices: [], weapons: [] },
      {
        sheet: { ...attacker, profiles: [weapon('Boltgun', 2)] },
        models: 1,
        rules: [],
        opponent: { keywords: [], rules: [] },
        preferences: {},
        excluded: { ranged: [], melee: [] },
        phases: { ranged: { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} }, melee: null },
      },
    )
    expect(twin.get('Boltgun')?.models).toBe(1)
  })
  it('resolves a weapon the unit does not carry on one model', () => {
    expect(odds.get('Plasma gun')).toMatchObject({
      models: 1,
      result: { meanDamage: expect.closeTo(2 * (4 / 6) * (3 / 6) * (3 / 6), 10) },
    })
  })
})

describe('loadout odds', () => {
  const weapon = (id: string, carried?: number, ap = '-1'): Datasheet['profiles'][number] => ({
    id,
    name: id,
    type: 'Ranged Weapons',
    ...(carried ? { count: carried } : {}),
    values: Object.entries({ A: '2', BS: '3+', S: '4', AP: ap, D: '1', Keywords: '-' }).map(([name, value]) => ({ name, value })),
  })
  const sheet = datasheetFixture({
    name: 'Squad',
    profiles: [weapon('Boltgun', 5)],
  })
  const target = { groups: [{ models: 10, toughness: 4, save: 3, invulnerable: null, wounds: 1 }], feelNoPain: null }
  const setup = { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} }
  const scoring = {
    sheet,
    models: 5,
    rules: [],
    opponent: { keywords: [], rules: [] },
    preferences: {},
    excluded: { ranged: [], melee: [] },
    phases: { ranged: setup, melee: null },
  }
  const space = {
    carriers: squad({ Boltgun: 5 }),
    weapons: [weapon('Boltgun'), weapon('Plasma gun', undefined, '-3')],
    choices: [
      [
        { group: 'gun', entry: 'boltgun', step: 0 as const, carriers: squad({ Boltgun: 5 }) },
        { group: 'gun', entry: 'plasma', step: 1 as const, carriers: squad({ Boltgun: 4, 'Plasma gun': 1 }) },
      ],
    ],
  }
  const own = combatAttackInput(
    combatAttacks({ sheet, carriers: space.carriers, models: 5, rules: [] }, scoring.opponent, {}, scoring.excluded).ranged,
    target,
    DEFAULT_COMBAT_OPTIONS,
    {},
  )
  it("scores each option with its own carriers when the current loadout reproduces the matchup's attack", () => {
    expect(loadoutOdds(space, scoring, { ranged: own, melee: null }).estimates.get(estimateKey('gun', 'plasma'))?.phases.ranged?.best).toBe(
      true,
    )
  })
  it('estimates no option for an attack the current loadout does not reproduce', () => {
    expect(loadoutOdds(space, scoring, { ranged: null, melee: null }).estimates.size).toBe(0)
  })
  it('scores a leader’s alternative equipment with the unchanged squad’s attacks', () => {
    const prefix = 'attached:1:'
    const leaderSpace = namespaceLoadoutSpace(
      {
        carriers: squad({ Boltgun: 1 }, 1),
        weapons: [weapon('Boltgun'), weapon('Plasma gun', undefined, '-3')],
        choices: [
          [
            { group: 'gun', entry: 'boltgun', step: 0, carriers: squad({ Boltgun: 1 }, 1) },
            { group: 'gun', entry: 'plasma', step: 0, carriers: squad({ 'Plasma gun': 1 }, 1) },
          ],
        ],
      },
      prefix,
    )
    const companion = {
      sheet: { ...sheet, profiles: [{ ...weapon('Boltgun', 1), id: `${prefix}Boltgun` }] },
      models: 1,
      carriers: leaderSpace.carriers,
      rules: [],
    }
    const unit = {
      sheet: { ...sheet, profiles: [weapon('Boltgun', 1)] },
      models: 1,
      carriers: squad({ Boltgun: 1 }, 1),
      rules: [],
      companions: [companion],
    }
    const full = combatAttackInput(combatAttacks(unit, scoring.opponent, {}, scoring.excluded).ranged, target, DEFAULT_COMBAT_OPTIONS, {})
    const odds = loadoutOdds(leaderSpace, { ...scoring, ...unit, memberIndex: 1 }, { ranged: full, melee: null })
    expect(odds.estimates.get(estimateKey('gun', 'plasma'))?.phases.ranged).toMatchObject({
      best: true,
      result: { meanDamage: expect.closeTo(1 / 3 + 5 / 9, 12) },
    })
  })
  it('scores a leader’s weapon profile alone with its own model count', () => {
    const companion = { sheet: { ...sheet, profiles: [weapon('Boltgun', 1)] }, models: 1, carriers: squad({ Boltgun: 1 }, 1), rules: [] }
    const odds = loadoutProfileOdds({ ...space, carriers: companion.carriers }, { ...scoring, companions: [companion], memberIndex: 1 })
    expect(odds.get('Boltgun')).toMatchObject({ models: 1, result: { meanDamage: expect.closeTo(1 / 3, 12) } })
  })
  it('scales a leader’s change for every so many models by the whole unit it leads', () => {
    const tough = { ...target, groups: [{ ...target.groups[0]!, toughness: 6 }] }
    const powers = {
      name: 'Powers',
      effects: [
        {
          role: 'attacker' as const,
          phases: ['ranged' as const],
          characteristic: { kind: 'strength' as const, add: 1, per: { models: 5, in: ['unit' as const] } },
        },
      ],
    }
    const companion = {
      sheet: { ...sheet, profiles: [weapon('Boltgun', 1)] },
      models: 1,
      carriers: squad({ Boltgun: 1 }, 1),
      rules: [powers],
    }
    const odds = loadoutProfileOdds(
      { ...space, carriers: companion.carriers },
      { ...scoring, models: 10, companions: [companion], memberIndex: 1, phases: { ranged: { ...setup, target: tough }, melee: null } },
    )
    // Eleven models make the leader's Boltgun S6, wounding T6 on a 4+.
    expect(odds.get('Boltgun')?.result.meanDamage).toBeCloseTo(2 * (4 / 6) * (3 / 6) * (3 / 6), 12)
  })
  it('refuses optimization when a shared defensive source lifetime is unsupported', () => {
    expect(() => optimizeLoadout({ candidates: [] }, { ...scoring, sequenceError: 'Shared defence can expire.' })).toThrow(
      'Shared defence can expire.',
    )
  })
  it('refuses a loadout that changes inherited unit-wide attack options', () => {
    expect(
      optimizeLoadout(
        { candidates: [{ members: [{ pickIndex: 0, pick: { entryId: 'unit' }, sheet, models: 5, carriers: space.carriers, rules: [] }] }] },
        {
          ...scoring,
          rules: [{ name: 'Accuracy', effects: [{ role: 'attacker', phases: ['ranged'], options: { hitReroll: 'ones' } }] }],
        },
      ).reason,
    ).toBe('Some loadouts change unit-wide rules. Optimization could not finish.')
  })
  it('names the unsupported rule that stops an optimization', () => {
    expect(
      optimizeLoadout(
        {
          candidates: [
            { members: [{ pickIndex: 0, pick: { entryId: 'unit' }, sheet, models: 5, carriers: squad({ Boltgun: 4 }), rules: [] }] },
          ],
        },
        scoring,
      ).reason,
    ).toBe('Boltgun: equipped weapons could not be matched to their models. Optimization could not finish.')
  })
  it('refuses a loadout that changes the opponent’s calculated defences', () => {
    expect(
      optimizeLoadout(
        { candidates: [{ members: [{ pickIndex: 0, pick: { entryId: 'unit' }, sheet, models: 5, carriers: space.carriers, rules: [] }] }] },
        {
          ...scoring,
          rules: [{ name: 'Infection', effects: [{ role: 'attacker', phases: ['ranged'], targetToughness: -1 }] }],
        },
      ).reason,
    ).toBe('Some loadouts change unit-wide rules. Optimization could not finish.')
  })
})

import { describe, expect, it } from 'vitest'
import { gradeOf, percentileOf, placement, reachChance, rosterGrades, scaled, tournamentComparison, type GradedUnit } from './rosterGrades'

const unit = (overrides: Partial<GradedUnit> = {}): GradedUnit => ({
  name: 'Unit',
  points: 100,
  models: 5,
  move: 6,
  objectiveControl: 5,
  deepStrike: false,
  infiltrators: false,
  scouts: 0,
  chargeBonus: 0,
  removes: { horde: 1, elite: 1, vehicle: 1, heavyVehicle: 1, monster: 1 },
  sustainedLoss: 0.2,
  ...overrides,
})

const rowOf = (grades: ReturnType<typeof rosterGrades>, key: string) =>
  grades.categories.flatMap((category) => category.rows).find((row) => row.key === key)

describe('reachChance', () => {
  // Each D6 Advance roll in round one, then a second 6″ move, leaves 7 to 2 for two dice across 20″.
  it('Advances in round one before a charge in round two', () => {
    expect(reachChance(unit(), 20)).toBeCloseTo((21 + 26 + 30 + 33 + 35 + 36) / 216)
  })

  it('charges 9″ from deep strike when walking would be slower', () => {
    expect(reachChance(unit({ move: 5, deepStrike: true }), 24)).toBeCloseTo(10 / 36)
  })

  it('starts infiltrators 9″ away', () => {
    expect(reachChance(unit({ infiltrators: true }), 24)).toBeCloseTo(1)
  })

  it('adds a charge bonus to the roll', () => {
    expect(reachChance(unit({ chargeBonus: 1 }), 20)).toBeCloseTo((26 + 30 + 33 + 35 + 36 + 36) / 216)
  })

  it('Advances a fixed distance in place of the roll', () => {
    expect(reachChance(unit({ move: 5, fixedAdvance: 6 }), 24)).toBeCloseTo(15 / 36)
  })

  it('Advances in the turn it charges, too, when it may charge after Advancing', () => {
    expect([reachChance(unit({ fixedAdvance: 6, advanceAndCharge: true }), 24), reachChance(unit({ fixedAdvance: 6 }), 24)]).toEqual([
      1,
      26 / 36,
    ])
  })
})

describe('percentileOf', () => {
  const quantiles = [0, 0, 0, 0.1, 0.2]

  it('places a value many lists share in the middle of their run', () => {
    expect(percentileOf(0, quantiles)).toBe(25)
  })

  it('interpolates between neighbouring percentiles', () => {
    expect(percentileOf(0.15, quantiles)).toBeCloseTo(87.5)
  })

  it('scores 100 past every tournament list', () => {
    expect(percentileOf(0.5, quantiles)).toBe(100)
  })
})

describe('gradeOf', () => {
  it('splits A from B at 85', () => {
    expect([gradeOf(85), gradeOf(84)]).toEqual(['A', 'B'])
  })
})

describe('scaled', () => {
  it('scores a typical tournament list 70', () => {
    expect(scaled(50)).toBe(70)
  })

  it('interpolates between the curve points', () => {
    expect(scaled(5)).toBe(20)
  })
})

/** A faction without enough tournament lists of its own, so categories compare it with every list. */
const grade = (units: GradedUnit[], limit: number) => rosterGrades(units, limit, 'no-such-faction')

const categoryOf = (grades: ReturnType<typeof rosterGrades>, key: string) => grades.categories.find((category) => category.key === key)

describe('rosterGrades', () => {
  it('names the scope of the mobility benchmark', () => {
    expect(categoryOf(grade([unit()], 600), 'mobility')?.label).toBe('Charge & deployment')
  })

  it("lists each unit's charge reach with the moves it comes from, in place of an unscored movement row", () => {
    const grades = grade(
      [unit({ name: 'Fast unit', move: 10, fixedAdvance: 6, advanceAndCharge: true, movementTools: ['Advance and charge'] })],
      600,
    )
    expect([rowOf(grades, 'movement'), rowOf(grades, 'reach')?.units]).toEqual([
      undefined,
      ['Fast unit: 100% by round two; 10″ normal move; 6″ Advance; Advance and charge'],
    ])
  })

  it("names the slowest model's printed Move and the rules that change it", () => {
    const grades = grade(
      [unit({ name: 'Lychguard + Overlord', move: 7, moveFrom: { model: 'Lychguard', base: 5, modifiers: ['Destroyer Ankh'] } })],
      2000,
    )
    expect(rowOf(grades, 'reach')?.units?.[0]).toMatch(/: \d+% by round two; 7″ normal move \(Lychguard 5″, changed by Destroyer Ankh\)$/)
  })

  it('gives the roster entries of the units a row could not measure, so same-named copies stay apart', () => {
    const measured = unit({ name: 'Scouts', entries: [{ entry: 1, name: 'Scouts', wargear: ['Bolt rifle'] }] })
    const refused = unit({
      name: 'Scouts',
      entries: [{ entry: 2, name: 'Scouts', wargear: ['Sniper rifle'] }],
      removes: { horde: null, elite: 1, vehicle: 1, heavyVehicle: 1, monster: 1 },
      sustainedLoss: null,
    })
    const grades = grade([measured, refused], 2000)
    expect(rowOf(grades, 'horde')).toMatchObject({ notCalculated: ['Scouts'], notCalculatedEntries: [2] })
    expect(rowOf(grades, 'survive')).toMatchObject({ notCalculated: ['Scouts'], notCalculatedEntries: [2] })
  })

  it('names the roster entries no unit could be graded for', () => {
    const graded = unit({ entries: [{ entry: 1, name: 'Immortals', wargear: [] }] })
    const priced = [
      { entry: 1, name: 'Immortals' },
      { entry: 2, name: 'Reanimator' },
    ]
    expect(rosterGrades([graded], 2000, 'no-such-faction', { entries: priced }).notGraded).toEqual([{ entry: 2, name: 'Reanimator' }])
  })

  it('counts a standing Advance and charge in charge reach, but not a conditional move it lists', () => {
    const reach = (overrides: Partial<GradedUnit>) => rowOf(grade([unit(overrides)], 2000), 'reach')?.score ?? 0
    const surge = 'Up to D6″ surge after enemy shooting destroys a model'
    expect([reach({ advanceAndCharge: true }) > reach({}), reach({ movementTools: [surge] })]).toEqual([true, reach({})])
  })

  // An M5 unit that Advances in round one charges in round two with a chance of 35 in 216.
  it("counts a unit's fighting by its chance to charge by round two, and its shooting in full", () => {
    const vehicles = (shooting: number) =>
      rowOf(grade([unit({ move: 5, removes: { vehicle: 1 }, shooting: { vehicle: shooting } })], 2000), 'vehicle')?.detail
    expect([vehicles(0), vehicles(0.5), vehicles(1)].map((detail) => /remove (\S+) Rhinos/.exec(detail ?? '')?.[1])).toEqual([
      (35 / 216).toFixed(1),
      (0.5 + (0.5 * 35) / 216).toFixed(1),
      '1.0',
    ])
  })

  it('counts a unit costing up to 5% of the battle size as a screen', () => {
    const jobs = (points: number, limit: number) => grade([unit({ points })], limit).units[0]!.jobs.includes('Screens and actions')
    expect([jobs(100, 2000), jobs(101, 2000), jobs(30, 600), jobs(40, 600), jobs(100, 1990)]).toEqual([true, false, true, false, false])
  })

  it("scores a list's screens by the units at 5% of the battle size or less", () => {
    const screens = (points: number) =>
      rowOf(grade([unit({ points: 300 }), ...Array.from({ length: 4 }, () => unit({ points }))], 2000), 'screens')?.score
    expect(screens(100)).toBeGreaterThan(screens(150)!)
  })

  it('says how many targets count at King of the Colosseum beside what the list removes', () => {
    const detail = rowOf(grade([unit({ removes: { vehicle: 3 } }), unit({ removes: { vehicle: 2 } })], 600), 'vehicle')?.detail
    expect(detail).toContain(
      'remove 5.0 Rhinos a turn, counting what they take in a fight by their chance to charge by round two; 2.0 count',
    )
  })

  it('counts a unit shooting more than one vehicle at King of the Colosseum as one', () => {
    const vehicles = (overrides: Partial<GradedUnit>) =>
      rowOf(grade([unit({ removes: { vehicle: 1.5 }, ...overrides })], 600), 'vehicle')?.score
    expect(vehicles({ shooting: { vehicle: 1.5 } })).toBe(vehicles({ removes: { vehicle: 1 }, shooting: { vehicle: 1 } }))
  })

  it('caps each unit at one vehicle at King of the Colosseum before weighting its fighting by reach', () => {
    const fighter = unit({ move: 5, removes: { vehicle: 2 }, shooting: { vehicle: 0 } })
    const cappedFirst = reachChance(fighter, 20)
    expect(rowOf(grade([fighter], 600), 'vehicle')?.score).toBe(
      rowOf(grade([unit({ removes: { vehicle: cappedFirst } })], 600), 'vehicle')?.score,
    )
  })

  it('shows generated units separately from starting board presence', () => {
    const grades = grade([unit({ unitGeneration: [{ unit: 'MINE', trigger: 'shooting', shared: true }] })], 600)
    expect(rowOf(grades, 'generation')?.detail).toContain('not scored')
  })

  it('does not award an uncalibrated score bonus for generated units', () => {
    const generated = unit({ unitGeneration: [{ unit: 'SWARM', trigger: 'kill', shared: false }] })
    expect(grade([generated], 600).categories.map((category) => category.score)).toEqual(
      grade([unit()], 600).categories.map((category) => category.score),
    )
  })

  it('does not count possible future units as starting board presence', () => {
    const generated = unit({ unitGeneration: [{ unit: 'MINE', trigger: 'shooting', shared: true }] })
    expect(rowOf(grade([generated], 600), 'presence')?.detail).toBe('1 unit graded')
  })

  it('leaves heavy armour out at King of the Colosseum', () => {
    expect(rowOf(grade([unit()], 600), 'heavyVehicle')).toBeUndefined()
  })

  it('names a reference target nothing in the list can take half of alone', () => {
    const grades = grade([unit({ removes: { horde: 1, elite: 1, vehicle: 0.4, heavyVehicle: 1, monster: 1 } })], 2000)
    expect(grades.missing).toEqual(['a Rhino'])
  })

  it('credits a transport with carrying units', () => {
    const rhino = unit({ name: 'Rhino', points: 75, transport: true, removes: {} })
    expect(grade([rhino], 2000).units[0]!.jobs).toContain('Carry units')
  })

  it('says a size other than 2,000 points is compared with drawn lists', () => {
    expect(grade([unit()], 1000).calibration.lists).toBe('drawn')
  })

  it('grades nothing for a row the simulator could not calculate', () => {
    const grades = grade([unit({ removes: { horde: 1, elite: 1, vehicle: null, heavyVehicle: 1, monster: 1 } })], 2000)
    expect(rowOf(grades, 'vehicle')?.grade).toBeNull()
  })

  it('does not call an uncalculated row missing', () => {
    const grades = grade([unit({ removes: { horde: 1, elite: 1, vehicle: null, heavyVehicle: 1, monster: 1 } })], 2000)
    expect(grades.missing).toEqual([])
  })

  it('leaves objective holding ungraded when model OC cannot be counted', () => {
    expect(rowOf(grade([unit({ objectiveControl: null })], 600), 'hold')?.grade).toBeNull()
  })

  it('names units whose objective control could not be counted', () => {
    const grades = grade([unit({ name: 'Unknown unit', objectiveControl: null }), unit({ objectiveControl: 10 })], 600)
    expect(rowOf(grades, 'hold')?.notCalculated).toEqual(['Unknown unit'])
  })

  it('credits at most two units that can remove a vehicle at King of the Colosseum, where the opponent has one Toughness 9 unit', () => {
    const killers = (count: number) =>
      Array.from({ length: count }, () => unit({ removes: { horde: 0, elite: 0, vehicle: 1, monster: 0 } }))
    expect(rowOf(grade(killers(3), 600), 'vehicle')?.score).toBe(rowOf(grade(killers(2), 600), 'vehicle')?.score)
  })

  it('does not lower damage for a cheap unit that kills nothing', () => {
    const killers = Array.from({ length: 6 }, () => unit({ points: 300 }))
    const screen = unit({ points: 40, removes: { horde: 0, elite: 0, vehicle: 0, heavyVehicle: 0, monster: 0 }, sustainedLoss: 1 })
    expect(categoryOf(grade([...killers, screen], 2000), 'damage')?.score).toBe(categoryOf(grade(killers, 2000), 'damage')?.score)
  })

  it("places a list among its own army's tournament lists", () => {
    expect(rosterGrades([unit()], 2000, 'Xenos - Necrons').comparedWith).toBe('Necrons')
  })

  it("places a chapter with too few tournament lists among its parent's", () => {
    expect(rosterGrades([unit()], 2000, 'Imperium - Adeptus Astartes - A Chapter With No Lists').comparedWith).toBe('Adeptus Astartes')
  })

  it('places an army with no tournament lists among every faction', () => {
    expect(grade([unit()], 2000).comparedWith).toBeNull()
  })

  it('keeps the overall score within its categories', () => {
    const grades = grade(
      Array.from({ length: 10 }, () => unit({ points: 200 })),
      2000,
    )
    const scores = grades.categories.map((category) => category.score!)
    expect(grades.score! >= Math.min(...scores) && grades.score! <= Math.max(...scores)).toBe(true)
  })

  it('compares a small list with lists of its own size', () => {
    const units = Array.from({ length: 5 }, () => unit({ points: 120 }))
    expect(rowOf(grade(units, 600), 'presence')!.score!).toBeGreaterThan(rowOf(grade(units, 2000), 'presence')!.score!)
  })
})

describe('tournamentComparison', () => {
  const winning = { lists: 10, units: { staple: 8, rare: 1 }, cohort: 'faction' as const }
  const nameOf = (entryId: string) => entryId
  const picks = [
    { entryId: 'staple', name: 'staple', points: 150 },
    { entryId: 'own', name: 'own', points: 50 },
  ]

  it('shares the points in units most winning lists field', () => {
    expect(tournamentComparison(picks, winning, nameOf)?.stapleShare).toBe(0.75)
  })

  it('names units no winning list fields', () => {
    expect(tournamentComparison(picks, winning, nameOf)?.unproven).toEqual(['own'])
  })

  it('compares nothing with too few winning lists', () => {
    expect(tournamentComparison(picks, { ...winning, lists: 9 }, nameOf)).toBeNull()
  })
})

it("names each target an attached unit's absence changes, with the unit's share of it either way", () =>
  expect(
    grade(
      [
        unit({
          removes: { horde: 1, elite: 0.75, vehicle: 0.56, heavyVehicle: 0.2, monster: 0.3 },
          without: [{ name: 'Marshal', removes: { horde: 1, elite: 0.48, vehicle: 0.17, heavyVehicle: 0.2, monster: 0.3 } }],
        }),
      ],
      2000,
    ).units[0]!.attached,
  ).toEqual([
    {
      name: 'Marshal',
      targets: [
        { target: 'a Chaos Terminator Squad', with: 0.75, without: 0.48 },
        { target: 'a Rhino', with: 0.56, without: 0.17 },
      ],
    },
  ]))

describe('placement', () => {
  const spread = (low: number, high: number) => Array.from({ length: 21 }, (_, step) => low + ((high - low) * step) / 20)
  const army = { measures: { survive: spread(0.58, 0.68) }, categories: { durability: spread(45, 65) }, overall: spread(50, 70) }
  const everyone = { measures: { survive: spread(0.48, 0.88) }, categories: { durability: spread(20, 80) }, overall: spread(0, 100) }
  const placed = placement([unit({ sustainedLoss: 0.36 })], 2000, army, everyone)

  it("reads a measure's gap from its army's median on every army's spread", () => expect(placed.measures.survive).toBeCloseTo(52.5))

  it("reads a category's gap from its army's median on every army's spread", () =>
    expect(placed.categories.find((category) => category.key === 'durability')!.percentile).toBeCloseTo(45.83))

  it("reads the overall's gap from its army's median on every army's spread", () => expect(placed.overallPercentile).toBeCloseTo(35.83))

  it('places a Colosseum vehicle total among its own army alone, since most lists reach the cap', () =>
    expect(
      placement(
        [unit({ removes: { vehicle: 1 } })],
        600,
        { measures: { vehicle: spread(0.6, 1.6) } },
        { measures: { vehicle: spread(1, 3) } },
      ).measures.vehicle,
    ).toBeCloseTo(40))
})

describe('what each unit is credited with', () => {
  const jobs = (overrides: Partial<GradedUnit>) => grade([unit(overrides)], 2000).units[0]!.jobs

  it('credits a unit that takes a fifth of a target with helping against it, short of the half that names it', () =>
    expect(
      jobs({
        points: 150,
        objectiveControl: 2,
        move: 5,
        removes: { horde: 0.42, elite: 0.19, vehicle: 0.6, heavyVehicle: 0.2, monster: 0 },
      }),
    ).toEqual(['Kill vehicles', 'Helps with 20 Termagants', 'Helps with a Leman Russ Battle Tank']))

  it('credits deep strike, infiltrating and scouting as deployment jobs', () =>
    expect(jobs({ deepStrike: true, infiltrators: true, scouts: 6, removes: {} })).toEqual(
      expect.arrayContaining(['Deep strike', 'Infiltrate', 'Scout 6″']),
    ))

  it('credits a unit more likely than not to reach a charge across the gap by round two', () => {
    expect(jobs({ move: 12, removes: {} })).toContain('Can reach a charge by round two')
    expect(jobs({ move: 5, removes: {} })).not.toContain('Can reach a charge by round two')
  })

  it('gives each unit its share of each target, to two places', () =>
    expect(grade([unit({ removes: { horde: 0.41666, elite: null } })], 2000).units[0]!.shares).toEqual({ horde: 0.42, elite: null }))

  it('gives its damage against each target and its durability index, per 100 points', () =>
    expect(grade([unit({ points: 80, removes: { vehicle: 0.44 }, sustainedLoss: 0.5 })], 2000).units[0]!.per100Points).toEqual({
      removes: { vehicle: 0.55 },
      durability: 2.5,
    }))

  it("gives the share of a unit's wounds two turns take with and without each unit attached to it", () =>
    expect(
      grade([unit({ sustainedLoss: 0.2, without: [{ name: 'Overlord', removes: unit().removes, sustainedLoss: 0.3 }] })], 2000).units[0]!
        .attached,
    ).toEqual([
      // `volley` stays beside `sustained`, with the same value, for clients that read the older name.
      { name: 'Overlord', targets: [], sustained: { lostWith: 0.2, lostWithout: 0.3 }, volley: { lostWith: 0.2, lostWithout: 0.3 } },
    ]))

  it('leaves a nearby aura out of the share an attached unit is credited with, as it is measured left out without one', () =>
    expect(
      grade(
        [
          unit({
            sustainedLoss: 0.15,
            supportedBy: [{ name: 'Canoptek Reanimator', rule: 'Nanoscarab Reanimation Beam', sustainedLoss: 0.2 }],
            without: [{ name: 'Lokhust Lord', removes: unit().removes, sustainedLoss: 0.3 }],
          }),
        ],
        2000,
      ).units[0]!.attached,
    ).toEqual([
      { name: 'Lokhust Lord', targets: [], sustained: { lostWith: 0.2, lostWithout: 0.3 }, volley: { lostWith: 0.2, lostWithout: 0.3 } },
    ]))

  it("gives the share of a unit's wounds two turns take with its recovery and without it", () =>
    expect(
      grade([unit({ sustainedLoss: 0.312, unrecoveredLoss: 0.4, recovery: ['Reanimation Protocols'] })], 2000).units[0]!.sustained,
    ).toEqual({ lost: 0.31, withoutRecovery: 0.4, recovery: ['Reanimation Protocols'] }))

  it('credits a unit whose aura adds to another unit’s recovery, and gives that unit its share lost with the aura and without it', () => {
    const { units } = grade(
      [
        unit({ name: 'Canoptek Reanimator', supports: ['Immortals'] }),
        unit({
          name: 'Immortals',
          sustainedLoss: 0.25,
          supportedBy: [{ name: 'Canoptek Reanimator', rule: 'Nanoscarab Reanimation Beam', sustainedLoss: 0.3 }],
        }),
      ],
      2000,
    )
    expect(units[0]!.jobs).toContain('Adds to the recovery of Immortals')
    expect(units[1]!.supportedBy).toEqual([
      { name: 'Canoptek Reanimator', rule: 'Nanoscarab Reanimation Beam', lostWith: 0.25, lostWithout: 0.3 },
    ])
  })

  it('shows the disposition the list was built for and says mission fit is not scored', () =>
    expect(rosterGrades([unit()], 2000, 'no-such-faction', { disposition: 'Purge the Foe' }).disposition).toEqual({
      name: 'Purge the Foe',
      missionFit: 'not scored',
    }))
})

describe('what a grade says about itself', () => {
  it('gives each category the same weight, and each scored measure the same weight within its category', () => {
    const { weights } = grade([unit()], 2000)
    expect(weights.categories).toEqual({ control: 0.25, mobility: 0.25, damage: 0.25, durability: 0.25 })
    expect(weights.measures).toMatchObject({ presence: 0.33, reach: 0.5, deployment: 0.5 })
  })

  it('names the two turns of each reference attacker, the melee one charging, in the durability row', () => {
    const survive = rowOf(grade([unit()], 2000), 'survive')
    expect(survive?.label).toBe('Survive two turns')
    expect(survive?.detail).toContain('10 Khorne Berzerkers')
  })

  it('lists what each unit’s recovery gives back over the two turns', () =>
    expect(
      rowOf(
        grade([unit({ name: 'Immortals', sustainedLoss: 0.3, unrecoveredLoss: 0.4, recovery: ['Reanimation Protocols'] }), unit()], 2000),
        'survive',
      )?.units,
    ).toEqual(['Immortals: 30% lost, 40% without recovery (Reanimation Protocols)']))

  it('counts the units it graded without setting a number of objectives as the goal', () =>
    expect(rowOf(grade([unit(), unit()], 2000), 'presence')?.detail).toBe('2 units graded'))

  it('says which tournament lists its staples come from', () =>
    expect(
      tournamentComparison(
        [{ entryId: 'staple', name: 'staple', points: 100 }],
        { lists: 10, units: { staple: 8 }, cohort: 'detachments' },
        (id) => id,
      )?.cohort,
    ).toBe('detachments'))
})

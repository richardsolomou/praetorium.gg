import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle, type SubmittedUnit, validate } from './battle'
import { splitOriginKey } from './battleUnits'
import { ALICE, attachedRoster, BOB, CAROL, log, NAMES, PLAYERS, text } from './battle.fixtures'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { commandSchema } from './commands'
import { sameLoggedCommand } from './offlineBattle'
import { splitUnitPicks } from './unitSplit'

const SQUAD = '0-kabalites'
const LEADER = '1-archon'
const VENOM = '2-venom'
const SECOND_VENOM = '3-venom'
const OTHER_SQUAD = '4-kabalites'
const RAIDER = '5-raider'
const SECOND_HALF = '0-half-2'

const splitsUnit = { selectors: ['KABALITE WARRIORS', 'WYCHES'], oneHalfKeeps: ['Cherub'] }
const carries = (capacity: number) => ({
  transport: true,
  transportCapacity: {
    main: { capacity, carries: 'INFANTRY' },
    instead: null,
    conditions: [],
    pools: [],
    alternatives: [],
    excluded: [],
    space: [],
  },
})
const rifle = (count: number) => ({ name: 'Splinter rifle', count })

/** A led squad of ten in four lines, two Venoms that split it, a squad of eleven the list tells no models apart in, and a Raider. */
function army(change: (units: SubmittedUnit[]) => void = () => {}): Extract<Command, { kind: 'attach-roster' }> {
  const command = structuredClone(attachedRoster()) as Extract<Command, { kind: 'attach-roster' }>
  const built = command.roster.built!
  built.strategicReserveLimit = 1000
  built.units = [
    {
      key: SQUAD,
      entryId: 'kabalites',
      name: 'Kabalite Warriors',
      note: 'Hold the ruin',
      points: 115,
      models: 10,
      wounds: 1,
      keywords: ['INFANTRY', 'KABALITE WARRIORS'],
      joined: [{ label: 'Led by', name: 'Archon' }],
      wargear: [{ name: 'Blaster', count: 1 }, { name: 'Dark lance', count: 1 }, rifle(8), { name: 'Banner', count: 1 }],
      modelLines: [
        { name: 'Sybarite', models: 1, wargear: [rifle(1)] },
        { name: 'Blaster', models: 1, wargear: [{ name: 'Blaster', count: 1 }] },
        { name: 'Dark lance', models: 1, wargear: [{ name: 'Dark lance', count: 1 }] },
        { name: 'Kabalite', models: 7, wargear: [rifle(7)] },
      ],
    },
    { key: LEADER, entryId: 'archon', name: 'Archon', points: 80, models: 1, attachedTo: SQUAD, keywords: ['INFANTRY', 'CHARACTER'] },
    { key: VENOM, entryId: 'venom', name: 'Venom', points: 70, models: 1, keywords: ['VEHICLE'], splitsUnit, ...carries(6) },
    { key: SECOND_VENOM, entryId: 'venom', name: 'Venom', points: 70, models: 1, keywords: ['VEHICLE'], splitsUnit, ...carries(6) },
    {
      key: OTHER_SQUAD,
      entryId: 'kabalites',
      name: 'Kabalite Warriors',
      points: 120,
      models: 11,
      keywords: ['INFANTRY', 'KABALITE WARRIORS'],
      wargear: [rifle(11), { name: 'Shredder', count: 1 }],
    },
    { key: RAIDER, entryId: 'raider', name: 'Raider', points: 80, models: 1, keywords: ['VEHICLE'], ...carries(11) },
  ]
  change(built.units)
  return command
}

type SplitUnit = Extract<Command, { kind: 'split-unit' }>
const split = (change: Partial<NonNullable<SplitUnit['split']>> = {}, unitKey = SQUAD): SplitUnit => ({
  kind: 'split-unit',
  unitKey,
  split: { transportKey: VENOM, models: [1, 1, 0, 3], joined: [], ...change },
})
const rejoin: SplitUnit = { kind: 'split-unit', unitKey: SQUAD, split: null }
const odd = split({ models: [6] }, OTHER_SQUAD)
const move = (unitKey: string, formation: 'battlefield' | 'strategic-reserves' | 'embarked', transportKey?: string): Command => ({
  kind: 'set-unit-formation',
  unitKey,
  formation,
  ...(transportKey ? { transportKey } : {}),
})
const fold = (...commands: Command[]) =>
  reduceBattle(PLAYERS, log([ALICE, army()], ...commands.map((command) => [ALICE, command] as [string, Command])))
const units = (...commands: Command[]) => fold(...commands).players[0]!.units
const unit = (key: string, ...commands: Command[]) => units(...commands).find((candidate) => candidate.key === key)!

describe('splitting a unit in setup', () => {
  it('uses the recorded wargear IDs for namesakes and leaves unit-owned gear on either half', () => {
    const gear = (id: string, count: number) => ({ name: 'Rifle', count, records: [{ id, count }] })
    const radio = { name: 'Radio', count: 10, records: [{ id: 'radio', count: 10, unitCount: 10 }] }
    const fielded = army(([squad]) => {
      squad!.wargear = [
        {
          name: 'Rifle',
          count: 10,
          records: [
            { id: 'rifle-a', count: 5 },
            { id: 'rifle-b', count: 5 },
          ],
        },
        radio,
      ]
      squad!.modelLines = [
        { name: 'Warrior', loadout: 'a', models: 5, wargear: [gear('rifle-a', 5)] },
        { name: 'Warrior', loadout: 'b', models: 5, wargear: [gear('rifle-b', 5)] },
      ]
    })
    const restored = commandSchema.parse(fielded)
    const halves = reduceBattle(PLAYERS, log([ALICE, restored], [ALICE, split({ models: [5, 0] })])).players[0]!.units
    const held = [SQUAD, SECOND_HALF].map((key) => halves.find((half) => half.key === key)?.wargear)
    expect(held).toEqual([
      [gear('rifle-a', 5), { name: 'Radio', count: 10, records: [{ id: 'radio', count: 10, either: true }], either: true }],
      [gear('rifle-b', 5), { name: 'Radio', count: 10, records: [{ id: 'radio', count: 10, either: true }], either: true }],
    ])
  })

  it('reads legacy model lines when only the unit’s wargear has records', () => {
    const fielded = army(([squad]) => {
      squad!.wargear = [
        { name: 'Blaster', count: 5, records: [{ id: 'blaster', count: 5 }] },
        { name: 'Splinter rifle', count: 5, records: [{ id: 'rifle', count: 5 }] },
      ]
      squad!.modelLines = [
        { name: 'Blaster', models: 5, wargear: [{ name: 'Blaster', count: 5 }] },
        { name: 'Kabalite', models: 5, wargear: [rifle(5)] },
      ]
    })
    const restored = commandSchema.parse(fielded)
    const halves = reduceBattle(PLAYERS, log([ALICE, restored], [ALICE, split({ models: [5, 0] })])).players[0]!.units
    expect([SQUAD, SECOND_HALF].map((key) => halves.find((half) => half.key === key)?.wargear)).toEqual([
      [{ name: 'Blaster', count: 5 }],
      [rifle(5)],
    ])
  })

  it('splits a led squad into two units its readers can find the fielded unit of', () => {
    const halves = units(split())
    expect(
      halves.map((each) => [
        each.key,
        each.name,
        each.models,
        each.points,
        each.formation,
        each.embarkedIn,
        each.attachedTo,
        splitOriginKey(each),
      ]),
    ).toEqual([
      [SQUAD, 'Kabalite Warriors, half 1', 5, 58, 'embarked', VENOM, undefined, SQUAD],
      [LEADER, 'Archon', 1, 80, 'battlefield', undefined, SECOND_HALF, LEADER],
      [VENOM, 'Venom', 1, 70, 'battlefield', undefined, undefined, VENOM],
      [SECOND_VENOM, 'Venom', 1, 70, 'battlefield', undefined, undefined, SECOND_VENOM],
      [OTHER_SQUAD, 'Kabalite Warriors', 11, 120, 'battlefield', undefined, undefined, OTHER_SQUAD],
      [RAIDER, 'Raider', 1, 80, 'battlefield', undefined, undefined, RAIDER],
      [SECOND_HALF, 'Kabalite Warriors, half 2', 5, 57, 'battlefield', undefined, undefined, SQUAD],
    ])
    expect(halves.flatMap((each) => each.splitFrom ?? [])).toEqual([{ key: SQUAD }, { key: SQUAD }])
    expect([halves[0]!.joined, halves.at(-1)!.joined]).toEqual([[], [{ label: 'Led by', name: 'Archon' }]])
  })

  it('embarks the units attached to the half in the transport with it', () => {
    expect([SQUAD, LEADER].map((key) => unit(key, split({ joined: [LEADER] }))).map((each) => [each.embarkedIn, each.attachedTo])).toEqual([
      [VENOM, undefined],
      [VENOM, SQUAD],
    ])
  })

  it('keeps every model line on both halves, with the wargear its models carry and what no line settles on both', () => {
    const [first, second] = [unit(SQUAD, split()), unit(SECOND_HALF, split())]
    expect([first, second].map((half) => half.modelLines!.map((line) => [line.name, line.models]))).toEqual([
      [
        ['Sybarite', 1],
        ['Blaster', 1],
        ['Dark lance', 0],
        ['Kabalite', 3],
      ],
      [
        ['Sybarite', 0],
        ['Blaster', 0],
        ['Dark lance', 1],
        ['Kabalite', 4],
      ],
    ])
    expect(first.lines!.map((line) => line.alive)).toEqual([1, 1, 0, 3])
    expect([first.wargear, second.wargear]).toEqual([
      [{ name: 'Blaster', count: 1 }, rifle(4), { name: 'Banner', count: 1, either: true }],
      [{ name: 'Dark lance', count: 1 }, rifle(4), { name: 'Banner', count: 1, either: true }],
    ])
  })

  it('splits a squad of eleven six and five, and tells no single weapon apart where the list has no lines', () => {
    const halves = [OTHER_SQUAD, '4-half-2'].map((key) => unit(key, odd))
    expect(halves.map((half) => [half.models, half.points, half.wargear])).toEqual([
      [6, 60, [rifle(6), { name: 'Shredder', count: 1, either: true }]],
      [5, 60, [rifle(5), { name: 'Shredder', count: 1, either: true }]],
    ])
  })

  it('takes from the other half only the abilities one half keeps, once the player says which', () => {
    expect([SQUAD, SECOND_HALF].map((key) => unit(key, split({ keeps: 2 })).splitFrom)).toEqual([
      { key: SQUAD, without: ['Cherub'] },
      { key: SQUAD },
    ])
  })

  it('replaces a split, the second half staying where it started while it still may', () => {
    const inRaider = move(SECOND_HALF, 'embarked', RAIDER)
    expect(unit(SECOND_HALF, split(), inRaider, split({ models: [0, 1, 1, 3], joined: [LEADER] }))).toMatchObject({
      formation: 'embarked',
      embarkedIn: RAIDER,
      joined: [],
    })
    // The other Venom splits it instead, so the second half can no longer start there.
    const inSecondVenom = move(SECOND_HALF, 'embarked', SECOND_VENOM)
    expect(unit(SECOND_HALF, split(), inSecondVenom, split({ transportKey: SECOND_VENOM }))).toMatchObject({ formation: 'battlefield' })
  })

  describe('beside a rule that picks the unit for a deployment ability', () => {
    const scouted = () =>
      army((list) => {
        for (const each of [list[0]!, list[1]!]) each.formationOptions = []
        list[0]!.grantPicks = [{ rule: 'Shadow Drop', ability: 'deep-strike', count: 2 }]
      })
    const pick = (unitKey: string): Command => ({ kind: 'pick-unit-grant', unitKey, rule: 'Shadow Drop', picked: true })
    const read = (...commands: Command[]) =>
      reduceBattle(PLAYERS, log([ALICE, scouted()], ...commands.map((command) => [ALICE, command] as [string, Command]))).players[0]!.units
    const picked = (list: ReturnType<typeof read>) => list.filter((each) => each.picked).map((each) => [each.key, each.formation])

    it('keeps each half’s pick, and its deep strike, through a changed split', () => {
      const dropped: Command = { kind: 'set-unit-formation', unitKey: SECOND_HALF, formation: 'deep-strike' }
      const changed = read(split(), pick(SECOND_HALF), dropped, split({ models: [0, 1, 1, 3] }))
      expect(picked(changed)).toEqual([
        [LEADER, 'deep-strike'],
        [SECOND_HALF, 'deep-strike'],
      ])
      // The Archon goes with the other half, which the rule didn't pick.
      expect(picked(read(split(), pick(SECOND_HALF), dropped, split({ joined: [LEADER] })))).toEqual([[SECOND_HALF, 'deep-strike']])
    })

    it('clears the pick of the whole unit on the first split, and a half’s on a rejoin', () => {
      expect(picked(read(pick(SQUAD), split()))).toEqual([])
      expect(read(split(), pick(SECOND_HALF), rejoin)).toEqual(read())
    })
  })

  it('splits the army a player or their ally names, not their side captain’s', () => {
    const allied = (...commands: [string, Command][]) =>
      reduceBattle([BOB, ALICE, CAROL], log([BOB, army()], [ALICE, army()], ...commands), [0, 0, 1]).players.map(
        (player) => player.units.length,
      )
    expect(allied([ALICE, split()])).toEqual([6, 7, 0])
    expect(allied([BOB, { ...split(), playerId: ALICE }])).toEqual([6, 7, 0])
  })

  it('puts the fielded unit back on the battlefield, whether it is rejoined or the split is undone', () => {
    const before = units(move(SQUAD, 'strategic-reserves'))
    // Only the unit and those attached to it are fielded afresh.
    expect(units(move(RAIDER, 'strategic-reserves'), split(), rejoin)).toEqual(units(move(RAIDER, 'strategic-reserves')))
    expect(units(split(), move(SECOND_HALF, 'strategic-reserves'), rejoin)).toEqual(units())
    expect(units(move(SQUAD, 'strategic-reserves'), split(), { kind: 'undo', target: 3 })).toEqual(before)
  })

  it('counts each half where it starts against the reserve limit', () => {
    const over = army((list) => void (list[0]!.points = 1900))
    const state = reduceBattle(PLAYERS, log([ALICE, over], [ALICE, split()]))
    expect(validate(state, ALICE, move(SECOND_HALF, 'strategic-reserves'))).toBe('over the 1000 pt reserve limit')
    expect(validate(fold(split()), ALICE, move(SECOND_HALF, 'strategic-reserves'))).toBeNull()
  })
})

describe('what a split may be', () => {
  const rolled: Command = { kind: 'set-first-turn', firstPlayerId: BOB }
  it.each<[string, Command[], Command, string | null]>([
    ['a split', [], split(), null],
    ['a changed split', [split()], split({ models: [0, 1, 1, 3], joined: [LEADER] }), null],
    ['a split moved to another transport', [split()], split({ transportKey: SECOND_VENOM }), null],
    ['a rejoin', [split()], rejoin, null],
    ['an odd squad with the larger half out of the transport', [], split({ models: [5] }, OTHER_SQUAD), null],
    ['a rejoin of a whole unit', [], rejoin, 'the unit is not split'],
    ['a split after the first-turn roll', [rolled], split(), 'a unit is split or rejoined before the first-turn roll'],
    ['a rejoin after the first-turn roll', [split(), rolled], rejoin, 'a unit is split or rejoined before the first-turn roll'],
    ['an unknown unit', [], split({}, 'missing'), 'that is not one of your units'],
    [
      'a half split again',
      [split()],
      split({}, SECOND_HALF),
      'a half cannot be split again; change the split on the half in the transport',
    ],
    ['a unit the rule does not name', [], split({ models: [1] }, RAIDER), 'that transport cannot split this unit'],
    ['a transport without the rule', [], split({ transportKey: RAIDER }), 'that transport cannot split this unit'],
    ['a transport that split another unit', [odd], split(), 'that transport already split another unit'],
    ['uneven halves', [], split({ models: [1, 1, 0, 4] }), 'the halves must be 5 and 5 models'],
    ['uneven halves of an odd squad', [], split({ models: [7] }, OTHER_SQUAD), 'the halves must be 6 and 5 models'],
    ['more of a model than the unit has', [], split({ models: [2, 0, 0, 3] }), 'choose how many of each model start in the transport'],
    ['counts that miss a line', [], split({ models: [1, 1, 3] }), 'choose how many of each model start in the transport'],
    ['a unit that is not attached', [], split({ joined: [RAIDER] }), 'only units attached to this one go with a half'],
    [
      'the first half out of its transport',
      [split()],
      move(SQUAD, 'battlefield'),
      'Kabalite Warriors, half 1 starts in the transport that split it; rejoin the unit to move it',
    ],
    [
      'the first half deployed',
      [split({ joined: [LEADER] })],
      { kind: 'deploy-unit', unitKey: LEADER, deployed: true },
      'Kabalite Warriors, half 1 starts in the transport that split it; rejoin the unit to move it',
    ],
    [
      'the second half in the splitting transport',
      [split()],
      move(SECOND_HALF, 'embarked', VENOM),
      'Kabalite Warriors, half 2 cannot start in the transport that split it',
    ],
    ['the second half in another transport', [split()], move(SECOND_HALF, 'embarked', SECOND_VENOM), null],
  ])('%s', (_case, before, command, expected) => {
    expect(validate(fold(...before), ALICE, command)).toBe(expected)
  })

  it('refuses a half and leader the transport has no room for', () => {
    const cramped = army((list) => Object.assign(list[2]!, carries(5)))
    const state = reduceBattle(PLAYERS, log([ALICE, cramped]))
    expect([validate(state, ALICE, split()), validate(state, ALICE, split({ joined: [LEADER] }))]).toEqual([
      null,
      'this transport can carry at most 5 models',
    ])
  })

  it('refuses a choice of the half that keeps an ability where the rule leaves both every one', () => {
    const plain = army((list) => void (list[2]!.splitsUnit = { selectors: ['KABALITE WARRIORS'] }))
    const state = reduceBattle(PLAYERS, log([ALICE, plain]))
    expect(validate(state, ALICE, split({ keeps: 1 }))).toBe('that transport leaves both halves every ability')
  })
})

describe('reading a split', () => {
  it('finds the picks the log holds split now, for the attachment a reader names', () => {
    const entries = (...commands: Command[]) => log([ALICE, army()], ...commands.map((command) => [ALICE, command] as [string, Command]))
    const picks = army().roster.built!.units.map((each) => ({ entryId: each.entryId! }))
    const found = (...commands: Command[]) => splitUnitPicks(entries(...commands), ALICE, 1, picks)
    expect([found(), found(split()), found(split(), rejoin), found(split(), { kind: 'undo', target: 2 })]).toEqual([[], [0], [], []])
    // A list attached again has its own splits: neither attachment reads the other's.
    expect(splitUnitPicks(entries(split(), army()), ALICE, 3, picks)).toEqual([])
    expect(splitUnitPicks(entries(army(), split()), ALICE, 1, picks)).toEqual([])
    expect(splitUnitPicks(entries(split()), BOB, 1, picks)).toEqual([])
  })

  const view = (viewer: string, ...commands: Command[]) => battleView({ token: 'abc' }, NAMES, fold(...commands), viewer).players[0]!

  it('returns the split unit whole beside its halves, its notes to its owner alone', () => {
    expect(view(BOB)).not.toHaveProperty('splitOriginals')
    expect(view(ALICE, split()).splitOriginals).toMatchObject([
      { key: SQUAD, name: 'Kabalite Warriors', models: 10, note: 'Hold the ruin' },
    ])
    expect(view(BOB, split()).splitOriginals?.[0]).not.toHaveProperty('note')
  })

  it('shows an alert while a half holding its rule stands', () => {
    const alerted = army()
    alerted.roster.reminders = [
      {
        key: 'ability:cherub',
        ability: 'Cherub',
        description: '',
        unit: { index: 0, name: 'Kabalite Warriors' },
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
    ]
    const shown = (keeps: 1 | 2, ...fallen: string[]) => {
      const begun = log(
        [ALICE, alerted],
        [BOB, { kind: 'attach-roster', roster: { name: 'Orks', text: 'Boyz' } }],
        [ALICE, split({ keeps })],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        ...fallen.map((unitKey) => [ALICE, { kind: 'set-unit', unitKey, destroyed: true }] as [string, Command]),
      )
      return battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, begun), ALICE).players[0]!.roster?.reminders?.length
    }
    expect([shown(1), shown(1, SECOND_HALF), shown(1, SQUAD), shown(2, SQUAD)]).toEqual([1, 1, 0, 1])
  })

  it('names the unit, its sizes and the transport in the report', () => {
    expect(text(battleReport(NAMES, log([ALICE, army()], [ALICE, split()], [ALICE, rejoin]))).slice(1)).toEqual([
      'Alice splits their Kabalite Warriors: 5 start in Venom #1, 5 in the other half',
      'Alice puts their Kabalite Warriors back together',
    ])
  })

  it('acknowledges a retried attach in either direction across carrier data versions', () => {
    const legacy = army(([, , transport]) => {
      transport!.transportCapacity!.conditions = [{ capacity: 5, carries: 'INFANTRY', wargear: 'Extra armour' }]
    })
    const typed = structuredClone(legacy)
    const [squad, , transport] = typed.roster.built!.units
    squad!.wargear![0]!.records = [{ id: 'blaster', count: 1 }]
    const bearer = squad!.modelLines![1]!
    bearer.model = 'kabalite'
    bearer.loadout = 'kabalite-blaster'
    bearer.wounds = 1
    bearer.wargear[0]!.records = [{ id: 'blaster', count: 1 }]
    delete squad!.wounds
    transport!.transportCapacity!.conditions[0]!.equipment = { kind: 'wargear', id: 'extra-armour' }
    expect(sameLoggedCommand(legacy, typed)).toBe(true)
    expect(sameLoggedCommand(typed, legacy)).toBe(true)
    const changed = structuredClone(typed)
    changed.roster.built!.units[0]!.wargear![0]!.count = 2
    expect(sameLoggedCommand(typed, changed)).toBe(false)
  })

  it('acknowledges a retried attach across purchased Detachment ID versions', () => {
    const legacy = army()
    legacy.roster.built!.detachments = [{ name: 'Detachment', points: 2 }]
    legacy.roster.built!.detachmentIds = ['first', 'second']
    const recorded = structuredClone(legacy)
    recorded.roster.built!.detachments![0]!.id = 'first'
    const different = structuredClone(recorded)
    different.roster.built!.detachments![0]!.id = 'second'
    expect(sameLoggedCommand(recorded, legacy)).toBe(true)
    expect(sameLoggedCommand(legacy, recorded)).toBe(true)
    expect(sameLoggedCommand(recorded, different)).toBe(false)
  })

  it('stores the command and the rule it needs, and matches a retried list from a device that froze no rule', () => {
    expect([split({ keeps: 1 }), rejoin].map((command) => commandSchema.parse(command))).toEqual([split({ keeps: 1 }), rejoin])
    const parsed = commandSchema.parse(army()) as ReturnType<typeof army>
    expect(parsed.roster.built!.units[2]!.splitsUnit).toEqual(splitsUnit)
    expect(
      sameLoggedCommand(
        army(),
        army((list) => list.forEach((each) => delete each.splitsUnit)),
      ),
    ).toBe(true)
    expect(
      sameLoggedCommand(
        army(),
        army((list) => void (list[0]!.models = 9)),
      ),
    ).toBe(false)
  })
})

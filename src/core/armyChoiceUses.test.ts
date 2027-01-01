import { battleStancesFixture } from './combat.fixtures'
import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle, validate } from './battle'
import { armyPickShown, armyWideChoices, choiceUsesAcross, choiceUsesOf, datasheetChoiceChange, recordsArmyUses } from './armyChoiceUses'
import type { CombatRule } from './combatRules'
import { ALICE, BOB, CAROL, PLAYERS, builtRoster, log, roster, turns } from './battle.fixtures'
import { commandSchema } from './commands'
import { choiceOf } from './armyChoice.fixtures'
import { sameLoggedCommand } from './offlineBattle'

type Use = Extract<Command, { kind: 'use-army-choice' }>
type UseExtra = Omit<Use, 'kind' | 'rule' | 'option'>
const use = (option: string | null, extra: UseExtra = {}): Use => ({
  kind: 'use-army-choice',
  rule: 'Combat Doctrines',
  option,
  ...extra,
})
const stored = (command: Command) => commandSchema.parse(JSON.parse(JSON.stringify(command)))
const opening = (): [string, Command][] => [
  [ALICE, builtRoster('Ultramarines', ['Captain', 'Intercessors'])],
  [BOB, roster('Tyranids')],
  [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
]
const after = (...entries: [string, Command][]) => reduceBattle(PLAYERS, log(...opening(), ...entries))
const doctrines = choiceOf('Combat Doctrines', ['Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine'])
// Combat Doctrines as a list fielded before limits reads it: its latest round's pick.
const doctrinesPick = (state: ReturnType<typeof after>) => armyPickShown(doctrines, state.players[0]!.choiceUses, undefined, null)
const uses = (state: ReturnType<typeof after>) => state.players[0]!.choiceUses.map(({ option, round, unitKey }) => [option, round, unitKey])

it('matches a recorded menu pick to the name-only command an older server logged', () => {
  const named = use('Assault Doctrine')
  const recorded = use('Assault Doctrine', { ruleRecord: 'ability:space-marines.combat-doctrines' })
  const namesake = use('Assault Doctrine', { ruleRecord: 'ability:test.combat-doctrines' })
  expect(sameLoggedCommand(named, recorded)).toBe(true)
  expect(sameLoggedCommand(recorded, namesake)).toBe(false)
  expect(sameLoggedCommand(named, use('Devastator Doctrine'))).toBe(false)
})

it('matches a unit option resent after an older server kept only the menu record and label', () => {
  const old = use('Assault Doctrine', { unitKey: 'u0', ruleRecord: 'ability:test.menu' })
  const picked = { ...old, unitOptionId: 'assault' }
  expect(sameLoggedCommand(old, picked)).toBe(true)
  expect(sameLoggedCommand(old, { ...picked, unitKey: 'u1' })).toBe(false)
  expect(sameLoggedCommand(picked, { ...picked, unitOptionId: 'another-option' })).toBe(false)
})

it('records a phase’s option on both attached members and preserves the other turn’s pick when cleared', () => {
  const army = builtRoster('Ultramarines', ['Intercessors', 'Captain'])
  army.roster.built.units[1]!.attachedTo = 'u0'
  const current = use('Assault Doctrine', { ruleRecord: 'ability:test.menu', unitKey: 'u0', unitOptionId: 'assault' })
  const start = opening()
  start[0] = [ALICE, army]
  const first: [string, Command][] = [...start, ...turns(4, ALICE), [ALICE, stored(current)]]
  const second: [string, Command][] = [...first, ...turns(2, ALICE), ...turns(4, BOB), [ALICE, stored(current)]]
  const clear = { ...current, option: null, unitOptionId: null }
  const chosen = reduceBattle(PLAYERS, log(...second))
  const cleared = reduceBattle(PLAYERS, log(...second, [ALICE, stored(clear)]))
  const picks = (state: typeof chosen) => state.players[0]!.choiceUses.map(({ unitKey, turn }) => [unitKey, turn])
  expect(picks(chosen)).toEqual([
    ['u0', ALICE],
    ['u1', ALICE],
    ['u0', BOB],
    ['u1', BOB],
  ])
  expect(picks(cleared)).toEqual([
    ['u0', ALICE],
    ['u1', ALICE],
  ])
  expect(validate(cleared, ALICE, clear)).toBe('nothing was picked this phase to take back')
})

it('folds a renamed menu’s correction without touching a namesake’s recorded use', () => {
  const ruleRecord = 'ability:space-marines.combat-doctrines'
  const namesake = 'ability:test.combat-doctrines'
  const state = after(
    [ALICE, stored(use('Tactical Doctrine', { ruleRecord }))],
    [ALICE, stored(use('Devastator Doctrine', { ruleRecord: namesake }))],
    [
      ALICE,
      stored({
        ...use('Assault Doctrine', { ruleRecord, corrects: { round: 1, option: 'Tactical Doctrine' } }),
        rule: 'Renamed Doctrines',
      }),
    ],
  )
  expect(state.players[0]!.choiceUses.map((entry) => [entry.ruleRecord, entry.option])).toEqual([
    [ruleRecord, 'Assault Doctrine'],
    [namesake, 'Devastator Doctrine'],
  ])
})

it('offers a frozen name-only copy with its recorded menu and keeps distinct record IDs apart', () => {
  const legacy: CombatRule = {
    id: 'unit:doctrines',
    name: doctrines.rule.name,
    source: 'Army rule',
    scope: 'unit',
    description: '',
    reading: {
      compiled: {
        choices: doctrines.options.map(({ label }) => ({ label, option: label, armyWide: true, effects: [] })),
        defaultChoice: 0,
      },
      legacy: [],
      legacyDefault: 0,
      roles: [],
    },
  }
  const recorded = { ...legacy, id: 'army:doctrines', vsDataId: 'space-marines.combat-doctrines' }
  const namesake = { ...legacy, id: 'army:test-doctrines', vsDataId: 'test.combat-doctrines' }
  const choices = armyWideChoices([{ rules: [legacy] }, { rules: [recorded, namesake] }])
  expect(choices.map(({ rule }) => rule.vsDataId)).toEqual([recorded.vsDataId, namesake.vsDataId])
})

describe('an army-wide pick used during the battle', () => {
  it('keeps each round’s use, and the latest for the army is its pick', () => {
    const state = after([ALICE, use('Devastator Doctrine')], ...turns(6, ALICE), ...turns(6, BOB), [ALICE, use('Tactical Doctrine')])
    expect([uses(state), doctrinesPick(state)]).toEqual([
      [
        ['Devastator Doctrine', 1, undefined],
        ['Tactical Doctrine', 2, undefined],
      ],
      ['Tactical Doctrine'],
    ])
  })

  it('replaces this round’s use with another option, and takes it back with none', () => {
    expect([
      uses(after([ALICE, use('Devastator Doctrine')], [ALICE, use('Tactical Doctrine')])),
      // The take-back goes through the stored JSON, so a schema that stops accepting a null option fails here.
      uses(after([ALICE, use('Devastator Doctrine')], [ALICE, commandSchema.parse(JSON.parse(JSON.stringify(use(null))))])),
      validate(after([ALICE, use('Devastator Doctrine')]), ALICE, use('Tactical Doctrine')),
    ]).toEqual([[['Tactical Doctrine', 1, undefined]], [], null])
  })

  it('keeps a unit’s own use apart from the army’s, and drops it when the list is corrected', () => {
    const state = after([ALICE, use('Devastator Doctrine')], [ALICE, use('Assault Doctrine', { unitKey: 'u0' })])
    const corrected = after(
      [ALICE, use('Devastator Doctrine')],
      [ALICE, use('Assault Doctrine', { unitKey: 'u0' })],
      [ALICE, builtRoster('Ultramarines', ['Intercessors', 'Captain'])],
    )
    expect([doctrinesPick(state), state.players[0]!.choiceUses.flatMap((each) => each.unitKey ?? []), uses(corrected)]).toEqual([
      ['Devastator Doctrine'],
      ['u0'],
      [['Devastator Doctrine', 1, undefined]],
    ])
  })

  // A Captain and the squad he leads share one line, which reads the round's newest use of either.
  it('reads one use a round across the units a line stands for, the newest, also once an older one is replaced', () => {
    const both: [string, Command][] = [
      [ALICE, use('Assault Doctrine', { unitKey: 'u0' })],
      [ALICE, use('Devastator Doctrine', { unitKey: 'u1' })],
    ]
    const read = (state: ReturnType<typeof after>) =>
      choiceUsesAcross(state.players[0]!.choiceUses, 'Combat Doctrines', ['u0', 'u1']).map(({ option, unitKey }) => [option, unitKey])
    expect([
      read(after(...both)),
      read(after(...both, [ALICE, use('Tactical Doctrine', { unitKey: 'u0' })])),
      // A later round's use by the other unit leaves this round's newest as it was.
      read(after(...both, ...turns(6, ALICE), ...turns(6, BOB), [ALICE, use('Tactical Doctrine', { unitKey: 'u0' })])),
    ]).toEqual([
      [['Devastator Doctrine', 'u1']],
      [['Tactical Doctrine', 'u0']],
      [
        ['Devastator Doctrine', 'u1'],
        ['Tactical Doctrine', 'u0'],
      ],
    ])
  })

  // Two abilities giving one unit a pick, as Master Tactician and Author of the Codex, name their source; a log from before names none.
  it('keeps each source’s use of a unit’s pick in a round apart, through the stored JSON, and one without a source replaces as before', () => {
    const sourced = (state: ReturnType<typeof after>) =>
      state.players[0]!.choiceUses.map(({ option, unitKey, source }) => [option, unitKey, source])
    const two: [string, Command][] = [
      [ALICE, stored(use('Tactical Doctrine', { unitKey: 'u0', source: 'Master Tactician' }))],
      [ALICE, stored(use('Assault Doctrine', { unitKey: 'u0', source: 'Author of the Codex' }))],
    ]
    expect([
      sourced(after([ALICE, use('Tactical Doctrine', { unitKey: 'u0' })], [ALICE, use('Assault Doctrine', { unitKey: 'u0' })])),
      sourced(after(...two)),
      sourced(after(...two, [ALICE, stored(use('Devastator Doctrine', { unitKey: 'u0', source: 'Master Tactician' }))])),
    ]).toEqual([
      [['Assault Doctrine', 'u0', undefined]],
      [
        ['Tactical Doctrine', 'u0', 'Master Tactician'],
        ['Assault Doctrine', 'u0', 'Author of the Codex'],
      ],
      [
        ['Assault Doctrine', 'u0', 'Author of the Codex'],
        ['Devastator Doctrine', 'u0', 'Master Tactician'],
      ],
    ])
  })

  it('reads each source’s pick of an attached unit under the member holding it, and corrects only the named source’s use', () => {
    const across = (state: ReturnType<typeof after>) =>
      choiceUsesAcross(state.players[0]!.choiceUses, 'Combat Doctrines', ['u0', 'u1']).map(({ option, unitKey, source }) => [
        option,
        unitKey,
        source,
      ])
    const twice: [string, Command][] = [
      [ALICE, use('Tactical Doctrine', { unitKey: 'u0', source: 'Master Tactician' })],
      [ALICE, use('Tactical Doctrine', { unitKey: 'u0', source: 'Author of the Codex' })],
    ]
    const corrected = after(...twice, [
      ALICE,
      use('Assault Doctrine', { unitKey: 'u0', source: 'Master Tactician', corrects: { round: 1, option: 'Tactical Doctrine' } }),
    ])
    expect([
      across(
        after(
          [ALICE, use('Tactical Doctrine', { unitKey: 'u0', source: 'Master Tactician' })],
          [ALICE, use('Assault Doctrine', { unitKey: 'u1', source: 'Author of the Codex' })],
        ),
      ),
      corrected.players[0]!.choiceUses.map(({ option, source }) => [option, source]),
    ]).toEqual([
      [
        ['Tactical Doctrine', 'u0', 'Master Tactician'],
        ['Assault Doctrine', 'u1', 'Author of the Codex'],
      ],
      [
        ['Assault Doctrine', 'Master Tactician'],
        ['Tactical Doctrine', 'Author of the Codex'],
      ],
    ])
  })

  // A rule allowing two at once, as Blessings of Khorne, sends the round's other use alongside; before, the second replaced the first.
  it('keeps an option used beside this round’s other, through the stored JSON, and takes one back while keeping the other', () => {
    const both: [string, Command][] = [
      [ALICE, use('Devastator Doctrine')],
      [
        ALICE,
        stored({ kind: 'use-army-choice', rule: 'Combat Doctrines', option: 'Tactical Doctrine', alongside: ['Devastator Doctrine'] }),
      ],
    ]
    const kept = stored({ kind: 'use-army-choice', rule: 'Combat Doctrines', option: null, alongside: ['Tactical Doctrine'] })
    expect([
      uses(after(...both)),
      uses(after(...both, [ALICE, kept])),
      validate(after(...both), ALICE, kept),
      validate(after(...both), ALICE, both[1]![1]),
    ]).toEqual([
      [
        ['Devastator Doctrine', 1, undefined],
        ['Tactical Doctrine', 1, undefined],
      ],
      [['Tactical Doctrine', 1, undefined]],
      null,
      'that option is already used this round',
    ])
  })

  // The datasheet shows the latest round's picks, so a press there in a round with none yet once carried an earlier pick in.
  it('records a datasheet press against this round’s uses, whichever round’s pick it shows', () => {
    const blessings = choiceOf('Blessings', ['Martial Excellence', 'Warp Blades', 'Total Carnage'], 2)
    const shown = ['Martial Excellence', 'Warp Blades']
    expect([
      datasheetChoiceChange(blessings, [], shown, [...shown, 'Total Carnage']),
      datasheetChoiceChange(blessings, [], shown, ['Warp Blades']),
      datasheetChoiceChange(blessings, shown, shown, [...shown, 'Total Carnage']),
      datasheetChoiceChange(blessings, shown, shown, ['Warp Blades']),
      datasheetChoiceChange(doctrines, ['Tactical Doctrine'], ['Tactical Doctrine'], ['Assault Doctrine']),
      // A use stored in an older spelling is the option the control shows, so pressing it off takes it back.
      datasheetChoiceChange(doctrines, ['TACTICAL DOCTRINE'], ['Tactical Doctrine'], []),
      datasheetChoiceChange(blessings, shown, shown, shown),
    ]).toEqual([
      { option: 'Total Carnage' },
      { option: 'Martial Excellence' },
      { option: 'Total Carnage', alongside: ['Warp Blades'] },
      { option: null, alongside: ['Warp Blades'] },
      { option: 'Assault Doctrine' },
      { option: null },
      null,
    ])
  })

  it('is taken back by undo', () => {
    const state = after([ALICE, use('Devastator Doctrine')], [ALICE, { kind: 'undo', target: 4 }])
    expect(uses(state)).toEqual([])
  })

  it('records an option already used in an earlier round again, as the player checks the rule’s limit', () => {
    const state = after([ALICE, use('Devastator Doctrine')], ...turns(6, ALICE), ...turns(6, BOB))
    expect(validate(state, ALICE, use('Devastator Doctrine'))).toBeNull()
  })

  it('refuses a use that changes nothing, a unit the army lacks, and one outside a running battle', () => {
    const state = after([ALICE, use('Devastator Doctrine')])
    expect([
      validate(state, ALICE, use('Devastator Doctrine')),
      // A command naming its own option among those it keeps uses that option once.
      validate(state, ALICE, {
        kind: 'use-army-choice',
        rule: 'Combat Doctrines',
        option: 'Devastator Doctrine',
        alongside: ['Devastator Doctrine'],
      }),
      validate(state, ALICE, use(null, { unitKey: 'u0' })),
      validate(state, ALICE, use('Assault Doctrine', { unitKey: 'nobody' })),
      validate(reduceBattle(PLAYERS, log(...opening().slice(0, 2))), ALICE, use('Devastator Doctrine')),
    ]).toEqual([
      'that option is already used this round',
      'that option is already used this round',
      'nothing was used this round to take back',
      'that is not one of your units',
      'the battle is not running',
    ])
  })

  it('stays with the army it names, so allies on a side keep their own', () => {
    const state = reduceBattle(
      [ALICE, BOB, CAROL],
      log(
        [ALICE, roster('Ultramarines')],
        [BOB, roster('Space Wolves')],
        [CAROL, roster('Dark Angels')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        [BOB, use('Tactical Doctrine', { playerId: CAROL })],
      ),
      [0, 1, 1],
    )
    expect(state.players.map((player) => player.choiceUses.length)).toEqual([0, 0, 1])
  })
})

describe('the moment, the dice and the corrections of an army-wide pick', () => {
  const moments = (state: ReturnType<typeof after>) =>
    state.players[0]!.choiceUses.map(({ option, round, phase, turn, rolled }) => [option, round, phase, turn, rolled])
  const twoRounds = (): [string, Command][] => [
    [ALICE, stored(use('Devastator Doctrine', { rolled: true }))],
    ...turns(6, ALICE),
    ...turns(6, BOB),
    [ALICE, use('Tactical Doctrine')],
  ]

  // Blood Tithe can be bought in both Command phases of one round, so each use keeps the moment it was recorded in.
  it('keeps the turn and phase of each use and whether it was rolled, and one kept beside a later use keeps its own', () => {
    const state = after(
      [ALICE, stored(use('Devastator Doctrine', { rolled: true }))],
      ...turns(6, ALICE),
      [ALICE, stored(use('Tactical Doctrine', { alongside: ['Devastator Doctrine'], rolled: false }))],
      [BOB, { kind: 'advance' }],
      [ALICE, use('Assault Doctrine', { alongside: ['Tactical Doctrine'] })],
    )
    // A queued command may keep an option another device took back since: it comes back in this moment, without the dice.
    const revived = after([ALICE, stored(use('Tactical Doctrine', { alongside: ['Devastator Doctrine'], rolled: true }))])
    expect([moments(state), moments(revived)]).toEqual([
      [
        ['Tactical Doctrine', 1, 'command', BOB, false],
        ['Assault Doctrine', 1, 'movement', BOB, undefined],
      ],
      [
        ['Devastator Doctrine', 1, 'command', ALICE, undefined],
        ['Tactical Doctrine', 1, 'command', ALICE, true],
      ],
    ])
  })

  it('corrects an earlier round’s use where it stands, in its own moment, and takes one back, through the stored JSON', () => {
    const corrected = after(...twoRounds(), [
      ALICE,
      stored(use('Assault Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: false })),
    ])
    const unsaid = after(...twoRounds(), [
      ALICE,
      stored(use('Assault Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine' } })),
    ])
    const takenBack = after(...twoRounds(), [ALICE, stored(use(null, { corrects: { round: 1, option: 'Devastator Doctrine' } }))])
    expect([moments(corrected), doctrinesPick(corrected), moments(unsaid)[0], moments(takenBack)]).toEqual([
      [
        ['Assault Doctrine', 1, 'command', ALICE, false],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
      ],
      ['Tactical Doctrine'],
      ['Assault Doctrine', 1, 'command', ALICE, undefined],
      [['Tactical Doctrine', 2, 'command', ALICE, undefined]],
    ])
  })

  it('refuses a correction of a use never recorded or of a round not played, to an option used then, or keeping others', () => {
    const state = after(...twoRounds())
    const fix = (option: string | null, round: number, extra: UseExtra = {}) =>
      validate(state, ALICE, use(option, { corrects: { round, option: 'Devastator Doctrine' }, ...extra }))
    expect([
      fix('Assault Doctrine', 1),
      fix('Assault Doctrine', 2),
      fix('Assault Doctrine', 1, { unitKey: 'u0' }),
      fix('Assault Doctrine', 3),
      fix('Devastator Doctrine', 1, { rolled: true }),
      // The same option corrects only the dice, here from rolled to chosen or to unsaid.
      fix('Devastator Doctrine', 1, { rolled: false }),
      fix('Devastator Doctrine', 1),
      validate(
        after(...twoRounds().slice(0, 1), [ALICE, use('Tactical Doctrine', { alongside: ['Devastator Doctrine'] })]),
        ALICE,
        use('Tactical Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine' } }),
      ),
      fix('Assault Doctrine', 1, { alongside: ['Tactical Doctrine'] }),
    ]).toEqual([
      null,
      'Devastator Doctrine was not used that round',
      'Devastator Doctrine was not used that round',
      'that round has not been played yet',
      'that use is already recorded so',
      null,
      null,
      'that option is already used that round',
      'a correction changes one use and keeps no others beside it',
    ])
  })

  // A reader before `missed` or `completes` on a pick strips it, as the schema keeps no field it doesn't know.
  const older = (command: Command): Command => {
    if (command.kind !== 'use-army-choice') return command
    const { missed: _missed, corrects, ...rest } = command
    if (!corrects) return rest
    const { completes: _completes, ...named } = corrects
    return { ...rest, corrects: named }
  }
  const late = (option: string, round: number, phase: 'command' | 'movement' | 'shooting', turn: string, extra: UseExtra = {}) =>
    stored(use(option, { missed: { round, phase, turn }, ...extra }))

  it('records a use the player forgot at its own earlier moment, among the others in order, which an older reader puts in this one', () => {
    // Rolled beside a chosen one, as Experimental Augmentations' second, and bought in the other Command phase, as Blood Tithe.
    const state = after(...twoRounds(), [ALICE, late('Assault Doctrine', 1, 'command', BOB, { rolled: true })])
    const before = after(...twoRounds(), [ALICE, late('Assault Doctrine', 1, 'movement', ALICE)])
    // One recorded late at a moment that already has a use goes after it.
    const beside = after(...twoRounds(), [ALICE, late('Assault Doctrine', 1, 'command', ALICE)])
    expect([
      moments(state),
      moments(before),
      moments(beside),
      moments(after(...twoRounds(), [ALICE, older(late('Assault Doctrine', 1, 'command', BOB, { rolled: true }))])),
    ]).toEqual([
      [
        ['Devastator Doctrine', 1, 'command', ALICE, true],
        ['Assault Doctrine', 1, 'command', BOB, true],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
      ],
      [
        ['Devastator Doctrine', 1, 'command', ALICE, true],
        ['Assault Doctrine', 1, 'movement', ALICE, undefined],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
      ],
      [
        ['Devastator Doctrine', 1, 'command', ALICE, true],
        ['Assault Doctrine', 1, 'command', ALICE, undefined],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
      ],
      [
        ['Devastator Doctrine', 1, 'command', ALICE, true],
        ['Assault Doctrine', 2, 'command', ALICE, true],
      ],
    ])
  })

  it('moves a use recorded at the wrong moment to its own, which an older reader leaves where it was', () => {
    const moved = stored(
      use('Devastator Doctrine', {
        corrects: { round: 1, option: 'Devastator Doctrine' },
        missed: { round: 1, phase: 'command', turn: BOB },
        rolled: true,
      }),
    )
    expect([moments(after(...twoRounds(), [ALICE, moved])), moments(after(...twoRounds(), [ALICE, older(moved)]))]).toEqual([
      [
        ['Devastator Doctrine', 1, 'command', BOB, true],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
      ],
      moments(after(...twoRounds())),
    ])
  })

  // Another rule's use can stand before a rule's earlier one, as a press moves a round's uses last when they change.
  it('keeps a rule’s uses in the order of their moments where another rule’s stand among them', () => {
    const shooting: [string, Command][] = [
      [ALICE, use('Devastator Doctrine')],
      [ALICE, { kind: 'advance' }],
      [ALICE, { kind: 'advance' }],
    ]
    const hunting: [string, Command][] = [
      ...shooting,
      [ALICE, { kind: 'use-army-choice', rule: 'Oath of Moment', option: 'Hunt' }],
      [ALICE, use('Tactical Doctrine', { alongside: ['Devastator Doctrine'] })],
    ]
    const state = after(...hunting, [ALICE, late('Assault Doctrine', 1, 'movement', ALICE)])
    expect(state.players[0]!.choiceUses.map(({ option, phase }) => [option, phase])).toEqual([
      ['Hunt', 'shooting'],
      ['Devastator Doctrine', 'command'],
      ['Assault Doctrine', 'movement'],
      ['Tactical Doctrine', 'shooting'],
    ])
    // The other rule's late use goes before its own later one, past this rule's that stand between them.
    const otherLate = after(...hunting, [
      ALICE,
      stored({ kind: 'use-army-choice', rule: 'Oath of Moment', option: 'Stalk', missed: { round: 1, phase: 'movement', turn: ALICE } }),
    ])
    // A unit's use that stands before the army's, as a press moves the army's last, never places the army's late one.
    const pastUnit = after(
      ...shooting,
      [ALICE, use('Assault Doctrine', { unitKey: 'u0' })],
      [ALICE, use('Tactical Doctrine', { alongside: ['Devastator Doctrine'] })],
      [ALICE, late('Assault Doctrine', 1, 'movement', ALICE)],
    )
    // A late use that no use of its rule follows goes last.
    const last = after(...twoRounds(), [ALICE, { kind: 'advance' }], [ALICE, late('Assault Doctrine', 2, 'command', ALICE)])
    expect([
      choiceUsesOf(otherLate.players[0]!.choiceUses, 'Oath of Moment').map(({ option, phase }) => [option, phase]),
      choiceUsesOf(pastUnit.players[0]!.choiceUses, 'Combat Doctrines').map(({ option, phase }) => [option, phase]),
      moments(last),
    ]).toEqual([
      [
        ['Stalk', 'movement'],
        ['Hunt', 'shooting'],
      ],
      [
        ['Devastator Doctrine', 'command'],
        ['Assault Doctrine', 'movement'],
        ['Tactical Doctrine', 'shooting'],
      ],
      [
        ['Devastator Doctrine', 1, 'command', ALICE, true],
        ['Tactical Doctrine', 2, 'command', ALICE, undefined],
        ['Assault Doctrine', 2, 'command', ALICE, undefined],
      ],
    ])
  })

  it('marks a use completed in the round it is, keeping it where it stands, which an older reader leaves as it was', () => {
    const complete = stored(
      use('Devastator Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine', completes: true }, rolled: true }),
    )
    const state = after(...twoRounds(), [ALICE, complete])
    const completion = (at: ReturnType<typeof after>) => at.players[0]!.choiceUses.map(({ option, completed }) => [option, completed])
    const moved = late('Devastator Doctrine', 1, 'command', BOB, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true })
    expect([
      completion(state),
      completion(after(...twoRounds(), [ALICE, complete], [ALICE, moved])),
      moments(state),
      moments(after(...twoRounds(), [ALICE, older(complete)])),
    ]).toEqual([
      [
        ['Devastator Doctrine', 2],
        ['Tactical Doctrine', undefined],
      ],
      [
        ['Devastator Doctrine', 2],
        ['Tactical Doctrine', undefined],
      ],
      moments(after(...twoRounds())),
      moments(after(...twoRounds())),
    ])
  })

  it('refuses a late use already recorded that round or not yet played, and a completion of none, again, or with other dice', () => {
    const state = after(...twoRounds())
    const check = (command: Command) => validate(state, ALICE, command)
    const complete = (option: string, extra: UseExtra = {}) => use(option, { corrects: { round: 1, option, completes: true }, ...extra })
    const completed = after(...twoRounds(), [ALICE, complete('Devastator Doctrine', { rolled: true })])
    expect([
      check(late('Assault Doctrine', 1, 'shooting', BOB)),
      check(late('Devastator Doctrine', 1, 'shooting', BOB)),
      check(late('Assault Doctrine', 2, 'movement', ALICE)),
      check(late('Assault Doctrine', 1, 'command', CAROL)),
      check(late('Assault Doctrine', 1, 'command', BOB, { alongside: ['Devastator Doctrine'] })),
      check(late('Assault Doctrine', 1, 'command', BOB, { corrects: { round: 1, option: 'Tactical Doctrine' } })),
      check(late('Devastator Doctrine', 1, 'command', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true })),
      // A move that changes only the phase or only the dice is a change.
      check(late('Devastator Doctrine', 1, 'movement', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true })),
      check(late('Devastator Doctrine', 1, 'command', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: false })),
      check(late('Assault Doctrine', 2, 'command', ALICE)),
      check(stored(use(null, { missed: { round: 1, phase: 'command', turn: BOB } }))),
      // A move may name this moment, as a pick recorded in the other player's Command phase belongs in this one, but no later.
      check(late('Devastator Doctrine', 2, 'command', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true })),
      check(late('Devastator Doctrine', 2, 'movement', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true })),
      // A unit's own pick, recorded late or moved, until unit picks have their own limits.
      check(late('Assault Doctrine', 1, 'command', BOB, { unitKey: 'u0' })),
      check(late('Assault Doctrine', 1, 'command', BOB, { unitKey: 'u0', corrects: { round: 1, option: 'Assault Doctrine' } })),
      check(complete('Devastator Doctrine', { rolled: true })),
      check(complete('Assault Doctrine')),
      check(complete('Devastator Doctrine')),
      validate(completed, ALICE, complete('Devastator Doctrine', { rolled: true })),
      check(use('Assault Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine', completes: true }, rolled: true })),
      check(complete('Devastator Doctrine', { rolled: true, alongside: ['Tactical Doctrine'] })),
      check(complete('Devastator Doctrine', { rolled: true, missed: { round: 1, phase: 'command', turn: BOB } })),
      check(use('Devastator Doctrine', { corrects: { round: 3, option: 'Devastator Doctrine', completes: true }, rolled: true })),
      // Completed in round 2, it moves within the rounds up to then alone.
      ...[3, 2].map((round) =>
        validate(
          after(
            ...twoRounds(),
            [ALICE, complete('Devastator Doctrine', { rolled: true })],
            ...turns(6, ALICE),
            ...turns(6, BOB),
            ...turns(6, ALICE),
            ...turns(6, BOB),
          ),
          ALICE,
          late('Devastator Doctrine', round, 'command', ALICE, { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: true }),
        ),
      ),
    ]).toEqual([
      null,
      'that option is already used that round',
      'a use recorded late belongs to an earlier moment of this battle',
      'a use recorded late belongs to an earlier moment of this battle',
      'a use recorded late names one option and keeps no others beside it',
      'Tactical Doctrine was not used that round',
      'that use is already recorded so',
      null,
      null,
      'a use recorded late belongs to an earlier moment of this battle',
      'a use recorded late names one option and keeps no others beside it',
      null,
      'a use moves to this moment or an earlier one',
      'a unit’s own use is recorded only as it happens',
      'a unit’s own use is recorded only as it happens',
      null,
      'Assault Doctrine was not used that round',
      'a completion keeps how the use was picked',
      'Devastator Doctrine is already completed',
      'a completion names the use it completes and nothing else',
      'a completion names the use it completes and nothing else',
      'a completion names the use it completes and nothing else',
      'that round has not been played yet',
      'a completed use belongs to a round before it was completed',
      null,
    ])
  })
})

describe('which picks the battle records for the army', () => {
  const kept = (...labels: string[]) => ({ ...doctrines, together: { labels, source: 'Adept of the Codex' } })

  it('still records the army’s pick for a unit another rule keeps one option active for', () =>
    expect([recordsArmyUses(doctrines), recordsArmyUses(kept('Tactical Doctrine'))]).toEqual([true, true]))

  it('records none where another rule keeps every option active together', () =>
    expect(recordsArmyUses(kept('Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine'))).toBe(false))

  // Transcendent Cogitation activates both Doctrina Imperatives for one unit it targets, so only those units hold it.
  it('offers the army no option a Stratagem one of its units holds makes active together, whichever unit comes first', () => {
    const bothStances: CombatRule = {
      id: 'stratagem:both-stances',
      name: 'Both Stances',
      source: 'Stratagem',
      scope: 'stratagem',
      description: '',
      reading: {
        compiled: {
          choices: [
            { label: 'Active', effects: [{ role: 'attacker', phases: ['ranged', 'melee'], activates: ['Hold Stance', 'Advance Stance'] }] },
          ],
          defaultChoice: 0,
        },
        legacy: [],
        legacyDefault: 0,
        roles: ['attacker'],
      },
    }
    const labels = (units: { rules: CombatRule[] }[]) =>
      armyWideChoices(units).map(({ rule, options }) => [rule.name, options.map(({ label }) => label)])
    const target = { rules: [battleStancesFixture, bothStances] }
    const other = { rules: [battleStancesFixture] }
    expect([labels([target, other]), labels([other, target])]).toEqual([
      [['Battle Stances', ['Hold Stance', 'Advance Stance']]],
      [['Battle Stances', ['Hold Stance', 'Advance Stance']]],
    ])
  })
})

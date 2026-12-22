import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle, validate } from './battle'
import {
  armyChoicePicks,
  armyWideChoices,
  choiceUsesAcross,
  choiceUseUnits,
  datasheetChoiceChange,
  recordsArmyUses,
  unitChoicePicks,
  unitChoicePress,
} from './armyChoiceUses'
import { type BattleChoice, battleChoices } from './battleChoices'
import type { CombatRule } from './combatRules'
import { ALICE, BOB, CAROL, PLAYERS, builtRoster, log, roster, turns } from './battle.fixtures'
import { commandSchema } from './commands'

const use = (option: string | null, extra: { unitKey?: string; playerId?: string } = {}): Command => ({
  kind: 'use-army-choice',
  rule: 'Combat Doctrines',
  option,
  ...extra,
})
const stances: CombatRule = {
  id: 'army:stances',
  name: 'Battle Stances',
  source: 'Army rule',
  scope: 'unit',
  description:
    'At the start of the battle round, you can select one of the Battle Stances below. Until the end of the battle round, that Battle Stance is active for your army, and all units from your army that have the Battle Stances ability gain the relevant abilities shown below.\n\n### HOLD STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[HEAVY]** ability.\n\n### ADVANCE STANCE\n\n■ Add 1 to the Toughness characteristic of models in this unit.',
}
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

const opening = (): [string, Command][] => [
  [ALICE, builtRoster('Ultramarines', ['Captain', 'Intercessors'])],
  [BOB, roster('Tyranids')],
  [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
]
const after = (...entries: [string, Command][]) => reduceBattle(PLAYERS, log(...opening(), ...entries))
const uses = (state: ReturnType<typeof after>) => state.players[0]!.choiceUses.map(({ option, round, unitKey }) => [option, round, unitKey])

describe('an army-wide pick used during the battle', () => {
  it('keeps each round’s use, and the latest for the army is its pick', () => {
    const state = after([ALICE, use('Devastator Doctrine')], ...turns(6, ALICE), ...turns(6, BOB), [ALICE, use('Tactical Doctrine')])
    expect([uses(state), armyChoicePicks(state.players[0]!.choiceUses, 'Combat Doctrines')]).toEqual([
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
    expect([
      armyChoicePicks(state.players[0]!.choiceUses, 'Combat Doctrines'),
      choiceUseUnits(state.players[0]!.choiceUses, 'Combat Doctrines'),
      uses(corrected),
    ]).toEqual([['Devastator Doctrine'], ['u0'], [['Devastator Doctrine', 1, undefined]]])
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

  // A rule allowing two at once, as Blessings of Khorne, sends the round's other use alongside; before, the second replaced the first.
  it('keeps an option used beside this round’s other, through the stored JSON, and takes one back while keeping the other', () => {
    const stored = (command: Command) => commandSchema.parse(JSON.parse(JSON.stringify(command)))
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
    const choice = (labels: string[], limit: number) =>
      ({
        rule: { name: 'Blessings' },
        options: labels.map((label) => ({ label, effects: [] })),
        armyWide: true,
        limit,
      }) as unknown as BattleChoice
    const blessings = choice(['Martial Excellence', 'Warp Blades', 'Total Carnage'], 2)
    const doctrines = choice(['Tactical Doctrine', 'Assault Doctrine'], 1)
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

  // Transcendent Cogitation makes both Doctrina Imperatives active for the one unit it targets, never for the army.
  it('records a Stratagem’s option pressed on a unit’s datasheet for that unit, leaving the army’s pick and other units’', () => {
    const rule = 'Battle Stances'
    const stance = (change: { option: string | null }, unitKey?: string): Command => ({
      kind: 'use-army-choice',
      rule,
      ...change,
      ...(unitKey === undefined ? {} : { unitKey }),
    })
    const held: [string, Command] = [ALICE, stance({ option: 'Hold Stance' })]
    const card = battleChoices([stances, bothStances])[0]!
    const army = armyWideChoices([{ rules: [stances, bothStances] }])[0]
    const read = (state: ReturnType<typeof after>, unitKey: string) => ({
      uses: state.players[0]!.choiceUses,
      round: state.round,
      unitKeys: [unitKey],
    })
    const before = read(after(held), 'u0')
    const press = unitChoicePress(card, army, before, unitChoicePicks(card, army, before), ['Both · Both Stances'])!
    const state = after(held, [ALICE, stance(press.change, press.unitKey)])
    expect([
      armyChoicePicks(state.players[0]!.choiceUses, rule),
      unitChoicePicks(card, army, read(state, 'u1')),
      unitChoicePicks(card, army, read(state, 'u0')),
    ]).toEqual([['Hold Stance'], ['Hold Stance'], ['Both · Both Stances']])
    // The army's Hold Stance shows unpressed on that card, so pressing it there must not take it back for the army.
    const holding = read(state, 'u0')
    const again = unitChoicePress(card, army, holding, unitChoicePicks(card, army, holding), ['Hold Stance'])!
    const pressed = after(held, [ALICE, stance(press.change, press.unitKey)], [ALICE, stance(again.change, again.unitKey)])
    expect([armyChoicePicks(pressed.players[0]!.choiceUses, rule), unitChoicePicks(card, army, read(pressed, 'u0'))]).toEqual([
      ['Hold Stance'],
      ['Hold Stance'],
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

describe('which picks the battle records for the army', () => {
  const doctrines = (together?: string[]) =>
    ({
      rule: { name: 'Combat Doctrines' },
      options: ['Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine'].map((label) => ({ label, effects: [] })),
      armyWide: true,
      limit: 1,
      ...(together ? { together: { labels: together, source: 'Adept of the Codex' } } : {}),
    }) as unknown as BattleChoice

  it('still records the army’s pick for a unit another rule keeps one option active for', () =>
    expect([recordsArmyUses(doctrines()), recordsArmyUses(doctrines(['Tactical Doctrine']))]).toEqual([true, true]))

  it('records none where another rule keeps every option active together', () =>
    expect(recordsArmyUses(doctrines(['Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine']))).toBe(false))

  // Transcendent Cogitation activates both Doctrina Imperatives for one unit it targets, so only those units hold it.
  it('offers the army no option a Stratagem one of its units holds makes active together, whichever unit comes first', () => {
    const labels = (units: { rules: CombatRule[] }[]) =>
      armyWideChoices(units).map(({ rule, options }) => [rule.name, options.map(({ label }) => label)])
    const target = { rules: [stances, bothStances] }
    const other = { rules: [stances] }
    expect([labels([target, other]), labels([other, target])]).toEqual([
      [['Battle Stances', ['Hold Stance', 'Advance Stance']]],
      [['Battle Stances', ['Hold Stance', 'Advance Stance']]],
    ])
  })
})

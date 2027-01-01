import { describe, expect, it } from 'vitest'
import type { ArmyChoiceUse, PlayerId, UnitState } from '../../../core/battle'
import type { BattleChoicePick, ChoiceMoment, ChoiceSelection, StratagemChoicePick } from '../../../core/battleChoices'
import type { BattleView } from '../../../core/battleView'
import { type CombatRule, type CombatRuleChoice, withBattlePicks } from '../../../core/combatRules'
import { battleUnitPicks } from './battlePicks'

const ALICE = 'alice' as PlayerId
const BOB = 'bob' as PlayerId
const DOCTRINES = 'Combat Doctrines'
const [ASSAULT, DEVASTATOR, TACTICAL] = ['Assault Doctrine', 'Devastator Doctrine', 'Tactical Doctrine'] as const

const doctrines: CombatRule = {
  id: 'doctrines',
  name: DOCTRINES,
  source: 'Adeptus Astartes',
  scope: 'unit',
  description: '',
  reading: {
    compiled: {
      choices: [ASSAULT, DEVASTATOR, TACTICAL].map((option): CombatRuleChoice => ({
        label: option,
        option,
        armyWide: true,
        effects: [{ role: 'attacker', phases: ['ranged'], keyword: option }],
      })),
      defaultChoice: 0,
    },
    legacy: [],
    legacyDefault: 0,
    roles: ['attacker'],
  },
}
const until = { rule: DOCTRINES, lasts: 'next-own-command-phase' } as const
const acumen: BattleChoicePick = { ...until, source: 'Strategic Acumen', to: 'unit', with: 'replaces' }
const tactician: BattleChoicePick = { ...until, source: 'Master Tactician', to: 'selected-friendly', with: 'replaces' }
const author: BattleChoicePick = { ...until, source: 'Author of the Codex', to: 'selected-friendly', with: 'adds' }
const adaptive: StratagemChoicePick = {
  ...until,
  source: 'Adaptive Strategy',
  to: 'target',
  with: 'replaces',
  stratagem: 'adaptive-strategy',
  stratagemLimit: 'phase',
}

const SQUAD = '0-squad'
const CAPTAIN = '1-captain'
const CALGAR = '2-calgar'
const units = [
  { key: SQUAD, entryId: 'squad', name: 'Intercessor Squad' },
  { key: CAPTAIN, entryId: 'captain', name: 'Captain' },
  { key: CALGAR, entryId: 'calgar', name: 'Marneus Calgar' },
].map((unit) => ({ ...unit, destroyed: false }) as UnitState)
const combatants = [undefined, [acumen], [tactician, author]].map((picks) => ({
  rules: [doctrines],
  selected: { keywords: ['Infantry'] },
  ...(picks ? { battleChoicePicks: picks } : {}),
}))
const use = (option: string, over: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule: DOCTRINES,
  option,
  round: 2,
  phase: 'command',
  turn: ALICE,
  ...over,
})

/** The doctrines each unit fights under with these uses recorded, in Alice's Shooting phase of round 2. */
function projectedPicks(choiceUses: ArmyChoiceUse[] | undefined, over: Partial<UnitState>[] = [], read = combatants) {
  const player = {
    id: ALICE,
    side: 0,
    choiceUses,
    units: units.map((unit, at) => ({ ...unit, ...over[at] })),
    roster: { name: 'Army', text: '', built: { picks: units.map(({ entryId }) => ({ entryId })) } },
  } as unknown as BattleView['players'][number]
  const view = {
    status: 'playing',
    round: 2,
    phase: 'shooting',
    activePlayerId: ALICE,
    firstPlayerId: ALICE,
    players: [player, { id: BOB, side: 1 }],
  } as unknown as BattleView
  return battleUnitPicks(view, player, read, [adaptive])
}

const fought = (...args: Parameters<typeof projectedPicks>) => {
  const picks = projectedPicks(...args)
  return units.map(({ key }) => picks[key]?.find(({ rule }) => rule === DOCTRINES)?.options)
}

it('starts only the recorded menu on its pick after a rename, even when another menu has its old name', () => {
  const recordId = 'space-marines.combat-doctrines'
  const renamed = { ...doctrines, name: 'A new name', vsDataId: recordId }
  const namesake = { ...doctrines, vsDataId: 'another-faction.combat-doctrines' }
  const read = combatants.map((unit) => ({ ...unit, rules: [renamed, namesake] }))
  const picks = projectedPicks([use(TACTICAL, { ruleRecord: `ability:${recordId}` })], [], read)
  expect(withBattlePicks(read[0]!.rules, picks[SQUAD]).map((rule) => rule.battlePick?.options)).toEqual([[TACTICAL], undefined])
})

it('gives the simulator only this unit’s typed option for the phase being played', () => {
  const ruleRecord = 'ability:test.unit-menu'
  const named = doctrines.reading!.compiled!
  const menu: CombatRule = {
    ...doctrines,
    choiceRuleRecord: ruleRecord,
    recordsUnitOption: true,
    reading: {
      ...doctrines.reading!,
      compiled: {
        ...named,
        choices: named.choices.map(({ armyWide: _armyWide, ...choice }, index) => ({
          ...choice,
          optionId: `stance-${index}`,
          optionRuleRecord: ruleRecord,
        })),
      },
    },
  }
  const read = combatants.map((unit) => ({ ...unit, rules: [menu] }))
  const picks = projectedPicks(
    [
      use('Previous phase', { unitKey: SQUAD, ruleRecord, unitOptionId: 'stance-0' }),
      use('Previous label', { unitKey: CAPTAIN, phase: 'shooting', ruleRecord, unitOptionId: 'stance-2' }),
    ],
    [],
    read,
  )
  expect(picks).toEqual({
    [CAPTAIN]: [{ rule: DOCTRINES, ruleRecord, options: [TACTICAL], selections: [{ label: TACTICAL, optionId: 'stance-2', ruleRecord }] }],
  })
  const compiled = menu.reading!.compiled!
  const renamed: CombatRule = {
    ...menu,
    reading: {
      ...menu.reading!,
      compiled: {
        ...compiled,
        choices: compiled.choices.map((choice) =>
          choice.optionId === 'stance-2' ? { ...choice, label: 'Renamed Tactical Doctrine', option: 'Renamed Tactical Doctrine' } : choice,
        ),
      },
    },
  }
  expect(withBattlePicks([renamed], picks[CAPTAIN])[0]?.battlePick?.effects).toEqual(compiled.choices[2]!.effects)
})

describe('the options each unit of a battle’s simulator fights under', () => {
  it('are the army’s pick', () => expect(fought([use(TACTICAL)])).toEqual([[TACTICAL], [TACTICAL], [TACTICAL]]))

  it('are the unit’s own pick in place of the army’s', () =>
    expect(fought([use(TACTICAL), use(ASSAULT, { unitKey: CAPTAIN, source: 'Strategic Acumen' })])).toEqual([
      [TACTICAL],
      [ASSAULT],
      [TACTICAL],
    ]))

  it('are another unit’s pick, in the army’s place or beside it', () =>
    expect([
      fought([use(TACTICAL), use(DEVASTATOR, { unitKey: SQUAD, source: 'Master Tactician' })])[0],
      fought([use(TACTICAL), use(DEVASTATOR, { unitKey: SQUAD, source: 'Author of the Codex' })])[0],
    ]).toEqual([[DEVASTATOR], [TACTICAL, DEVASTATOR]]))

  it('are a Stratagem’s pick', () =>
    expect(fought([use(TACTICAL), use(ASSAULT, { unitKey: SQUAD, source: 'Adaptive Strategy' })])[0]).toEqual([ASSAULT]))

  it('are one pick for a whole attached unit, whichever member it was recorded under', () =>
    expect(
      fought([use(TACTICAL), use(ASSAULT, { unitKey: CAPTAIN, source: 'Strategic Acumen' })], [{}, { attachedTo: SQUAD }]).slice(0, 2),
    ).toEqual([[ASSAULT], [ASSAULT]]))

  it('return to the army’s pick once the unit’s own has ended', () =>
    expect(fought([use(ASSAULT, { round: 1, unitKey: CAPTAIN, source: 'Strategic Acumen' }), use(TACTICAL)])[1]).toEqual([TACTICAL]))

  it('leave out an option a fallen leader’s rule kept on, which the list as fielded still reads', () => {
    const adept: CombatRule = {
      ...doctrines,
      id: 'adept',
      name: 'Adept of the Codex',
      reading: {
        ...doctrines.reading!,
        compiled: {
          choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], activates: [TACTICAL] }] }],
          defaultChoice: 1,
        },
      },
    }
    const led = combatants.map((combatant, at) => (at ? combatant : { ...combatant, rules: [doctrines, adept] }))
    expect(fought([use(DEVASTATOR)], [{}, { attachedTo: SQUAD, destroyed: true }], led)[0]).toEqual([DEVASTATOR])
  })

  it('are none where nothing was recorded, as from an older server’s view', () =>
    expect([fought([]), fought(undefined)]).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ]))
})

// Each rule's options and frozen limits as VS Data 1.4.0's records give them.
const roundStart = (extra: object = {}) => ({ moment: 'round-start', phase: null, turn: 'either', ...extra }) as unknown as ChoiceMoment
const LIMITED: Record<string, { options: string[]; picks?: number; selection: ChoiceSelection }> = {
  'Harbingers of Dread': {
    options: ['N/A - Deathly Terror (Aura)', '1 - Despair (Aura)', '2 - Doom', '3 - Darkness', '4 - Dismay (Aura)'],
    picks: 2,
    selection: {
      choose: 1,
      roll: { count: 2, spends: true, duplicates: 'rerolled' },
      at: [roundStart({ rounds: [1, 2, 4] })],
      repeat: 'once-per-battle',
      lasts: 'battle',
      stacks: true,
      starts: ['N/A - Deathly Terror (Aura)'],
    },
  },
  'Blessings of Khorne': {
    options: ['Martial Excellence', 'Warp Blades', 'Decapitating Strikes'],
    picks: 2,
    selection: { choose: 2, at: [roundStart()], repeat: 'free', lasts: 'battle-round' },
  },
  'Hyper-adaptations': {
    options: ['Swarming Instincts', 'Hyper-aggression'],
    selection: { choose: 1, at: [roundStart({ firstRoundOnly: true })], repeat: 'free', lasts: 'battle' },
  },
}

/** What one unit fights under of `rule` in Alice's Shooting phase of round 2, with the limits her list froze. */
function foughtUnder(rule: string, choiceUses: ArmyChoiceUse[]) {
  const { options, picks, selection } = LIMITED[rule]!
  const army: CombatRule = {
    ...doctrines,
    id: rule,
    name: rule,
    reading: {
      ...doctrines.reading!,
      compiled: {
        choices: options.map((option): CombatRuleChoice => ({ label: option, option, armyWide: true, effects: [] })),
        defaultChoice: 0,
      },
      ...(picks ? { picks } : {}),
    },
  }
  const player = {
    id: ALICE,
    side: 0,
    choiceUses,
    units: [units[0]!],
    roster: { name: 'Army', text: '', built: { picks: [{ entryId: 'squad' }], choiceLimits: [{ rule, selection }] } },
  } as unknown as BattleView['players'][number]
  const view = {
    status: 'playing',
    round: 2,
    phase: 'shooting',
    activePlayerId: ALICE,
    firstPlayerId: ALICE,
    players: [player, { id: BOB, side: 1 }],
  } as unknown as BattleView
  return battleUnitPicks(view, player, [{ rules: [army], selected: { keywords: ['Infantry'] } }], [])[SQUAD]?.find(
    (pick) => pick.rule === rule,
  )?.options
}

describe('the army’s picks a battle’s simulator starts on, as the panel shows them under the list’s limits', () => {
  const at = (rule: string, option: string, round: number, extra: Partial<ArmyChoiceUse> = {}) => use(option, { rule, round, ...extra })

  it('are both of Harbingers of Dread’s picks in round 2, as they build up', () =>
    expect(
      foughtUnder('Harbingers of Dread', [
        at('Harbingers of Dread', '2 - Doom', 1, { rolled: false }),
        at('Harbingers of Dread', '3 - Darkness', 2, { rolled: false }),
      ]),
    ).toEqual(['N/A - Deathly Terror (Aura)', '2 - Doom', '3 - Darkness']))

  it('leave out a pick that lasted its round once the next has begun', () =>
    expect(
      foughtUnder('Blessings of Khorne', [at('Blessings of Khorne', 'Martial Excellence', 1), at('Blessings of Khorne', 'Warp Blades', 1)]),
    ).toBeUndefined())

  it('keep the valid pick over one synced past the limits', () =>
    expect(
      foughtUnder('Hyper-adaptations', [
        at('Hyper-adaptations', 'Swarming Instincts', 1),
        at('Hyper-adaptations', 'Hyper-aggression', 2, { overLimit: 'locked' }),
      ]),
    ).toEqual(['Swarming Instincts']))
})

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { BattleChoice, BattleChoicePick } from '../../../core/battleChoices'
import type { CombatRule } from '../../../core/combatRules'
import type { Army } from '../../sides'
import { combatantDatasheetsQuery, setupPriceQuery } from '../../queries'
import { normalisePicks } from '../rosters/rosterPicks'
import { ArmyChoiceUses } from './ArmyChoiceUses'
import { type ChoiceUnitLine, choiceUnitsOf, shownChoiceLines } from './choiceUnits'

const doctrines: CombatRule = {
  id: 'army:doctrines',
  name: 'Battle Stances',
  source: 'Army rule',
  scope: 'unit',
  description:
    'At the start of the battle round, you can select one of the Battle Stances below. Until the end of the battle round, that Battle Stance is active for your army, and all units from your army that have the Battle Stances ability gain the relevant abilities shown below.\n\n### HOLD STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[HEAVY]** ability.\n\n### ADVANCE STANCE\n\n■ Add 1 to the Toughness characteristic of models in this unit.',
}
const keepsHold: CombatRule = {
  id: 'ability:steady',
  name: 'Steady',
  source: 'Enhancement',
  scope: 'unit',
  description: '',
  reading: {
    compiled: {
      choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged', 'melee'], activates: ['Hold Stance'] }] }],
      defaultChoice: 1,
    },
    legacy: [],
    legacyDefault: 1,
    roles: ['attacker'],
  },
}
const choices = [{ rule: doctrines }] as BattleChoice[]
const unit = (key: string, name: string, extra: Partial<UnitState> = {}) =>
  ({ key, entryId: key.slice(2), name, destroyed: false, ...extra }) as UnitState
const squad = unit('0-squad', 'Intercessor Squad')
const captain = unit('1-captain', 'Captain', { attachedTo: '0-squad' })
const priced = [
  { key: 0, entryId: 'squad' },
  { key: 1, entryId: 'captain' },
]
const ownPick = { rule: 'Battle Stances', to: 'unit' as const, source: 'Tactical Acumen' }
const combatants = [{ rules: [doctrines] }, { rules: [doctrines, keepsHold], battleChoicePicks: [ownPick] }]

describe("a battle's lines for units that pick an army-wide option on their own", () => {
  it('gives a leader and the unit it joined one line, on the leader that picks, with the option kept always active', () =>
    expect(choiceUnitsOf(choices, [squad, captain], priced, combatants).get('Battle Stances')!.lines).toEqual([
      {
        key: '1-captain',
        members: ['0-squad', '1-captain'],
        name: 'Intercessor Squad + Captain',
        sources: ['Tactical Acumen', 'Steady'],
        picks: true,
        always: ['Hold Stance'],
      },
    ]))

  it("drops a destroyed leader's pick from the unit it led", () =>
    expect(choiceUnitsOf(choices, [squad, { ...captain, destroyed: true }], priced, combatants).get('Battle Stances')!.lines).toEqual([]))

  it('gives each character a destroyed bodyguard leaves a line of its own, as they are separate units from then on', () => {
    const apothecary = unit('2-apothecary', 'Apothecary', { attachedTo: '0-squad' })
    const lines = choiceUnitsOf(
      choices,
      [{ ...squad, destroyed: true }, captain, apothecary],
      [...priced, { key: 2, entryId: 'apothecary' }],
      [...combatants, { rules: [doctrines] }],
    ).get('Battle Stances')!.lines
    expect(lines).toEqual([
      {
        key: '1-captain',
        members: ['1-captain'],
        name: 'Captain',
        sources: ['Tactical Acumen', 'Steady'],
        picks: true,
        always: ['Hold Stance'],
      },
    ])
    expect(shownChoiceLines(lines, [], [], [{ ...squad, destroyed: true }, captain, apothecary]).addable.map((each) => each.key)).toEqual([
      '2-apothecary',
    ])
  })

  it('cuts a chain where its middle unit falls, so a Loyal Protector and the bodyguard its Command Squad led stand apart', () => {
    const units = [
      squad,
      unit('1-command', 'Command Squad', { attachedTo: '0-squad', destroyed: true }),
      unit('2-protector', 'Protector', { attachedTo: '1-command' }),
    ]
    const lines = choiceUnitsOf(
      choices,
      units,
      [priced[0]!, { key: 1, entryId: 'command' }, { key: 2, entryId: 'protector' }],
      [{ rules: [doctrines] }, { rules: [doctrines] }, { rules: [doctrines], battleChoicePicks: [ownPick] }],
    ).get('Battle Stances')!.lines
    expect(lines.map(({ members }) => members)).toEqual([['2-protector']])
    expect(shownChoiceLines(lines, [], [], units).addable.map((each) => each.key)).toEqual(['0-squad'])
  })

  it('gives no line where the frozen units hold no picks, as in a battle fielded before they did', () =>
    expect(
      choiceUnitsOf(choices, [squad, captain], priced, [{ rules: [doctrines] }, { rules: [doctrines] }]).get('Battle Stances')!.lines,
    ).toEqual([]))

  it('reads no combatant for a unit whose priced pick is another datasheet', () =>
    expect(
      choiceUnitsOf(choices, [squad, captain], [priced[0]!, { key: 1, entryId: 'lieutenant' }], combatants).get('Battle Stances')!.lines,
    ).toEqual([]))

  it('names the abilities that pick for a selected unit, as Master Tactician does, while the unit holding them stands', () =>
    expect(
      [squad, { ...squad, destroyed: true }].map(
        (holder) =>
          choiceUnitsOf(choices, [holder], priced, [
            { rules: [doctrines], battleChoicePicks: [{ rule: 'Battle Stances', to: 'selected-friendly', source: 'Master Tactician' }] },
          ]).get('Battle Stances')!.selecting,
      ),
    ).toEqual([['Master Tactician'], []]))

  // Until a reader of these limits shows them, a line would offer options the unit may not take, as Master of the Machine
  // War's Devastator or Tactical alone.
  it('gives no line and no selection for a pick that is not a free choice of every option', () => {
    const limits: Pick<BattleChoicePick, 'options' | 'all' | 'rolled' | 'copies' | 'notArmyPick'>[] = [
      { options: ['Hold Stance'] },
      { all: true },
      { rolled: true },
      { copies: { ability: 'Tactical Acumen' } },
      { notArmyPick: true },
    ]
    const selecting = { rule: 'Battle Stances', to: 'selected-friendly' as const, source: 'Master Tactician' }
    expect(
      limits.map((limit) => {
        const read = choiceUnitsOf(choices, [squad, captain], priced, [
          { rules: [doctrines] },
          {
            rules: [doctrines],
            battleChoicePicks: [
              { ...ownPick, ...limit },
              { ...selecting, ...limit },
            ],
          },
        ]).get('Battle Stances')!
        return { lines: read.lines, selecting: read.selecting }
      }),
    ).toEqual(limits.map(() => ({ lines: [], selecting: [] })))
  })

  // How it adds, how often and how long don't narrow the options, so such a pick keeps the line a plain one gets.
  it('keeps the line and selection of a free choice that only says how it adds, how often or how long', () => {
    const selecting = { rule: 'Battle Stances', to: 'selected-friendly' as const, source: 'Master Tactician' }
    const read = (limit: Pick<BattleChoicePick, 'with' | 'limit' | 'lasts'>) => {
      const got = choiceUnitsOf(choices, [squad, captain], priced, [
        { rules: [doctrines] },
        {
          rules: [doctrines],
          battleChoicePicks: [
            { ...ownPick, ...limit },
            { ...selecting, ...limit },
          ],
        },
      ]).get('Battle Stances')!
      return { lines: got.lines, selecting: got.selecting }
    }
    const plain = read({})
    const limited: Pick<BattleChoicePick, 'with' | 'limit' | 'lasts'>[] = [
      { with: 'replaces' },
      { limit: 'once-per-battle' },
      { lasts: 'battle' },
    ]
    expect([plain.lines.length > 0, plain.selecting, ...limited.map(read)]).toEqual([true, ['Master Tactician'], plain, plain, plain])
  })
})

describe("the side panel's lines for a rule", () => {
  // A Captain frozen before units carried their picks: Adept of the Codex still keeps Hold Stance, but nothing picks.
  const keptOnly: ChoiceUnitLine = {
    key: '1-captain',
    members: ['1-captain'],
    name: 'Captain',
    sources: ['Steady'],
    picks: false,
    always: ['Hold Stance'],
  }
  const lone = { ...captain, attachedTo: undefined }

  it('still offers a unit whose line only keeps options fixed under For a unit', () =>
    expect(shownChoiceLines([keptOnly], [], [], [squad, lone]).addable.map((each) => each.key)).toEqual(['0-squad', '1-captain']))

  it('lets that line pick once the unit is added, instead of giving the unit a second line', () =>
    expect(shownChoiceLines([keptOnly], [], ['1-captain'], [squad, lone])).toEqual({
      lines: [{ ...keptOnly, keys: ['1-captain'], picks: true, removable: true }],
      addable: [squad],
    }))

  it("shows a squad's pick logged while its Captain was destroyed on their one line, once he is back", () =>
    expect(
      shownChoiceLines([{ ...keptOnly, members: ['0-squad', '1-captain'], picks: true }], ['1-captain', '0-squad'], [], [squad, captain])
        .lines,
    ).toEqual([{ ...keptOnly, members: ['0-squad', '1-captain'], keys: ['1-captain', '0-squad'], picks: true, removable: false }]))

  it('offers no member of a line that picks, so the unit a leader joined gets no second line', () =>
    expect(shownChoiceLines([{ ...keptOnly, members: ['0-squad', '1-captain'], picks: true }], [], [], [squad, captain]).addable).toEqual(
      [],
    ))
})

const troops = {
  key: '0-troops',
  entryId: 'troops',
  name: 'Troops',
  points: 90,
  models: 5,
  wargear: [],
  destroyed: false,
} as unknown as UnitState
const built = {
  catalogueId: 'host',
  revision: 'abc',
  limit: 2_000,
  detachment: null,
  disposition: null,
  detachmentIds: [],
  picks: [{ entryId: 'troops', models: 5 }],
  units: [troops],
}
const army = {
  playerId: 'alice',
  playerName: 'Alice',
  played: true,
  roster: { name: 'Fielded', text: '', built },
  units: [troops],
  choiceUses: [],
} as unknown as Army

/** The row as a screen draws it after a refetch of a price it already read failed. */
const rowAfterFailedRefetch = () => {
  const queryClient = new QueryClient()
  const read = { catalogueId: 'host', detachmentIds: [], picks: built.picks, fielded: true, fieldedAt: undefined }
  queryClient.setQueryData(combatantDatasheetsQuery({ ...read, pickIndices: [0], inactivePicks: [] }).queryKey, [
    { rules: [doctrines] },
  ] as never)
  const price = setupPriceQuery({ ...built, detachmentIds: [], fielded: { at: undefined } }, normalisePicks(built.picks))
  queryClient.setQueryData(price.queryKey, { units: [] } as never)
  // As a failed refetch leaves it: the price it read stays, beside the error.
  const query = queryClient.getQueryCache().find({ queryKey: price.queryKey })!
  query.setState({ ...query.state, status: 'error', error: new Error('offline') })
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ArmyChoiceUses, {
        army,
        token: 'battle',
        battle: { status: 'playing', round: 1, phase: 'command', activePlayerId: army.playerId, firstPlayerId: army.playerId, players: [] },
        actionable: true,
        pending: false,
        send: () => {},
      }),
    ),
  )
}

describe('an army-wide pick row whose refetch fails', () => {
  // A second screen mounting the reads, as the phone's CP list does, refetches them, and a failed refetch keeps the data.
  it('keeps its options instead of saying the picks could not be loaded', () => {
    const markup = rowAfterFailedRefetch()
    expect([markup.includes('data-army-choice-uses'), markup.includes('could not be loaded')]).toEqual([true, false])
  })
})

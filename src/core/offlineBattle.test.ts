import { expect, it } from 'vitest'
import { ALICE, BOB, builtRoster, log, started } from './battle.fixtures'
import { appendLocalCommand, localBattleState, resolveLocalDraw, sameLoggedCommand, visibleBattleLog } from './offlineBattle'
import type { Command } from './battle'

const players = [
  { id: ALICE, name: 'Alice', side: 0, automated: false },
  { id: BOB, name: 'Bob', side: 1, automated: false },
]

it('strips personal roster reminders from another player’s downloaded log', () => {
  const history = log([
    ALICE,
    {
      kind: 'attach-roster',
      roster: { name: 'Army', text: 'Units', reminders: [{ id: 'personal', text: 'Private note', timings: [] }] },
    } as unknown as Command,
  ])
  expect(JSON.stringify(visibleBattleLog(players, history, BOB))).not.toContain('Private note')
})
it('strips unit notes but keeps nicknames in another player’s downloaded log', () => {
  const history = log([
    ALICE,
    {
      kind: 'attach-roster',
      roster: {
        name: 'Army',
        text: 'Units',
        built: {
          catalogueId: 'cat',
          revision: 'rev',
          limit: 2000,
          detachment: null,
          disposition: null,
          picks: [{ entryId: 'intercessors', nickname: 'Alpha', note: 'Private plan' }],
          units: [{ key: 'u0', name: 'Intercessors', nickname: 'Alpha', note: 'Private plan', points: 80, models: 5 }],
        },
      },
    },
  ])
  const downloaded = JSON.stringify(visibleBattleLog(players, history, BOB))
  expect([downloaded.includes('Private plan'), downloaded.includes('Alpha')]).toEqual([false, true])
})
it('records local commands with nondecreasing timestamps and derives their undo', () => {
  const history = log(...started())
  const scored = appendLocalCommand(players, history, ALICE, { kind: 'score', category: 'primary', delta: 5 }, 1)
  const undone = appendLocalCommand(players, scored, ALICE, { kind: 'undo', target: 4 }, 0)
  expect({ points: localBattleState(players, undone).players[0]?.primary, timestamps: undone.slice(3).map((entry) => entry.at) }).toEqual({
    points: 0,
    timestamps: [2, 2],
  })
})

it('refuses offline scoring before the battle starts', () => {
  expect(() => appendLocalCommand(players, [], ALICE, { kind: 'score', category: 'primary', delta: 5 }, 100)).toThrow(
    'the battle is not running',
  )
})

it('refuses an offline command from a player without a seat', () => {
  expect(() => appendLocalCommand(players, log(...started()), 'outsider', { kind: 'score', category: 'primary', delta: 5 }, 100)).toThrow(
    'you are not in this battle',
  )
})
it('retains the selected random card in the recorded command', () => {
  const cards = [
    { key: 'one', name: 'One' },
    { key: 'two', name: 'Two' },
  ]
  const history = log(...started(), [
    ALICE,
    { kind: 'set-prep', stratagems: [], primary: null, secondaries: [], secondaryMode: 'tactical', secondaryDeck: cards },
  ])
  expect(resolveLocalDraw(players, history, ALICE, { kind: 'draw-secondary', secondary: cards[0]! }, () => 1)).toEqual({
    kind: 'draw-secondary',
    secondary: cards[1],
  })
})

it('matches a roster attach retried across typed capacity and Scouts readers', () => {
  const older = builtRoster('Transport', ['Rhino'])
  const transport = older.roster.built.units[0]!
  transport.transportAbility = 'rhino.older-transport'
  transport.transportCapacity = {
    main: { capacity: 6, carries: 'INFANTRY', upTo: [{ capacity: 2, carries: 'CHARACTER' }] },
    instead: null,
    conditions: [],
    pools: [],
    alternatives: [],
    excluded: [{ keywords: 'CHARACTER', except: 'CAPTAIN' }],
    space: [],
  }
  const newer = structuredClone(older)
  const typed = newer.roster.built.units[0]!
  typed.transportAbility = 'rhino.transport'
  typed.scoutsTransport = { keyword: 'DEDICATED TRANSPORT', passengers: 'every-model-has-scouts', whollyWithin: 'own-deployment-zone' }
  typed.transportCapacity!.main.selectorTerms = [['INFANTRY']]
  typed.transportCapacity!.main.upTo![0]!.selectorTerms = [['CHARACTER']]
  typed.transportCapacity!.excluded[0]!.exceptTerms = [['CAPTAIN']]
  expect(sameLoggedCommand(older, newer)).toBe(true)
  expect(sameLoggedCommand(newer, older)).toBe(true)
  typed.transportCapacity!.main.capacity = 7
  expect(sameLoggedCommand(older, newer)).toBe(false)
})

it('matches a Stratagem retry when the old server stripped the reported picks', () => {
  const logged: Command = { kind: 'use-stratagem', key: 'double-cross' }
  const replayed: Command = { ...logged, targetPicks: [{ unitKey: 'u0', attacked: true }, { unitKey: 'u1' }] }
  expect(sameLoggedCommand(logged, replayed)).toBe(true)
  expect(sameLoggedCommand(replayed, { ...replayed, targetPicks: [{ unitKey: 'u1', attacked: true }, { unitKey: 'u0' }] })).toBe(false)
})

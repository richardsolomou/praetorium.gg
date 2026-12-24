import { describe, expect, it } from 'vitest'
import { type BattleState, type Command, commandRefusal, reduceBattle, stillFilling, undrawnSecondaries } from './battle'
import { battleDigest } from './battleDigest'
import { rebasesOver } from './battleRebase'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { ALICE, BOB, CAROL, NAMES, PLAYERS, builtRoster, factionOnly, log, text, turns } from './battle.fixtures'

type Entry = [string, Command]

const configure = (settings: Partial<Extract<Command, { kind: 'configure-battle' }>> = {}): Command => ({
  kind: 'configure-battle',
  limit: null,
  missionPackId: 'pack',
  terrainLayoutId: null,
  twistId: null,
  places: [1, 1],
  sizeFromSides: true,
  clockLimitMinutes: null,
  ...settings,
})
const begin = (missions: 'dealt' | 'later' = 'later'): Command => ({ kind: 'begin-battle', firstPlayerId: ALICE, missions })
const army = (name: string, playerId?: string): Command => ({
  ...(builtRoster(name, ['Intercessors']) as Extract<Command, { kind: 'attach-roster' }>),
  painted: true,
  ...(playerId ? { playerId } : {}),
})
const deck = ['a', 'b', 'c', 'd'].map((key) => ({ key, name: key, awards: [] }))
const cards = (playerId: string, prep: Partial<Extract<Command, { kind: 'set-prep' }>> = {}): Command => ({
  kind: 'set-prep',
  playerId,
  stratagems: [{ key: 'reroll', name: 'Reroll', cp: 1, limit: 'phase' }],
  secondaries: [],
  secondaryDeck: deck,
  primary: { key: 'hold', name: 'Hold', awards: [] },
  secondaryMode: 'tactical',
  ...prep,
})
const prepOf = (command: Command) => {
  const { kind: _kind, ...prep } = command as Extract<Command, { kind: 'set-prep' }>
  return prep
}
const score = (category: 'primary' | 'secondary', delta: number): Command => ({ kind: 'score', category, delta })

/** Every phase of the battle: five rounds of both turns. */
const rounds = Array.from({ length: 5 }, (): Entry[] => [...turns(6, ALICE), ...turns(6, BOB)]).flat()
const open: Entry[] = [
  [ALICE, configure()],
  [ALICE, begin()],
]
const armies: Entry[] = [
  [ALICE, army('Ultramarines')],
  [BOB, army('Death Guard')],
]
/** Both sides' cards as setup records them, one write a side. */
const prepared: Entry[] = [
  [ALICE, cards(ALICE)],
  [BOB, cards(BOB)],
]
const deal = (other: Partial<Extract<Command, { kind: 'set-prep' }>> = {}): Command => {
  return { ...(cards(ALICE) as Extract<Command, { kind: 'set-prep' }>), deals: { ...prepOf(cards(BOB, other)), playerId: BOB } }
}
/** The press that deals the missions of a battle scored by hand. */
const dealing: Entry[] = [[ALICE, deal()]]

const fold = (...entries: Entry[]) => reduceBattle(PLAYERS, log(...entries))
/** Folds the entries, checking that the battle accepted each one as it came. */
function played(entries: readonly Entry[], players = PLAYERS, sides?: number[], automated: string[] = []): BattleState {
  for (const [at, [by, command]] of entries.entries()) {
    const refusal = commandRefusal(reduceBattle(players, log(...entries.slice(0, at)), sides, automated), by, command)
    if (refusal) throw new Error(`${command.kind} at ${at + 1}: ${refusal.message}`)
  }
  return reduceBattle(players, log(...entries), sides, automated)
}
const view = (state: BattleState) => battleView({ token: 'token' }, NAMES, state, ALICE)
const code = (state: BattleState, command: Command, by = ALICE) => commandRefusal(state, by, command)?.code ?? null

describe('a battle begun with its setup open', () => {
  it('needs only its places filled and a first player, and names no Attacker nobody chose', () => {
    const state = played(open)
    expect([state.status, state.round, state.attackerId, state.players.map((player) => player.cp), stillFilling(state)]).toEqual([
      'playing',
      1,
      null,
      [0, 0],
      false,
    ])
    const alone = reduceBattle([ALICE], log([ALICE, configure()]), [0])
    expect(code(alone, begin())).toBe('missing-player')
    // Begun as before, the same table still owes its armies, and one that names no Attacker still takes the first player's.
    expect(code(fold([ALICE, configure()]), { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('missing-roster')
    expect(fold(...armies, [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]).attackerId).toBe(ALICE)
  })

  it('plays every phase, score and round without an army, to a finish scored by hand', () => {
    const state = played([...open, [ALICE, score('primary', 5)], [BOB, { kind: 'adjust-cp', delta: 2 }], ...rounds])
    expect([state.status, state.settings.manual, state.players[0]!.primary, state.players[1]!.cp]).toEqual(['finished', true, 5, 2])
  })

  it('deals its missions from the start, with Core CP, where only the battlefield and Attacker are missing', () => {
    const state = played([[ALICE, configure()], ...armies, ...prepared, [ALICE, begin('dealt')]])
    expect([state.settings.manual, state.attackerId, state.deploymentId, state.players.map((player) => player.cp)]).toEqual([
      undefined,
      null,
      null,
      [1, 1],
    ])
    expect(code(fold([ALICE, configure()], ...armies), begin('dealt'))).toBe('mission-cards-unprepared')
  })

  it('takes setup answers while scored by hand, and never its size, seats or clock', () => {
    const state = played([
      ...open,
      ...turns(8, ALICE).map(([, command], at): Entry => [at < 6 ? ALICE : BOB, command]),
      [ALICE, { kind: 'set-attacker', attackerId: BOB }],
      [ALICE, { kind: 'set-battlefield', patternId: 'pattern', terrainLayoutId: 'layout' }],
      [ALICE, configure({ terrainLayoutId: 'layout', twistId: 'twist' })],
      ...armies,
      [BOB, { kind: 'set-painted', painted: false }],
      [BOB, { kind: 'set-side-disposition', side: 1, disposition: 'reconnaissance' }],
    ])
    expect([state.phase, state.attackerId, state.deploymentId, state.settings.terrainLayoutId, state.settings.twistId]).toEqual([
      'shooting',
      BOB,
      'pattern',
      'layout',
      'twist',
    ])
    expect([
      code(state, configure({ clockLimitMinutes: 60 })),
      code(state, configure({ places: [2, 1], playerCount: 3, teamBattle: true })),
      code(state, configure({ limit: 1000 })),
      code(state, { kind: 'detach-roster' }),
      code(state, { kind: 'set-first-turn', firstPlayerId: BOB }),
    ]).toEqual(Array(5).fill('battle-started'))
  })

  it('takes a faction-only army only at a table one player tracks', () => {
    const solo = reduceBattle(PLAYERS, log(...open), undefined, [BOB])
    expect(code(solo, { ...factionOnly('Orks'), playerId: BOB })).toBeNull()
    expect(code(fold(...open), factionOnly('Orks'))).toBe('faction-only-army')
  })
})

describe('changing over from hand scoring to dealt missions', () => {
  it.each<[string, Entry[], { round: number; phase: string; turn: string }]>([
    ['the first Command phase', [], { round: 1, phase: 'command', turn: ALICE }],
    ['the second player’s turn', [...turns(6, ALICE), ...turns(2, BOB)], { round: 1, phase: 'shooting', turn: BOB }],
    ['the last turn', rounds.slice(0, -1), { round: 5, phase: 'end', turn: BOB }],
  ])('keeps everything in play in %s', (_name, before, moment) => {
    const state = played([...open, ...before, ...armies, ...dealing])
    expect([state.settings.manual, state.settings.missionsLater, state.dealtFrom]).toEqual([undefined, undefined, moment])
    expect([state.round, state.phase, state.activePlayerId]).toEqual([moment.round, moment.phase, moment.turn])
  })

  it('keeps hand-scored points as their rounds’ totals, on no card, when cards score later', () => {
    const state = played([
      ...open,
      [ALICE, score('primary', 4)],
      [ALICE, score('secondary', 3)],
      [ALICE, { kind: 'correct-player', playerId: ALICE, resource: 'secondary', delta: -1 }],
      ...armies,
      ...dealing,
      [ALICE, { kind: 'draw-secondaries', secondaries: deck.slice(0, 2) }],
      [ALICE, { kind: 'score-secondary', key: 'a', delta: 5 }],
    ])
    const [alice] = view(state).players
    expect(alice).toMatchObject({ primary: 4, secondary: 7, handScored: { primary: 4, secondary: 3 }, total: 21 })
    expect([alice!.rounds[0], alice!.secondaries.map((card) => card.points)]).toEqual([
      { round: 1, primary: 4, secondary: 7, total: 11 },
      [5, 0],
    ])
  })

  it('adds CP from the next Command phase, whatever was added by hand this round', () => {
    const before = played([...open, [ALICE, { kind: 'adjust-cp', delta: 3 }], ...armies, ...dealing])
    expect([before.players.map((player) => player.cp), code(before, { kind: 'adjust-cp', delta: 1 })]).toEqual([[3, 0], null])
    const drawn: Entry[] = [
      [ALICE, { kind: 'draw-secondaries', secondaries: deck.slice(0, 2) }],
      [ALICE, { kind: 'acknowledge-draw' }],
    ]
    const after = played([
      ...open,
      [ALICE, { kind: 'adjust-cp', delta: 3 }],
      ...armies,
      ...dealing,
      ...drawn,
      ...turns(5, ALICE),
      [ALICE, { kind: 'request-advance' }],
      ...turns(1, ALICE),
    ])
    expect([after.activePlayerId, after.players.map((player) => player.cp)]).toEqual([BOB, [4, 1]])
  })

  it('pays battle ready as it changes over, once', () => {
    const totals = (...entries: Entry[]) => view(played([...open, ...armies, ...entries])).players.map((player) => player.total)
    expect([totals(), totals(...dealing), totals([BOB, { kind: 'set-painted', painted: false }], ...dealing)]).toEqual([
      [0, 0],
      [10, 10],
      [10, 0],
    ])
  })

  it('goes back to hand scoring on one undo, and deals again', () => {
    const entries = [...open, ...armies, ...dealing]
    const undo: Entry = [BOB, { kind: 'undo', target: entries.length }]
    const state = played([...entries, undo])
    expect([state.settings.missionsLater, state.dealtFrom, state.players.map((player) => player.primaryCard)]).toEqual([
      true,
      undefined,
      [null, null],
    ])
    // A request to end the phase is no action undo names, so it must not outlive the cards it would have reviewed.
    const review: Entry[] = [
      [ALICE, { kind: 'request-advance' }],
      [ALICE, { kind: 'acknowledge-scoring' }],
    ]
    expect(fold(...entries, ...review, undo)).toMatchObject({ advanceRequested: false, scoringAcknowledged: false })
    expect(played([...entries, undo, ...dealing]).settings.manual).toBeUndefined()
  })

  it('never deals by itself, whatever completes the table or writes its cards', () => {
    const state = played([
      ...open,
      [ALICE, cards(ALICE, { primary: null })],
      [BOB, cards(BOB, { primary: null })],
      ...armies,
      [ALICE, cards(ALICE, { primary: null })],
    ])
    expect([state.settings.manual, view(state).setup!.mayDeal]).toEqual([true, true])
    // The deck recorded for later owes the turn no draw.
    expect(code(state, { kind: 'advance' })).toBeNull()
    // As a device that writes a side's cards on its own sends them, from a screen that reads the battle as guided.
    expect([code(state, cards(ALICE)), code(state, cards(BOB), BOB)]).toEqual(['cards-settled', 'cards-settled'])
  })

  it('deals to both sides or neither, once', () => {
    const state = played([...open, ...armies])
    const short = { secondaryMode: 'fixed' as const, secondaries: deck.slice(0, 1) }
    expect([
      code(state, deal({ primary: null })),
      code(state, deal(short)),
      code(state, { ...(cards(ALICE) as Extract<Command, { kind: 'set-prep' }>), deals: { ...prepOf(cards(ALICE)), playerId: ALICE } }),
      code(played([...open, armies[0]!]), deal()),
      code(played([[ALICE, configure({ missionPackId: null })], [ALICE, begin()], ...armies]), deal()),
      code(played([[ALICE, configure()], ...armies]), deal()),
      code(played([...open, ...armies, ...dealing]), deal(), BOB),
    ]).toEqual([
      'mission-cards-unprepared',
      'mission-cards-unprepared',
      'invalid-sides',
      'missing-roster',
      'mission-cards-unprepared',
      'battle-not-started',
      'cards-settled',
    ])
  })

  it('waits for fixed secondaries still to be chosen', () => {
    const fixed = (count: number): Entry => [BOB, cards(BOB, { primary: null, secondaryMode: 'fixed', secondaries: deck.slice(0, count) })]
    const setup = (count: number) => view(played([...open, ...armies, fixed(count)])).setup!
    expect([setup(1).mayDeal, setup(1).sides[1]!.fixed, setup(2).mayDeal]).toEqual([false, ['a'], true])
  })

  it('refuses to deal missions to armies that could not have begun the battle', () => {
    const big = army('Death Guard', BOB) as Extract<Command, { kind: 'attach-roster' }>
    const colosseum: Command = { ...big, roster: { ...big.roster, built: { ...big.roster.built!, limit: 600 } } }
    const state = played([...open, armies[0]!, [BOB, colosseum]])
    expect([code(state, deal()), view(state).setup!.problem?.code, view(state).setup!.mayDeal]).toEqual([
      'roster-format-mismatch',
      'roster-format-mismatch',
      false,
    ])
  })

  it('waits for allies to settle their Force Disposition and Warlord, as a battle that begins with missions does', () => {
    const DAVE = 'dave'
    const [players, sides] = [
      [ALICE, BOB, CAROL, DAVE],
      [0, 0, 1, 1],
    ]
    const ally = (playerId: string, disposition: string): Entry => {
      const attach = army(playerId, playerId) as Extract<Command, { kind: 'attach-roster' }>
      const built = attach.roster.built!
      const units = built.units.map((unit) => ({ ...unit, warlord: true }))
      return [playerId, { ...attach, roster: { ...attach.roster, built: { ...built, limit: 1000, disposition, units } } }]
    }
    const table: Entry[] = [
      [ALICE, configure({ places: [2, 2], playerCount: 4, teamBattle: true })],
      [ALICE, begin()],
      ally(ALICE, 'reconnaissance'),
      ally(BOB, 'purge-the-foe'),
      ally(CAROL, 'reconnaissance'),
      ally(DAVE, 'reconnaissance'),
    ]
    const both: Command = { ...(deal() as Extract<Command, { kind: 'set-prep' }>), deals: { ...prepOf(cards(CAROL)), playerId: CAROL } }
    const read = (...settled: Entry[]) => {
      const state = played([...table, ...settled], players, sides)
      const setup = view(state).setup!
      return [code(state, both), setup.sides.map((side) => [side.disposition, side.warlord]), setup.mayDeal]
    }
    const disposition: Entry = [BOB, { kind: 'set-side-disposition', side: 0, disposition: 'purge-the-foe' }]
    const warlords: Entry[] = [
      [BOB, { kind: 'set-side-warlord', side: 0, playerId: BOB }],
      [CAROL, { kind: 'set-side-warlord', side: 1, playerId: DAVE }],
    ]
    const missing = ['in', 'missing']
    expect(read()).toEqual(['missing-disposition', [['missing', 'missing'], missing], false])
    expect(read(disposition)).toEqual(['missing-warlord', [missing, missing], false])
    expect(read(disposition, ...warlords)).toEqual([
      null,
      [
        ['in', 'in'],
        ['in', 'in'],
      ],
      true,
    ])
  })

  it('leaves a battle set to manual tracking for good', () => {
    const manual = configure({ missionPackId: null, manual: true })
    const state = played([[ALICE, manual], ...armies, [ALICE, begin()]])
    expect([state.settings.manual, state.settings.missionsLater, view(state).setup!.maySetMissionPack]).toEqual([true, undefined, false])
    expect([code(state, configure()), code(state, deal())]).toEqual(['battle-started', 'manual-tracking'])
  })

  it('takes no secondary points off a card once dealt, as the next card scored would drop them', () => {
    const state = played([...open, ...armies, ...dealing])
    expect([code(state, score('secondary', 3)), code(state, score('primary', 3))]).toEqual(['score-by-name', null])
  })

  it('locks setup again, except a battlefield and Attacker never recorded, once each', () => {
    const attacker: Command = { kind: 'set-attacker', attackerId: BOB }
    const battlefield: Command = { kind: 'set-battlefield', patternId: 'pattern', terrainLayoutId: 'layout' }
    const dealt = played([...open, ...armies, ...dealing])
    expect([
      code(dealt, configure({ twistId: 'twist' })),
      code(dealt, { kind: 'set-painted', painted: false }),
      code(dealt, cards(ALICE)),
      code(dealt, attacker),
      code(dealt, battlefield),
    ]).toEqual(['battle-started', 'battle-started', 'cards-settled', null, null])
    const filled = played([...open, ...armies, ...dealing, [ALICE, attacker], [BOB, battlefield]])
    expect([code(filled, attacker), code(filled, battlefield)]).toEqual(['battle-started', 'battle-started'])
  })

  it('records nothing late in a moment scored by hand', () => {
    const state = played([...open, ...turns(3, ALICE), ...armies, ...dealing, ...turns(1, ALICE)])
    expect(view(state).missedMoments).toEqual([{ round: 1, phase: 'charge', turn: ALICE }])
  })

  it('says in the report where the battle changed over', () => {
    const none: Entry = [ALICE, configure({ missionPackId: null })]
    const lines = text(battleReport(NAMES, log(...open, none, [ALICE, configure()], ...armies, ...dealing)))
    expect([lines[1], lines[2], lines[3], lines.at(-1)]).toEqual([
      'The battle begins, Alice taking the first turn, scored by hand until its missions are in',
      'Alice plays without a mission pack',
      'Alice changes the missions',
      'Alice deals the missions; the battle scores its cards and adds CP from here',
    ])
  })
})

describe('what a battle scored by hand shows', () => {
  it('hides cards chosen for later from every reader but its setup', () => {
    // Cards that would score as this phase ends, had the battle dealt them.
    const trigger = { timing: 'end-of-phase' as const, phase: 'command' as const, playerTurn: null, roundMin: null, roundMax: null }
    const award = { vp: 5, per: null, max: null, mode: null, group: null, criteria: 'Held.', trigger }
    const secondaryDeck = deck.map((card) => ({ ...card, awards: [award] }))
    const fixed = { primary: null, secondaryMode: 'fixed' as const, secondaries: secondaryDeck.slice(0, 2), secondaryDeck }
    const state = played([...open, ...armies, [ALICE, cards(ALICE, fixed)]])
    expect(view(state).players[0]).toMatchObject({
      primaryCard: null,
      secondaries: [],
      remainingSecondaries: [],
      secondaryDeckReady: false,
    })
    expect(view(state).setup!.sides[0]).toMatchObject({ missions: 'missing', secondaryMode: 'fixed', fixed: ['a', 'b'] })
    expect(battleDigest(state, []).seats[0]).toMatchObject({ primaryCard: null, cards: [] })
    // Nothing recorded for later holds the phase back or takes hand-scored points.
    expect([code(state, { kind: 'advance' }), code(state, score('secondary', 2))]).toEqual([null, null])
  })

  it('says per place and per side what a team battle misses, an open place included', () => {
    const state = reduceBattle(
      [ALICE, BOB, CAROL],
      log([ALICE, configure({ places: [2, 2], playerCount: 4, teamBattle: true })], [ALICE, army('Ultramarines')]),
      [0, 0, 1],
    )
    const setup = view(state).setup!
    expect(setup.seats.map(({ side, playerId, army: held }) => [side, playerId, held])).toEqual([
      [0, ALICE, 'in'],
      [0, BOB, 'missing'],
      [1, CAROL, 'missing'],
      [1, null, 'missing'],
    ])
    expect([setup.scoring, setup.sides.map((side) => [side.filled, side.armiesIn]), setup.attacker, setup.battlefield]).toEqual([
      'by-hand',
      [
        [true, false],
        [false, false],
      ],
      'missing',
      'missing',
    ])
  })
})

describe('an army chosen while the battle is played', () => {
  const chosen = army('Death Guard')
  const seen: Entry[] = [...open, [ALICE, army('Ultramarines')]]

  it.each<[string, Entry[], boolean]>([
    ['scored and moved the phase on', [[ALICE, score('primary', 2)], ...turns(1, ALICE)], true],
    ['replaced its own army', [[ALICE, army('Orks')]], false],
    ['changed the mission pack', [[ALICE, configure({ missionPackId: 'other' })]], false],
    ['fielded this one', [[ALICE, army('Orks', BOB)]], false],
  ])('lands over a history where the other side %s: %s', (_name, since, lands) => {
    expect(rebasesOver(fold(...seen), fold(...seen, ...since), BOB, chosen)).toBe(lands)
  })
})

it('deals each side its own deck once its missions are in', () => {
  const state = played([...open, ...armies, ...dealing, [ALICE, { kind: 'draw-secondaries', secondaries: deck.slice(0, 2) }]])
  expect(state.players.map((player) => undrawnSecondaries(player).length)).toEqual([2, 4])
})

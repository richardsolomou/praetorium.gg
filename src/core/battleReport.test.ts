import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle } from './battle'
import { battleReport } from './battleReport'
import { ALICE, BOB, CAROL, NAMES, PLAYERS, builtRoster, factionOnly, log, roster, started, turns, text } from './battle.fixtures'

describe('the account of the battle', () => {
  it('reports prompt and timer actions from the command log', () => {
    const history = log(
      ...started(),
      [ALICE, { kind: 'request-advance' }],
      [ALICE, { kind: 'cancel-advance' }],
      [ALICE, { kind: 'pause-clock' }],
      [ALICE, { kind: 'resume-clock' }],
    )
    expect(text(battleReport(NAMES, history))).toEqual(
      expect.arrayContaining([
        'Alice requests the next phase',
        'Alice cancels the phase advance',
        'Alice pauses the timer',
        'Alice resumes the timer',
      ]),
    )
  })

  it('says which army-wide pick a player uses, the round’s others it keeps, and what they take back', () => {
    const doctrine = (option: string | null, alongside?: string[]): Command => ({
      kind: 'use-army-choice',
      rule: 'Combat Doctrines',
      option,
      ...(alongside ? { alongside } : {}),
    })
    const history = log(
      ...started(),
      [ALICE, doctrine('Devastator Doctrine')],
      [ALICE, doctrine('Tactical Doctrine', ['Devastator Doctrine', 'Assault Doctrine'])],
      [ALICE, doctrine(null, ['Tactical Doctrine', 'Assault Doctrine'])],
      [ALICE, doctrine(null)],
    )
    expect(text(battleReport(NAMES, history)).slice(-4)).toEqual([
      'Alice uses Devastator Doctrine from Combat Doctrines for their army',
      'Alice uses Tactical Doctrine from Combat Doctrines for their army, beside Devastator Doctrine and Assault Doctrine',
      'Alice keeps only Tactical Doctrine and Assault Doctrine from Combat Doctrines this round for their army',
      'Alice takes back this round’s Combat Doctrines for their army',
    ])
  })

  it('says whether a pick was rolled or chosen, and what a correction of an earlier one changed', () => {
    type Extra = Omit<Extract<Command, { kind: 'use-army-choice' }>, 'kind' | 'rule' | 'option'>
    const doctrine = (option: string | null, extra: Extra = {}): Command => ({
      kind: 'use-army-choice',
      rule: 'Combat Doctrines',
      option,
      ...extra,
    })
    const history = log(
      ...started(),
      [ALICE, doctrine('Devastator Doctrine', { rolled: true })],
      [ALICE, doctrine('Tactical Doctrine', { rolled: false })],
      [ALICE, doctrine('Assault Doctrine', { corrects: { round: 1, option: 'Tactical Doctrine' }, rolled: true })],
      [ALICE, doctrine(null, { corrects: { round: 1, option: 'Assault Doctrine' } })],
      [ALICE, doctrine('Devastator Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine' } })],
      [ALICE, doctrine('Devastator Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine' }, rolled: false })],
      [ALICE, doctrine('Devastator Doctrine', { corrects: { round: 1, option: 'Devastator Doctrine', completes: true }, rolled: false })],
      ...turns(1, ALICE),
      [ALICE, doctrine('Tactical Doctrine', { missed: { round: 1, phase: 'command', turn: ALICE }, rolled: true })],
      [
        ALICE,
        doctrine('Tactical Doctrine', {
          corrects: { round: 1, option: 'Tactical Doctrine' },
          missed: { round: 1, phase: 'command', turn: BOB },
        }),
      ],
    )
    expect(text(battleReport(NAMES, history)).filter((line) => line.includes('Doctrine'))).toEqual([
      'Alice uses Devastator Doctrine (rolled) from Combat Doctrines for their army',
      'Alice uses Tactical Doctrine (chosen) from Combat Doctrines for their army',
      'Alice corrects round 1’s Tactical Doctrine from Combat Doctrines for their army to Assault Doctrine (rolled)',
      'Alice takes back round 1’s Assault Doctrine from Combat Doctrines for their army',
      'Alice clears whether round 1’s Devastator Doctrine from Combat Doctrines for their army was rolled',
      'Alice marks round 1’s Devastator Doctrine from Combat Doctrines for their army as chosen',
      'Alice completes round 1’s Devastator Doctrine from Combat Doctrines for their army',
      'Alice uses Tactical Doctrine (rolled) from Combat Doctrines for their army, recorded late for round 1, Alice’s command phase',
      'Alice moves round 1’s Tactical Doctrine from Combat Doctrines for their army, recorded late for round 1, Bob’s command phase',
    ])
  })

  it('says how long a phase took beside the line that ends it', () => {
    const history = log(...started(), [ALICE, { kind: 'advance' }]).map((entry) => ({ ...entry, at: entry.at * 60_000 }))
    expect(battleReport(NAMES, history).at(-1)?.elapsed).toEqual({ phase: 60_000, turn: null })
  })

  it('names the stratagem a line is about and the army holding it', () => {
    const history = log(
      ...started(),
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [{ key: 's1', name: 'Grenade', cp: 1, limit: 'turn' }],
          secondaries: [],
          primary: null,
          secondaryMode: 'fixed',
        },
      ],
      [ALICE, { kind: 'use-stratagem', key: 's1' }],
    )
    expect(battleReport(NAMES, history).at(-1)?.stratagem).toEqual({ key: 's1', name: 'Grenade', playerId: ALICE })
  })

  it('says who brought what', () => {
    expect(text(battleReport(NAMES, log(...started())))[0]).toBe('Alice brought Ultramarines')
  })

  it('names the detachment when the list does not', () => {
    const history = log([ALICE, builtRoster('Ultramarines', ['Intercessors'])])
    expect(text(battleReport(NAMES, history))[0]).toBe('Alice brought Ultramarines (Flyblown Host)')
  })

  it('names a battlefield by its deployment rather than its terrain source id', () => {
    const history = log([ALICE, { kind: 'set-battlefield', patternId: 'search-and-destroy', terrainLayoutId: 'bm-take-vs-recon-03' }])

    expect(
      text(
        battleReport(NAMES, history, undefined, undefined, {
          deployments: [{ id: 'search-and-destroy', name: 'Search and Destroy' }],
        }),
      ),
    ).toContain('The battlefield is Search and Destroy')
  })

  it('marks the turn passing over', () => {
    const history = log(...started(), ...turns(6, ALICE))
    expect(text(battleReport(NAMES, history))).toContain('The turn passes to Bob; both sides gain 1 CP')
  })

  it('reports the command points granted with the first turn', () => {
    expect(text(battleReport(NAMES, log(...started())))).toContain(
      'The battle begins, Alice attacking and Alice taking the first turn; both sides gain 1 CP',
    )
  })

  it('names the recorded attacker when the other side takes the first turn', () => {
    const history = log(
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, { kind: 'set-attacker', attackerId: BOB }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )
    expect(text(battleReport(NAMES, history))).toContain(
      'The battle begins, Bob attacking and Alice taking the first turn; both sides gain 1 CP',
    )
  })

  it('names no attacker in a duel of faction-only armies started without a Defender, and keeps one the table chose', () => {
    // Bob's place is one Alice plays, so both armies may be a faction alone.
    const players = NAMES.map((player) => ({ ...player, automated: player.id === BOB }))
    const armies: [string, Command][] = [
      [ALICE, factionOnly('Orks')],
      [ALICE, { ...factionOnly('Necrons'), playerId: BOB }],
    ]
    const begin: [string, Command] = [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]
    const chosen: [string, Command] = [ALICE, { kind: 'set-attacker', attackerId: BOB }]
    const opening = (...entries: [string, Command][]) => ({
      attackerId: reduceBattle(PLAYERS, log(...entries), undefined, [BOB]).attackerId,
      begins: text(battleReport(players, log(...entries))).find((line) => line.startsWith('The battle begins')),
    })
    expect([opening(...armies, begin), opening(...armies, chosen, begin)]).toEqual([
      { attackerId: null, begins: 'The battle begins, Alice taking the first turn; both sides gain 1 CP' },
      { attackerId: BOB, begins: 'The battle begins, Necrons attacking and Alice taking the first turn; both sides gain 1 CP' },
    ])
  })

  it('names a battle sized by its rosters without a points total', () => {
    const configure: Command = {
      kind: 'configure-battle',
      limit: null,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: false,
      clockLimitMinutes: null,
    }
    expect(text(battleReport(NAMES, log([ALICE, configure])))).toEqual(['Alice sets up a battle sized by its rosters'])
  })

  it('marks a new round', () => {
    const history = log(...started(), ...turns(6, ALICE), ...turns(6, BOB))
    expect(text(battleReport(NAMES, history))).toContain('Round 2 begins; both sides gain 1 CP')
  })

  it('marks the last round before final opponent-turn scoring is settled', () => {
    const rounds = Array.from({ length: 5 }, () => [...turns(6, ALICE), ...turns(6, BOB)]).flat()

    expect(text(battleReport(NAMES, log(...started(), ...rounds))).at(-1)).toBe('The last round ends')
  })

  it('reports a stratagem by name and cost', () => {
    const history = log(
      ...started(),
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [{ key: 's1', name: 'Grenade', cp: 1, limit: 'turn' }],
          secondaries: [],
          primary: null,
          secondaryMode: 'fixed',
        },
      ],
      [ALICE, { kind: 'adjust-cp', delta: 2 }],
      [ALICE, { kind: 'use-stratagem', key: 's1' }],
    )
    expect(text(battleReport(NAMES, history))).toContain('Alice uses Grenade for 1 CP')
  })

  it('reports the mission replaced with New Orders', () => {
    const history = log(
      ...started(),
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [{ key: 'new-orders', name: 'New Orders', cp: 1, limit: 'phase', phases: ['command'], turn: 'your-turn' }],
          secondaries: [],
          secondaryDeck: [
            { key: 'a', name: 'Behind Enemy Lines' },
            { key: 'b', name: 'Area Denial' },
          ],
          primary: null,
          secondaryMode: 'tactical',
        },
      ],
      [ALICE, { kind: 'draw-secondary', secondary: { key: 'a', name: 'Behind Enemy Lines' } }],
      [
        ALICE,
        {
          kind: 'use-new-orders',
          stratagemKey: 'new-orders',
          secondaryKey: 'a',
          secondary: { key: 'b', name: 'Area Denial' },
        },
      ],
    )

    expect(text(battleReport(NAMES, history))).toContain(
      'Alice uses New Orders for 1 CP, discarding Behind Enemy Lines and drawing Area Denial',
    )
  })

  it('names both players when one records an action for another', () => {
    const history = log(...started(), [BOB, { kind: 'adjust-cp', delta: 2, playerId: ALICE }])

    expect(text(battleReport(NAMES, history))).toContain('Bob adds 2 CP for Alice')
  })

  it('marks a command point gain exempt from the round’s limit, live, late and for another player', () => {
    const history = log(
      ...started(),
      [ALICE, { kind: 'adjust-cp', delta: 2, exempt: true }],
      [BOB, { kind: 'adjust-cp', delta: 3, exempt: true, playerId: ALICE }],
      ...turns(1, ALICE),
      [ALICE, { kind: 'adjust-cp', delta: 1, exempt: true, missed: { round: 1, phase: 'command', turn: ALICE } }],
    )

    expect(text(battleReport(NAMES, history))).toEqual(
      expect.arrayContaining([
        'Alice gains 2 CP (exempt)',
        'Bob adds 3 CP for Alice (exempt)',
        'Alice gains 1 CP (exempt), recorded late for round 1, Alice’s command phase',
      ]),
    )
  })

  it('names both players when one records another conceding', () => {
    const history = log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }])

    expect(text(battleReport(NAMES, history))).toContain('Alice records that Bob concedes')
  })

  it('names a seat its creator plays by the army it has at that moment, never by the account behind it', () => {
    const practice = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Practice Opponent', automated: true },
    ]
    const prep: Command = {
      kind: 'set-prep',
      stratagems: [
        { key: 's1', name: 'Grenade', cp: 1, limit: 'turn' },
        { key: 's2', name: 'Smokescreen', cp: 1, limit: 'phase' },
      ],
      secondaries: [],
      primary: { key: 'secure-asset', name: 'Secure Asset' },
      secondaryMode: 'fixed',
      playerId: BOB,
    }
    const history = log([ALICE, prep], [ALICE, { ...roster('Tyranids'), playerId: BOB } as Command], [ALICE, prep])

    expect(text(battleReport(practice, history))).toEqual([
      'Alice took Secure Asset as the primary, 2 stratagems for their other side',
      'Alice brought Tyranids for their other side',
      'Alice took Secure Asset as the primary, 2 stratagems for Tyranids',
    ])
  })

  it('places a practice seat without an army beside whoever records the line, not beside its creator', () => {
    const DAVE = 'dave'
    const players = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Bob' },
      { id: CAROL, name: 'Practice Opponent', automated: true },
      { id: DAVE, name: 'Practice Opponent', automated: true },
    ]
    const prep = (playerId: string): Command => ({
      kind: 'set-prep',
      stratagems: [],
      secondaries: [],
      primary: { key: 'secure-asset', name: 'Secure Asset' },
      secondaryMode: 'fixed',
      playerId,
    })
    const history = log([BOB, prep(DAVE)], [ALICE, prep(DAVE)], [BOB, prep(CAROL)], [ALICE, prep(CAROL)])

    expect(text(battleReport(players, history, [ALICE, BOB, CAROL, DAVE], [0, 1, 0, 1]))).toEqual([
      'Bob took Secure Asset as the primary for their ally',
      'Alice took Secure Asset as the primary for their second opponent',
      'Bob took Secure Asset as the primary for their second opponent',
      'Alice took Secure Asset as the primary for their ally',
    ])
  })

  it('uses shared side details when a teammate is named as the target', () => {
    const configure: Command = {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: true,
      clockLimitMinutes: null,
    }
    const history = log(
      [ALICE, configure],
      [ALICE, roster('Knights')],
      [BOB, roster('Marines')],
      [CAROL, roster('Guard')],
      [
        BOB,
        {
          kind: 'set-prep',
          stratagems: [{ key: 's1', name: 'Grenade', cp: 1, limit: 'turn' }],
          secondaries: [],
          primary: null,
          secondaryMode: 'fixed',
        },
      ],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [BOB, { kind: 'adjust-cp', delta: 1 }],
      [ALICE, { kind: 'use-stratagem', key: 's1', playerId: CAROL }],
    )

    expect(text(battleReport([...NAMES, { id: CAROL, name: 'Carol' }], history, [ALICE, BOB, CAROL], [0, 1, 1]))).toContain(
      'Alice uses Carol’s Grenade for 1 CP',
    )
  })

  it('leaves out what was undone, because it did not happen', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    const withUndo = [...history, { seq: history.length + 1, by: ALICE, at: 9, command: { kind: 'undo' as const, target: history.length } }]
    expect(text(battleReport(NAMES, withUndo))).not.toContain('Alice scores 5 primary')
  })

  it('reports a scoring settlement as one grouped event', () => {
    const history = log(...started(), [
      ALICE,
      {
        kind: 'score-settlement',
        scores: [
          { category: 'primary', delta: 5 },
          { category: 'secondary', key: 'beacon', delta: 4 },
        ],
      },
    ])
    expect(text(battleReport(NAMES, history)).at(-1)).toBe('Alice settles 5 primary VP, 4 VP on a secondary')
  })

  it('records the round a thing happened in', () => {
    const history = log(...started(), ...turns(6, ALICE), ...turns(6, BOB), [BOB, { kind: 'score', category: 'primary', delta: 3 }])
    expect(battleReport(NAMES, history).at(-1)).toMatchObject({ round: 2, text: 'Bob scores 3 primary' })
  })
})

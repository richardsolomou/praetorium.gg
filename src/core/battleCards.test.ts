import { describe, expect, it } from 'vitest'
import { type BattleState, type Command, commandRefusal, reduceBattle, validate } from './battle'
import type { FrozenStratagemRule, Stratagem } from './battleStratagems'
import { battleView } from './battleView'
import { battleReport } from './battleReport'
import { ALICE, BOB, builtRoster, fold, log, NAMES, PLAYERS, roster, setPrep, started, text, turns } from './battle.fixtures'
import { commandSchema } from './commands'
import { sameLoggedCommand } from './offlineBattle'

type Entry = [string, Command]

const CARDS = [
  { key: 'a', name: 'Behind Enemy Lines' },
  { key: 'b', name: 'Bring It Down' },
  { key: 'c', name: 'Area Denial' },
  { key: 'd', name: 'Storm Hostile Objective' },
  { key: 'e', name: 'Defend Stronghold' },
  { key: 'f', name: 'Cull the Horde' },
]
const cardPrep = (chosen: Parameters<typeof setPrep>[0]): Entry => [ALICE, setPrep(chosen)]
/** Alice's tactical cards, dealt from the whole deck unless a test names another. */
const tactical = (chosen: Parameters<typeof setPrep>[0] = {}) => cardPrep({ secondaryMode: 'tactical', secondaryDeck: CARDS, ...chosen })
const draw = (...secondaries: typeof CARDS): Entry => [ALICE, { kind: 'draw-secondaries', secondaries }]
const REVIEWED: Entry = [ALICE, { kind: 'acknowledge-draw' }]
const ROUND = [...turns(6, ALICE), ...turns(6, BOB)]

const alice = (state: BattleState) => state.players.find((player) => player.id === ALICE)
/** Alice's side of the table, as she reads it. */
const aliceSide = (state: BattleState) => battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]!

describe('stratagems', () => {
  it('checks both reported Stratagem targets in order and accepts older use commands', () => {
    const key = 'double-cross'
    const army = builtRoster('Raiders', ['First pick', 'Second pick', 'Other vehicle', 'Surviving leader'])
    const units = army.roster.built.units
    units[0]!.keywords = ['KABAL', 'DRUKHARI', 'VEHICLE']
    units[1]!.keywords = ['DRUKHARI', 'INFANTRY']
    units[2]!.keywords = ['DRUKHARI', 'VEHICLE']
    units[3]!.keywords = ['KABAL', 'DRUKHARI', 'CHARACTER']
    units[3]!.attachedTo = 'u0'
    const state = fold(
      ...started(army),
      cardPrep({
        stratagems: [
          {
            key,
            name: 'Double Cross',
            cp: 0,
            limit: 'phase',
            targetPicks: [
              { allowed: [['kabal'], ['blades for hire']], excluded: [], attacked: true },
              { allowed: [['drukhari']], excluded: ['vehicle'] },
            ],
          },
        ],
      }),
    )
    const use = (targetPicks?: { unitKey: string; attacked?: true }[]) =>
      commandRefusal(state, ALICE, commandSchema.parse({ kind: 'use-stratagem', key, targetPicks }))?.code
    const attacked = { unitKey: 'u0', attacked: true as const }
    expect(use([attacked, { unitKey: 'u1' }])).toBeUndefined()
    expect(use()).toBeUndefined()
    expect(use([attacked, { unitKey: 'u2' }])).toBe('stratagem-target-ineligible')
    expect(use([attacked, attacked])).toBe('stratagem-target-ineligible')
    expect(use([attacked, { unitKey: 'u3' }])).toBe('stratagem-target-ineligible')
    expect(use([{ unitKey: 'u0' }, { unitKey: 'u1' }])).toBe('stratagem-target-ineligible')
    expect(use([attacked])).toBe('stratagem-target-ineligible')

    const raiders = alice(state)!
    raiders.units[0]!.destroyed = true
    raiders.units[0]!.alive = 0
    const survivors = [{ unitKey: 'u3', attacked: true as const }, { unitKey: 'u1' }]
    expect(use(survivors)).toBeUndefined()
    const ally = { ...raiders, id: 'ally', cp: 0 }
    const team = { ...state, players: [{ ...raiders, units: [] }, ...state.players.slice(1), ally] }
    expect(
      commandRefusal(team, ally.id, commandSchema.parse({ kind: 'use-stratagem', key, playerId: ally.id, targetPicks: survivors })),
    ).toBeNull()
  })

  it.each([{ limit: 'phase' }, { perTarget: 'phase' }] as const)('counts a rule use by its fielded unit with %j', (terms) => {
    const key = 'core.fire-overwatch'
    const record = 'ability:test.sentinel-protocols'
    const army = builtRoster('Defenders', ['First turret', 'Second turret'])
    for (const unit of army.roster.built.units) {
      unit.stratagemRules = [{ key, record, ability: 'Sentinel Protocols', cp: { set: 0 }, otherUses: 'uncounted', ...terms }]
    }
    const base = [
      ...started(commandSchema.parse(army)),
      cardPrep({ stratagems: [{ key, name: 'Fire Overwatch', cp: 1, limit: 'phase' }] }),
    ] satisfies Entry[]
    const use = (unitKey: string) => ({ kind: 'use-stratagem' as const, key, ruleUse: { unitKey, record } })
    const spent = [...base, [ALICE, use('u0')]] satisfies Entry[]
    const state = fold(...spent)
    expect(alice(state)?.uses.at(-1)?.fromRule?.unitKey).toBe('u0')
    expect(validate(state, ALICE, use('u0'))).toBe('Sentinel Protocols has been used this phase')
    expect(validate(state, ALICE, use('u0'), false, true)).toBeNull()
    expect(validate(state, ALICE, use('u1'))).toBeNull()
    const missed = { round: state.round, turn: ALICE, phase: state.phase }
    const later = fold(...spent, ...turns(1, ALICE))
    expect(validate(later, ALICE, { ...use('u0'), missed })).toBe('Sentinel Protocols has been used that phase')
    expect(validate(later, ALICE, use('u0'))).toBeNull()
    expect(validate(fold(...spent, [ALICE, { kind: 'undo', target: spent.length }]), ALICE, use('u0'))).toBeNull()
    const replacement = structuredClone(army)
    replacement.roster.built.units[0]!.name = 'Replacement turret'
    expect(validate(fold(...spent, [ALICE, replacement]), ALICE, use('u0'))).toBeNull()
  })

  it.each([true, false])('spends one shared discount across both core Stratagems with army scope %s', (armyLimit) => {
    const keys = ['core.fire-overwatch', 'core.heroic-intervention'] as const
    const record = 'ability:test.laurels'
    const friendly = { withinInches: 12, recipientKeywords: ['BATTLELINE'] }
    const army = builtRoster('Defenders', ['First holder', 'Second holder'])
    for (const unit of army.roster.built.units) {
      unit.stratagemRules = keys.map((key) => ({
        key,
        record,
        ability: 'Laurels',
        cp: { add: -1 },
        limit: 'battle-round',
        ...(armyLimit ? { armyLimit: true as const } : {}),
        sharedLimit: true,
        friendly,
      }))
    }
    const base = [
      ...started(army),
      cardPrep({ stratagems: keys.map((key) => ({ key, name: key, cp: 1, limit: 'phase' })) }),
    ] satisfies Entry[]
    const use = (key: string, unitKey: string): Command => ({ kind: 'use-stratagem', key, ruleUse: { unitKey, record } })
    expect(aliceSide(fold(...base)).stratagems[0]?.ruleUses?.[0]).toMatchObject({ cp: 0, friendly })
    const spent = fold(...base, [ALICE, use(keys[0], 'u0')])
    expect(commandRefusal(spent, ALICE, use(keys[1], 'u0'))?.code).toBe('stratagem-limit')
    expect(commandRefusal(spent, ALICE, use(keys[1], 'u1'))?.code).toBe(armyLimit ? 'stratagem-limit' : undefined)
    expect(commandRefusal(spent, ALICE, { kind: 'use-stratagem', key: keys[1] })).toBeNull()
  })

  it('records extra Overwatch from its fielded rule and counts only the allowances that rule spends', () => {
    const key = 'core.fire-overwatch'
    const hexmark: FrozenStratagemRule = {
      key,
      record: 'ability:test.inescapable-death',
      ability: 'Inescapable Death',
      cp: { set: 0 },
      limit: 'turn',
      armyLimit: true,
      otherUses: 'ignored',
    }
    const firestrike: FrozenStratagemRule = {
      key,
      record: 'ability:test.sentinel-protocols',
      ability: 'Sentinel Protocols',
      limit: 'phase',
      otherUses: 'uncounted',
    }
    const army = builtRoster('Defenders', ['Hexmark Destroyer', 'Hexmark Destroyer', 'Firestrike Servo-turret'])
    army.roster.built.units.forEach((unit, at) => {
      unit.stratagemRules = [at === 2 ? firestrike : hexmark]
    })
    const standard: Extract<Command, { kind: 'use-stratagem' }> = { kind: 'use-stratagem', key }
    const extra = (unitKey: string, rule: FrozenStratagemRule, cp: number): typeof standard => ({
      ...standard,
      cp,
      ruleUse: { unitKey, record: rule.record },
    })
    const free = extra('u0', hexmark, 0)
    const uncounted = extra('u2', firestrike, 1)
    const movement = [
      ...started(army),
      cardPrep({ stratagems: [{ key, name: 'Fire Overwatch', cp: 1, limit: 'phase', phases: ['movement'], turn: 'opponent-turn' }] }),
      [ALICE, { kind: 'adjust-cp', delta: 3 }],
      ...turns(6, ALICE),
      ...turns(1, BOB),
    ] satisfies Entry[]
    const normalSpent = [...movement, [ALICE, standard]] satisfies Entry[]
    expect(commandRefusal(fold(...normalSpent), ALICE, free)).toBeNull()
    const surcharged = { ...free, cp: 1 }
    expect(commandRefusal(fold(...normalSpent), ALICE, surcharged)).toBeNull()
    expect(alice(fold(...normalSpent, [ALICE, surcharged]))?.uses.at(-1)?.cp).toBe(1)
    expect(commandRefusal(fold(...normalSpent), ALICE, uncounted)).toBeNull()
    expect(commandRefusal(fold(...movement, [ALICE, uncounted]), ALICE, standard)).toBeNull()
    expect(commandRefusal(fold(...movement, [ALICE, free]), ALICE, standard)?.code).toBe('stratagem-limit')
    const used = [...normalSpent, [ALICE, commandSchema.parse(free)]] satisfies Entry[]
    const state = fold(...used)
    expect(alice(state)?.uses.at(-1)).toMatchObject({ cp: 0, fromRule: { record: hexmark.record, armyId: ALICE } })
    expect(commandRefusal(state, ALICE, extra('u1', hexmark, 0))?.message).toContain('Inescapable Death has been used')
    expect(battleReport(NAMES, log(...used)).at(-1)?.text).toContain('using Inescapable Death · Hexmark Destroyer')
    const undone = fold(...used, [ALICE, { kind: 'undo', target: used.length }])
    expect(commandRefusal(undone, ALICE, extra('u1', hexmark, 0))).toBeNull()
    expect(sameLoggedCommand({ ...standard, cp: 0 }, free)).toBe(true)
    expect(sameLoggedCommand(extra('u1', hexmark, 0), free)).toBe(false)
  })

  const STRAT = { key: 's1', name: 'Grenade', cp: 1, limit: 'turn' as const }
  const NEW_ORDERS = {
    // An older pool's card, keyed apart from the rule, so the shared limit is matched by name.
    key: 'chapter-approved.new-orders',
    name: 'New Orders',
    cp: 1,
    limit: 'phase' as const,
    phases: ['command' as const],
    turn: 'your-turn' as const,
  }

  const USE: Command = { kind: 'use-stratagem', key: STRAT.key }
  const armed = (): Entry[] => [...started(), cardPrep({ stratagems: [STRAT] }), [ALICE, { kind: 'adjust-cp', delta: 3 }]]

  const bravery = {
    key: '55e8e302-c2a2-57fb-852d-a88fbb95f6c2',
    name: 'Insane Bravery',
    cp: 1,
    limit: 'battle' as const,
    phases: ['charge' as const],
    turn: 'your-turn' as const,
  }
  const useBravery: Command = { kind: 'use-stratagem', key: bravery.key }
  const withBravery = (...after: Entry[]) => log(...armed(), cardPrep({ stratagems: [bravery] }), ...after)

  it('allows saved Insane Bravery with the incorrect source phase in the Command phase', () => {
    expect(validate(reduceBattle(PLAYERS, withBravery()), ALICE, useBravery)).toBeNull()
  })

  it('exposes corrected Insane Bravery timing without rewriting the saved log', () => {
    const history = withBravery()
    const state = reduceBattle(PLAYERS, history)
    expect([
      alice(state)?.stratagems[0]?.phases,
      (history.at(-1)!.command as Extract<Command, { kind: 'set-prep' }>).stratagems[0]?.phases,
    ]).toEqual([['command'], ['charge']])
  })

  it('keeps the once per battle limit after correcting saved Insane Bravery timing', () => {
    const state = reduceBattle(PLAYERS, withBravery([ALICE, useBravery]))
    expect(validate(state, ALICE, useBravery)).toBe('Insane Bravery has been used this battle')
  })

  it.each([
    ['in the Charge phase', 3, 'Insane Bravery cannot be used in this phase'],
    ['during the opponent Command phase', 6, 'Insane Bravery is used on your turn'],
  ])('refuses corrected Insane Bravery %s', (_title, phases, message) => {
    expect(validate(reduceBattle(PLAYERS, withBravery(...turns(phases, ALICE))), ALICE, useBravery)).toBe(message)
  })

  it('cost command points when used', () => {
    const state = fold(...armed(), [ALICE, USE])
    expect(alice(state)?.cp).toBe(3)
  })

  it('cost the named amount when the board makes them dearer', () => {
    const state = fold(...armed(), [ALICE, { kind: 'use-stratagem', key: 's1', cp: 2 }])
    expect(alice(state)?.cp).toBe(2)
  })

  it.each([
    ['when the named amount is more than the player holds', 5, 'not enough command points'],
    ['a cost outside what a stratagem may ever charge', 99, 'that is not a possible cost'],
  ])('are refused %s', (_title, cp, message) => {
    expect(validate(fold(...armed()), ALICE, { kind: 'use-stratagem', key: 's1', cp })).toBe(message)
  })

  it('expose a usage count in the battle view', () => {
    const state = fold(...armed(), [ALICE, USE])
    expect(aliceSide(state).stratagems[0]?.uses).toBe(1)
  })

  it('cannot be used twice in the same turn when that is the limit, by a code without the name the message carries', () => {
    const state = fold(...armed(), [ALICE, USE])
    expect(commandRefusal(state, ALICE, USE)).toEqual({ code: 'stratagem-limit', message: 'Grenade has been used this turn' })
  })

  it('keeps battle usage when prep is edited', () => {
    const battleLimited = { ...STRAT, limit: 'battle' as const }
    const state = fold(
      ...started(),
      cardPrep({ stratagems: [battleLimited] }),
      [ALICE, { kind: 'adjust-cp', delta: 3 }],
      [ALICE, USE],
      cardPrep({ stratagems: [battleLimited] }),
    )

    expect(validate(state, ALICE, USE)).toBe('Grenade has been used this battle')
  })

  it('come back round in the next turn', () => {
    const history = log(...armed(), [ALICE, USE], ...turns(6, ALICE))
    expect(validate(reduceBattle(PLAYERS, history), ALICE, USE)).toBeNull()
  })

  it('resets a battle-round limit only when the next round begins', () => {
    const card = { ...STRAT, limit: 'battle-round' as const }
    const history: Entry[] = [
      ...started(),
      cardPrep({ stratagems: [card] }),
      [ALICE, { kind: 'adjust-cp', delta: 3 }],
      [ALICE, USE],
      ...turns(6, ALICE),
    ]
    expect(validate(fold(...history), ALICE, USE)).toBe('Grenade has been used this battle round')
    expect(validate(fold(...history, ...turns(6, BOB)), ALICE, USE)).toBeNull()
  })

  it('are refused without the command points to pay for them', () => {
    const state = fold(...started(), cardPrep({ stratagems: [{ ...STRAT, cp: 4 }] }))
    expect(validate(state, ALICE, USE)).toBe('not enough command points')
  })

  it('uses New Orders to discard and replace one active tactical mission atomically', () => {
    const before = fold(...started(), tactical({ stratagems: [NEW_ORDERS] }), draw(...CARDS.slice(0, 2)), REVIEWED)
    const command: Command = {
      kind: 'use-new-orders',
      stratagemKey: NEW_ORDERS.key,
      secondaryKey: CARDS[0]!.key,
      secondary: CARDS[2]!,
    }

    expect(validate(before, ALICE, command)).toBeNull()
    const after = fold(...started(), tactical({ stratagems: [NEW_ORDERS] }), draw(...CARDS.slice(0, 2)), REVIEWED, [ALICE, command])

    expect(alice(after)).toMatchObject({
      cp: 0,
      cpSpent: 1,
      secondaryStatus: { a: 'discarded', b: 'active', c: 'active' },
      secondariesDrawnThisTurn: ['b', 'c'],
      secondariesToReview: ['c'],
    })
    expect(after.drawAcknowledged).toBe(false)
  })

  it('redraws a returned New Orders replacement when the discarded mission was carried into the turn', () => {
    const history = log(
      ...started(),
      tactical({ stratagems: [NEW_ORDERS] }),
      draw(...CARDS.slice(0, 2)),
      REVIEWED,
      ...ROUND,
      draw(...CARDS.slice(2, 4)),
      REVIEWED,
      [
        ALICE,
        {
          kind: 'use-new-orders',
          stratagemKey: NEW_ORDERS.key,
          secondaryKey: CARDS[0]!.key,
          secondary: CARDS[4]!,
        },
      ],
      [ALICE, { kind: 'set-secondary-status', key: CARDS[4]!.key, status: 'returned' }],
    )
    const state = reduceBattle(PLAYERS, history)

    expect(alice(state)).toMatchObject({
      additionalSecondaryDrawsThisTurn: 1,
      secondariesDrawnThisTurn: ['c', 'd'],
    })
    expect(validate(state, ALICE, { kind: 'draw-secondary', secondary: CARDS[5]! })).toBeNull()
  })

  it('refuses New Orders without an active tactical mission', () => {
    const state = fold(...started(), tactical({ stratagems: [NEW_ORDERS] }))
    const command: Command = {
      kind: 'use-new-orders',
      stratagemKey: NEW_ORDERS.key,
      secondaryKey: CARDS[0]!.key,
      secondary: CARDS[0]!,
    }

    expect(validate(state, ALICE, command)).toBe('no secondary mission is active')
  })

  describe('New Orders as the tactical mission rule', () => {
    const dealt = (stratagems: Stratagem[], ...after: Entry[]) =>
      log(...started(), tactical({ stratagems }), [ALICE, { kind: 'adjust-cp', delta: 3 }], draw(...CARDS.slice(0, 2)), REVIEWED, ...after)
    const replace = (
      secondaryKey: string,
      secondary: (typeof CARDS)[number],
      stratagemKey?: string,
    ): Extract<Command, { kind: 'use-new-orders' }> => ({
      kind: 'use-new-orders',
      secondaryKey,
      secondary,
      ...(stratagemKey ? { stratagemKey } : {}),
    })

    it('replaces a card once per battle for a side whose pool has no New Orders card', () => {
      const used = reduceBattle(PLAYERS, dealt([], [ALICE, replace('a', CARDS[2]!)]))
      expect(alice(used)).toMatchObject({ cpSpent: 1, secondaryStatus: { a: 'discarded', b: 'active', c: 'active' } })
      expect(validate(used, ALICE, replace('b', CARDS[3]!))).toBe('New Orders has been used this battle')
    })

    it('counts a use of the old New Orders card against the rule', () => {
      const state = reduceBattle(PLAYERS, dealt([NEW_ORDERS], [ALICE, replace('a', CARDS[2]!, NEW_ORDERS.key)]))
      expect(validate(state, ALICE, replace('b', CARDS[3]!))).toBe('New Orders has been used this battle')
    })

    it('folds a battle that used the old per-phase card twice exactly as it was played', () => {
      const state = reduceBattle(
        PLAYERS,
        dealt([NEW_ORDERS], [ALICE, replace('a', CARDS[2]!, NEW_ORDERS.key)], [ALICE, replace('b', CARDS[3]!, NEW_ORDERS.key)]),
      )
      expect(alice(state)).toMatchObject({
        cpSpent: 2,
        secondaryStatus: { a: 'discarded', b: 'discarded', c: 'active', d: 'active' },
      })
      expect(alice(state)?.uses.map((use) => use.key)).toEqual([NEW_ORDERS.key, NEW_ORDERS.key])
    })

    it('refuses New Orders outside the side’s own Command phase or without tactical secondaries', () => {
      expect(validate(reduceBattle(PLAYERS, dealt([], ...turns(1, ALICE))), ALICE, replace('a', CARDS[2]!))).toBe(
        'New Orders cannot be used in this phase',
      )
      expect(validate(reduceBattle(PLAYERS, dealt([], ...turns(6, ALICE))), ALICE, replace('a', CARDS[2]!))).toBe(
        'New Orders is used on your turn',
      )
      const fixed = fold(...started(), cardPrep({ secondaries: CARDS.slice(0, 2) }))
      expect(validate(fixed, ALICE, replace('a', CARDS[2]!))).toBe('New Orders requires tactical secondary missions')
    })

    it('keeps the old card in the pool, refused as a stratagem, and offers the rule in its place', () => {
      const view = battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, dealt([NEW_ORDERS, STRAT])), ALICE)
      const player = view.players.find((candidate) => candidate.id === ALICE)
      expect(player?.stratagems.map((stratagem) => [stratagem.key, stratagem.refusal])).toEqual([
        [NEW_ORDERS.key, 'New Orders is used on a tactical secondary mission'],
        [STRAT.key, null],
      ])
      expect(player?.newOrders).toEqual({ cp: 1, refusal: null })
    })

    it('charges the rule its fixed 1 CP', () => {
      const state = reduceBattle(PLAYERS, dealt([]))
      expect(validate(state, ALICE, { ...replace('a', CARDS[2]!), cp: 0 })).toBe('New Orders costs 1 CP')
    })

    it('refuses spending New Orders as a plain stratagem', () => {
      expect(validate(reduceBattle(PLAYERS, dealt([NEW_ORDERS])), ALICE, { kind: 'use-stratagem', key: NEW_ORDERS.key })).toBe(
        'New Orders is used on a tactical secondary mission',
      )
    })
  })

  it('belong to the player who wrote them down', () => {
    const state = fold(...armed())
    expect(validate(state, BOB, USE)).toBe('that is not one of your stratagems')
  })

  it('can be used by another participant on the player’s behalf', () => {
    const command: Command = { kind: 'use-stratagem', key: 's1', playerId: ALICE }
    const state = fold(...armed(), [BOB, command])

    expect(validate(fold(...armed()), BOB, command)).toBeNull()
    expect(alice(state)).toMatchObject({ cp: 3, uses: [{ key: 's1' }] })
  })

  it('are offered to the interface with the reason they cannot be used', () => {
    const state = fold(...armed(), [ALICE, USE])
    const view = battleView({ token: 'abc' }, NAMES, state, ALICE)
    expect(view.players.find((player) => player.isViewer)?.stratagems[0]?.refusal).toBe('Grenade has been used this turn')
  })

  it('are offered at a cheaper price when the printed one is beyond the pool', () => {
    const pricey = { ...STRAT, cp: 5 }
    const state = fold(...armed(), cardPrep({ stratagems: [pricey] }))
    const view = battleView({ token: 'abc' }, NAMES, state, ALICE)
    expect(view.players.find((player) => player.isViewer)?.stratagems[0]?.refusalAtAnyCost).toBeNull()
  })

  it.each([
    ['refuses a phase the stratagem is not used in', { phases: ['fight'] }, 0, 'Grenade cannot be used in this phase'],
    ['allows the phase the stratagem is used in', { phases: ['fight'] }, 4, null],
    ['refuses your own turn to an opponent’s turn stratagem', { turn: 'opponent-turn' }, 0, 'Grenade is used on your opponent’s turn'],
    ['allows an opponent’s turn stratagem on the opponent’s turn', { turn: 'opponent-turn' }, 6, null],
  ] satisfies [string, Partial<Stratagem>, number, string | null][])('%s', (_title, timing, phases, refusal) => {
    const state = fold(...started(), cardPrep({ stratagems: [{ ...STRAT, ...timing }] }), ...turns(phases, ALICE))
    expect(validate(state, ALICE, USE)).toBe(refusal)
  })

  it('times a stratagem by the turn its window names for each phase', () => {
    const timed = {
      ...STRAT,
      phases: ['shooting', 'fight'] as ['shooting', 'fight'],
      turn: 'either' as const,
      windows: [
        { phase: 'shooting' as const, turn: 'opponent-turn' as const },
        { phase: 'fight' as const, turn: 'either' as const },
      ],
    }
    const prep: Entry = cardPrep({ stratagems: [timed] })
    const at = (phases: number) => validate(fold(...started(), prep, ...turns(phases, ALICE)), ALICE, USE)
    expect([at(2), at(4)]).toEqual(['Grenade is used on your opponent’s turn in this phase', null])
  })
})

describe('secondaries', () => {
  const named = (): Entry[] => [...started(), cardPrep({ secondaries: CARDS.slice(0, 2) })]
  const tacticalEnd = (...extra: Entry[]) =>
    fold(...started(), tactical({ secondaries: CARDS.slice(0, 1), secondaryDeck: CARDS.slice(0, 1) }), ...turns(5, ALICE), ...extra)

  it('are scored one at a time', () => {
    const state = fold(...named(), [ALICE, { kind: 'score-secondary', key: 'a', delta: 4 }])
    expect(alice(state)?.scored.a).toBe(4)
  })

  it('add up to the secondary total', () => {
    const history = log(
      ...named(),
      [ALICE, { kind: 'score-secondary', key: 'a', delta: 4 }],
      [ALICE, { kind: 'score-secondary', key: 'b', delta: 3 }],
    )
    expect(alice(reduceBattle(PLAYERS, history))?.secondary).toBe(7)
  })

  it.each(['achieved', 'discarded', 'returned'] as const)('carries %s lifecycle state into the view', (status) => {
    const state = fold(...named(), [ALICE, { kind: 'set-secondary-status', key: 'a', status }])
    expect(aliceSide(state).secondaries[0]?.status).toBe(status)
  })

  it('reports putting a card back differently from giving up on it', () => {
    const returned = log(...named(), [ALICE, { kind: 'set-secondary-status', key: 'a', status: 'returned' }])
    expect(text(battleReport(NAMES, returned))).toContain('Alice puts Behind Enemy Lines back in the deck')

    const discarded = log(...named(), [ALICE, { kind: 'set-secondary-status', key: 'a', status: 'discarded' }])
    expect(text(battleReport(NAMES, discarded))).toContain('Alice marks Behind Enemy Lines discarded')
  })

  it('reports which mission replaces one put back into the deck', () => {
    const history = log(...named(), [ALICE, { kind: 'set-secondary-status', key: 'a', status: 'returned' }], draw(CARDS[2]!))

    expect(text(battleReport(NAMES, history))).toContain('Alice puts Behind Enemy Lines back in the deck and draws Area Denial')
  })

  it('discards a chosen active tactical secondary and gains one command point atomically', () => {
    const command: Command = { kind: 'resolve-tactical-hand', keys: ['a'], gainCp: true }
    const before = tacticalEnd()
    const after = tacticalEnd([ALICE, command])

    expect(validate(before, ALICE, command)).toBeNull()
    expect(alice(after)).toMatchObject({ cp: 2, cpGained: 2, secondaryStatus: { a: 'discarded' } })
    expect(text(battleReport(NAMES, log(...started(), [ALICE, command])))).toContain('Alice discards a secondary and gains 1 CP')
  })

  it('only offers the discard gain at the end of the active tactical side’s turn', () => {
    const command: Command = { kind: 'resolve-tactical-hand', keys: ['a'], gainCp: true }
    expect(validate(fold(...started()), ALICE, command)).toBe('resolve tactical missions at the end of your turn')
    expect(validate(tacticalEnd(), BOB, command)).toBe('resolve tactical missions at the end of your turn')
  })

  it('does not grant a second additional command point in the round', () => {
    const gained = tacticalEnd([ALICE, { kind: 'adjust-cp', delta: 1 }])
    expect(validate(gained, ALICE, { kind: 'resolve-tactical-hand', keys: ['a'], gainCp: true })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )
  })

  it('discards a chosen tactical secondary without a command point when none is requested', () => {
    const command: Command = { kind: 'resolve-tactical-hand', keys: ['a'] }
    const after = tacticalEnd([ALICE, command])

    expect(validate(tacticalEnd(), ALICE, command)).toBeNull()
    expect(alice(after)?.secondaryStatus).toMatchObject({ a: 'discarded' })
    expect(alice(after)?.cp).toBe(1)
  })

  it('leaves the tactical hand untouched when nothing is chosen to discard', () => {
    const command: Command = { kind: 'resolve-tactical-hand', keys: [] }
    const after = tacticalEnd([ALICE, command])

    expect(validate(tacticalEnd(), ALICE, command)).toBeNull()
    expect(alice(after)?.secondaryStatus).toMatchObject({ a: 'active' })
  })

  it('refuses to end the turn before the tactical hand is reviewed', () => {
    expect(validate(tacticalEnd(), ALICE, { kind: 'advance' })).toBe('review the tactical hand before ending the turn')
  })

  it('ends the turn without a hand review once the round’s additional CP is gained', () => {
    expect(validate(tacticalEnd([ALICE, { kind: 'adjust-cp', delta: 1 }]), ALICE, { kind: 'advance' })).toBeNull()
  })

  describe('beside a gain exempt from the round’s limit', () => {
    /** Builds a history the way the repository does, refusing any command the domain refuses. */
    const play = (history: Entry[], ...after: Entry[]) => {
      const done = [...history]
      for (const [by, command] of after) {
        const refused = validate(fold(...done), by, command)
        if (refused) throw new Error(`${command.kind}: ${refused}`)
        done.push([by, command])
      }
      return done
    }
    /** The deck set before the battle begins, two cards drawn and reviewed, and Alice's turn played to its End phase. */
    const handAtEnd = () =>
      play(
        [],
        [ALICE, roster('Ultramarines')],
        [BOB, roster('Death Guard')],
        tactical(),
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        draw(...CARDS.slice(0, 2)),
        REVIEWED,
        ...turns(5, ALICE),
      )
    const exempt: Entry = [ALICE, { kind: 'adjust-cp', delta: 2, exempt: true }]
    const discard: Entry = [ALICE, { kind: 'resolve-tactical-hand', keys: ['a'], gainCp: true }]

    it('still asks for the hand review after an exempt gain', () => {
      expect(validate(fold(...play(handAtEnd(), exempt)), ALICE, { kind: 'advance' })).toBe(
        'review the tactical hand before ending the turn',
      )
    })

    it.each([
      ['the exempt gain first', [exempt, discard]],
      ['the discard first', [discard, exempt]],
    ])('takes both gains with %s, then ends the turn', (_, gains) => {
      const history = play(handAtEnd(), ...gains)
      const side = aliceSide(fold(...history))

      expect([side.cp, side.cpGained, side.cpByRound[0], side.canGainCp]).toEqual([4, 4, 4, false])
      expect(validate(fold(...history), ALICE, { kind: 'advance' })).toBeNull()
    })
  })

  it('refuses to grant a command point when nothing is discarded', () => {
    expect(validate(tacticalEnd(), ALICE, { kind: 'resolve-tactical-hand', keys: [], gainCp: true })).toBe(
      'discard a secondary to gain a command point',
    )
  })

  it('resolves chosen cards while granting at most one CP from the discard', () => {
    const history: Entry[] = [
      ...started(),
      tactical({ secondaries: CARDS.slice(0, 2) }),
      ...turns(5, ALICE),
      [ALICE, { kind: 'resolve-tactical-hand', keys: ['a', 'b'], gainCp: true }],
      [ALICE, { kind: 'advance' }],
      ...turns(6, BOB),
    ]
    const nextTurn = fold(...history)

    expect(alice(nextTurn)).toMatchObject({ cp: 4, secondaryStatus: { a: 'discarded', b: 'discarded' } })
    expect(validate(nextTurn, ALICE, { kind: 'draw-secondary', secondary: CARDS[2]! })).toBeNull()
    const oneDrawn = fold(...history, [ALICE, { kind: 'draw-secondary', secondary: CARDS[2]! }])
    expect(validate(oneDrawn, ALICE, { kind: 'draw-secondary', secondary: CARDS[3]! })).toBeNull()
  })

  it('draws and undoes a complete tactical refill as one action', () => {
    const history = log(...started(), tactical(), draw(...CARDS.slice(0, 2)))
    const drawn = reduceBattle(PLAYERS, history)
    expect(alice(drawn)).toMatchObject({ secondaryStatus: { a: 'active', b: 'active' } })

    const undone = reduceBattle(PLAYERS, [
      ...history,
      { seq: history.length + 1, by: BOB, at: 9, command: { kind: 'undo', target: history.length } },
    ])
    expect(alice(undone)?.secondaries).toEqual([])
  })

  it('allows one card in an atomic partial-hand refill', () => {
    const state = fold(...started(), tactical(), [ALICE, { kind: 'draw-secondary', secondary: CARDS[0]! }])
    expect(validate(state, ALICE, { kind: 'draw-secondaries', secondaries: [CARDS[1]!] })).toBeNull()
  })

  it('draw replacements only for tactical missions', () => {
    const state = fold(...started(), tactical({ secondaries: CARDS.slice(0, 1) }), [
      ALICE,
      { kind: 'draw-secondary', secondary: CARDS[1]! },
    ])
    expect(alice(state)?.secondaries.map((secondary) => secondary.name)).toEqual(['Behind Enemy Lines', 'Bring It Down'])
  })

  it('derives the remaining tactical deck from cards already seen', () => {
    const state = fold(...started(), tactical({ secondaries: CARDS.slice(0, 2) }))
    expect(aliceSide(state).remainingSecondaries).toEqual(CARDS.slice(2))
  })

  it('replays a secret mission from an older log as an ordinary card that keeps its score', () => {
    const secret = {
      key: 'secret-a',
      name: 'Hold the Line',
      awards: [
        {
          vp: 5,
          per: null,
          mode: null,
          max: null,
          group: null,
          criteria: 'Hold the objective.',
          trigger: { timing: 'end-of-turn' as const, phase: null, playerTurn: 'opponent-turn' as const, roundMin: null, roundMax: null },
        },
      ],
    }
    const rounds = Array.from({ length: 5 }, () => ROUND).flat()
    const finished = fold(
      ...started(),
      [ALICE, { kind: 'select-secret', secondary: secret }],
      ...rounds,
      [BOB, { kind: 'reveal-secret', playerId: ALICE }],
      [ALICE, { kind: 'score-settlement', round: 5, scores: [{ category: 'secondary', key: secret.key, delta: 5 }] }],
      [BOB, { kind: 'settle-opponent-turn' }],
    )

    expect([
      finished.status,
      alice(finished)?.scored[secret.key],
      battleView({ token: 'abc' }, NAMES, finished, BOB).players[0]?.secondaries[0]?.name,
    ]).toEqual(['finished', 5, 'Hold the Line'])
  })

  it.each<[string, Command]>([
    [
      'a new secret mission, which no supported mission pack has',
      { kind: 'select-secret', secondary: { key: 'secret-a', name: 'Hold the Line' } },
    ],
    ['to reveal a secret mission, which older logs replay as an ordinary card', { kind: 'reveal-secret' }],
  ])('refuses %s', (_title, command) => {
    expect(commandRefusal(fold(...started()), ALICE, command)?.code).toBe('secret-missions-unsupported')
  })

  it('lets legacy tactical battles continue without an authoritative deck', () => {
    const state = fold(...started(), cardPrep({ secondaryMode: 'tactical', secondaries: [CARDS[0]!] }))

    expect(validate(state, ALICE, { kind: 'draw-secondary', secondary: CARDS[1]! })).toBeNull()
  })

  it('refuses a draw outside the authoritative deck', () => {
    const state = fold(...started(), tactical({ secondaryDeck: [CARDS[0]!] }))

    expect(validate(state, ALICE, { kind: 'draw-secondary', secondary: CARDS[1]! })).toBe('that secondary is not in your deck')
  })

  it('refuses a third secondary in the same turn', () => {
    const state = fold(...started(), tactical(), draw(...CARDS.slice(0, 2)))

    expect(validate(state, ALICE, { kind: 'draw-secondary', secondary: CARDS[2]! })).toBe(
      'you have already drawn your secondaries this turn',
    )
  })

  it('keeps an unresolved secondary in hand and still draws two more at the top of the next turn', () => {
    const state = fold(
      ...started(),
      tactical(),
      draw(...CARDS.slice(0, 2)),
      // Neither card is scored or discarded, so a full round trip — Alice through to
      // `end`, then Bob's whole turn — should still find both waiting when Alice's
      // next turn comes owing two more regardless.
      ...ROUND,
    )

    expect(alice(state)?.secondaryStatus).toEqual({ a: 'active', b: 'active' })
    expect(alice(state)?.secondariesDrawnThisTurn).toEqual([])
    expect(state.round).toBe(2)
    expect(validate(state, ALICE, { kind: 'draw-secondaries', secondaries: CARDS.slice(2, 4) })).toBeNull()
    expect(validate(state, ALICE, { kind: 'draw-secondaries', secondaries: CARDS.slice(2, 3) })).toBe(
      'draw every card owed for this turn together',
    )

    const validated = fold(...started(), tactical(), draw(...CARDS.slice(0, 2)), ...ROUND, draw(...CARDS.slice(2, 4)))
    expect(alice(validated)?.secondaries.map((secondary) => secondary.key)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('puts a card back the moment it is drawn without spending one of the turn’s two draws', () => {
    const state = fold(...started(), tactical(), draw(...CARDS.slice(0, 2)), [
      ALICE,
      { kind: 'set-secondary-status', key: 'b', status: 'returned' },
    ])

    // The card put back leaves the turn's tally; the one still in hand is what it dealt.
    expect(alice(state)?.secondariesDrawnThisTurn).toEqual(['a'])
    expect(validate(state, ALICE, { kind: 'draw-secondary', secondary: CARDS[2]! })).toBeNull()
  })

  /**
   * A hand carries what it did not score, so most turns open holding cards the turn
   * did not deal — and only what the turn dealt may go back to the deck.
   */
  it('names the cards this turn dealt apart from the ones the hand was carrying', () => {
    const state = fold(...started(), tactical(), draw(...CARDS.slice(0, 2)), ...ROUND, draw(...CARDS.slice(2, 4)))

    // Four in hand, two of them this turn's.
    expect(alice(state)?.secondaries.map((secondary) => secondary.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(alice(state)?.secondariesDrawnThisTurn).toEqual(['c', 'd'])

    // Putting back a card carried from an earlier turn frees no draw, because it was
    // never one of this turn's two.
    const carried = fold(...started(), tactical(), draw(...CARDS.slice(0, 2)), ...ROUND, draw(...CARDS.slice(2, 4)), [
      ALICE,
      { kind: 'set-secondary-status', key: 'a', status: 'returned' },
    ])

    expect(alice(carried)?.secondariesDrawnThisTurn).toEqual(['c', 'd'])
    expect(validate(carried, ALICE, { kind: 'draw-secondary', secondary: CARDS[4]! })).toBe(
      'you have already drawn your secondaries this turn',
    )
  })

  it.each([
    ['a draw', 'draw-secondary'],
    ['an older secret mission', 'select-secret'],
  ] as const)('uses the deck name when the payload of %s is altered', (_title, kind) => {
    const state = fold(...started(), tactical(), [ALICE, { kind, secondary: { key: 'a', name: 'Altered' } }])
    expect(state.players[0]?.secondaries[0]?.name).toBe('Behind Enemy Lines')
  })

  it('keeps score corrections in the round ledger when prep changes', () => {
    const state = fold(
      ...named(),
      [ALICE, { kind: 'correct-player', playerId: ALICE, resource: 'secondary', delta: 3 }],
      cardPrep({ secondaries: [CARDS[1]!] }),
    )

    expect(aliceSide(state).rounds[0]?.secondary).toBe(3)
  })

  it('keeps unnamed secondary scores when a roster applies saved prep', () => {
    const replacement = roster('Replacement')
    replacement.prep = null
    const state = fold(...started(), [ALICE, { kind: 'score', category: 'secondary', delta: 5 }], [ALICE, replacement])

    const player = aliceSide(state)
    expect(player.secondary).toBe(5)
    expect(player.rounds[0]?.secondary).toBe(5)
  })

  it('take over from the undifferentiated pile once named', () => {
    // Two ways of adding to one total is how a breakdown stops adding up.
    const state = fold(...named())
    expect(validate(state, ALICE, { kind: 'score', category: 'secondary', delta: 3 })).toBe('score the secondary by name')
  })

  it('stop contributing when they are taken off the list', () => {
    const history = log(...named(), [ALICE, { kind: 'score-secondary', key: 'a', delta: 4 }], cardPrep({ secondaries: [CARDS[1]!] }))
    expect(alice(reduceBattle(PLAYERS, history))?.secondary).toBe(0)
  })

  it('are refused a score they do not have', () => {
    const state = fold(...named())
    expect(validate(state, ALICE, { kind: 'score-secondary', key: 'a', delta: -1 })).toBe('that would go below zero')
  })
})

import { describe, expect, it } from 'vitest'
import {
  type Command,
  importedCommandRefusal,
  reduceBattle,
  sidePaintedPoints,
  strategicReservePoints,
  transportLabel,
  transportLoadOf,
  unitFormationRefusal,
  validate,
} from './battle'
import { battleView } from './battleView'
import { battleReport } from './battleReport'
import { ALICE, BOB, CAROL, NAMES, PLAYERS, attachedRoster, builtRoster, log, roster, started, text } from './battle.fixtures'
import { guestSeatId } from './newBattle'

describe('a reported tournament score', () => {
  const report = { kind: 'report-result', vp: { [ALICE]: 72, [BOB]: 60 } } as const
  const event = { kind: 'lock-sealed-event-rosters', sealedEventToken: 'event', eventToken: 'event' } as const
  const reported = () => reduceBattle(PLAYERS, log([ALICE, event], [ALICE, report]))

  it('only applies to a tournament table', () => {
    expect(validate(reduceBattle(PLAYERS, []), ALICE, report)).toBe('only a tournament table can report a score')
  })

  it('lets the organizer running a league fixture report it', () => {
    expect(validate(reduceBattle(PLAYERS, []), 'organizer', report, true)).toBeNull()
  })

  it('finishes the battle on exactly the reported scores', () => {
    const state = reported()
    expect([
      state.status,
      state.result?.reason,
      state.players.map((player) => player.primary + player.secondary + sidePaintedPoints(state, player.side)),
    ]).toEqual(['finished', 'reported', [72, 60]])
  })

  it('needs a score for each seat', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, event]))
    expect(validate(state, ALICE, { kind: 'report-result', vp: { [ALICE]: 72 } })).toBe('give a score for each player')
  })

  it('lets an organizer without a seat report but no other outsider', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, event]))
    expect([validate(state, 'organizer', report, true), validate(state, 'stranger', report)]).toEqual([null, 'you are not in this battle'])
  })

  it('goes back to setup when a battle reported before it started is reopened', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, event], [ALICE, report], [ALICE, { kind: 'reopen-battle' }]))
    expect([state.status, state.result, state.players[0]!.primary]).toEqual(['setup', null, 0])
  })
})

describe('a score reported by another tracker', () => {
  const report = { kind: 'report-result', vp: { [ALICE]: 72, [BOB]: 60 } } as const
  const fresh = () => reduceBattle(PLAYERS, [])

  it('is accepted from a seated player on a table outside any tournament', () => {
    expect([importedCommandRefusal(fresh(), ALICE, report), validate(fresh(), ALICE, report)]).toEqual([
      null,
      'only a tournament table can report a score',
    ])
  })

  it('still refuses a finished battle, an outsider and a missing score', () => {
    const finished = reduceBattle(PLAYERS, log(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]))
    expect([
      importedCommandRefusal(finished, ALICE, report),
      importedCommandRefusal(fresh(), 'stranger', report),
      importedCommandRefusal(fresh(), ALICE, { kind: 'report-result', vp: { [ALICE]: 72 } }),
    ]).toEqual(['the battle is over', 'you are not in this battle', 'give a score for each player'])
  })
})

describe('an organizer-set battlefield', () => {
  const fixed = { kind: 'fix-battlefield', patternId: 'dawn', terrainLayoutId: 'layout' } as const
  const state = () => reduceBattle(PLAYERS, log([ALICE, fixed]))

  it('stops a player setting it', () => {
    expect(validate(reduceBattle(PLAYERS, []), ALICE, fixed)).toBe('only the organizer can set this battlefield')
  })

  it('stops a side changing the Force Disposition it was set for', () => {
    expect(validate(state(), ALICE, { kind: 'set-side-disposition', side: 0, disposition: 'recon' })).toBe(
      'the organizer set this battlefield for these Force Dispositions',
    )
  })

  it('lets an organizer without a seat change it during setup', () => {
    expect(validate(state(), 'organizer', { ...fixed, patternId: 'dusk' }, true)).toBeNull()
  })

  it.each<[string, Command]>([
    ['set-battlefield', { kind: 'set-battlefield', patternId: 'dusk', terrainLayoutId: 'other' }],
    ['set-deployment', { kind: 'set-deployment', patternId: 'dusk' }],
  ])('refuses %s from a player', (_, command) => {
    expect(validate(state(), ALICE, command)).toBe('the organizer set this battlefield')
  })

  it('applies the battlefield without a seated sender', () => {
    const after = reduceBattle(PLAYERS, log(['organizer', fixed]))
    expect([after.deploymentId, after.settings.terrainLayoutId, after.battlefieldFixed]).toEqual(['dawn', 'layout', true])
  })

  it('refuses changes once the battle has started', () => {
    expect(validate(reduceBattle(PLAYERS, log(...started())), 'organizer', fixed, true)).toBe('the battle has started')
  })
})

describe('an organizer-set chess clock', () => {
  const fixed = { kind: 'fix-clock', minutes: 90 } as const
  const configure = (clockLimitMinutes: number | null): Command => ({
    kind: 'configure-battle',
    limit: null,
    missionPackId: null,
    terrainLayoutId: null,
    twistId: null,
    clockLimitMinutes,
  })

  it('stops a player setting it', () => {
    expect(validate(reduceBattle(PLAYERS, []), ALICE, fixed)).toBe('only the organizer can set this chess clock')
  })

  it('applies the limit without a seated sender', () => {
    const after = reduceBattle(PLAYERS, log(['organizer', fixed]))
    expect([after.settings.clockLimitMinutes, after.clockFixed]).toEqual([90, true])
  })

  it('refuses a setup change to the limit', () => {
    expect(validate(reduceBattle(PLAYERS, log(['organizer', fixed])), ALICE, configure(60))).toBe('the organizer set this chess clock')
  })

  it('hands the choice back when the organizer lifts it', () => {
    const after = reduceBattle(PLAYERS, log(['organizer', fixed], ['organizer', { kind: 'fix-clock', minutes: null }]))
    expect(validate(after, ALICE, configure(60))).toBeNull()
  })

  it('refuses changes once the battle has started', () => {
    expect(validate(reduceBattle(PLAYERS, log(...started())), 'organizer', fixed, true)).toBe('the battle has started')
  })
})

describe('battle management', () => {
  it('requires a conceding player for a concession', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded' })).toBe('choose who conceded')
  })

  it('refuses to call a battle early', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBe(
      'a battle ends after its last turn or by concession',
    )
  })

  it('lets a practice battle finish early', () => {
    const state = reduceBattle(PLAYERS, log(...started()), undefined, [BOB])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBeNull()
  })

  it('refuses to call a guest battle early', () => {
    const guest = guestSeatId('battle', 0)
    const history = log(
      [ALICE, roster('Ultramarines')],
      [guest, roster('Death Guard')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )
    const state = reduceBattle([ALICE, guest], history, undefined, [guest])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBe(
      'a battle ends after its last turn or by concession',
    )
  })

  it('records natural completion only from the final turn', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'completed' })).toBe('a battle ends after its last turn or by concession')
  })
  it('records concessions and who conceded', () => {
    const state = reduceBattle(PLAYERS, log(...started(), [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }]))
    expect(state).toMatchObject({ status: 'finished', result: { reason: 'conceded', concededBy: BOB } })
  })

  it('allows any seated player to record another player conceding', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB })).toBeNull()
  })

  it('refuses a concession from someone outside the battle', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: CAROL })).toBe('that player is not in this battle')
  })

  it('does not let a practice opponent concede', () => {
    const state = reduceBattle(PLAYERS, log(...started()), undefined, [BOB])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB })).toBe('a practice opponent cannot concede')
  })

  it('records a guest conceding', () => {
    const guest = guestSeatId('battle', 0)
    const history = log(
      [ALICE, roster('Ultramarines')],
      [guest, roster('Death Guard')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )
    const state = reduceBattle([ALICE, guest], history, undefined, [guest])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: guest })).toBeNull()
  })

  it('can reopen a finished battle without discarding its score', () => {
    const history = log(
      ...started(),
      [ALICE, { kind: 'score', category: 'primary', delta: 5 }],
      [ALICE, { kind: 'end-battle', reason: 'finished-early' }],
      [BOB, { kind: 'reopen-battle' }],
    )
    const state = reduceBattle(PLAYERS, history)
    expect(state.status).toBe('playing')
    expect(state.players[0]?.primary).toBe(5)
  })

  it('pays the painted-army bonus as the battle begins', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { kind: 'set-painted', painted: true }], ...started()))
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ painted: true, paintedPoints: 10, total: 10 })
  })

  it('keeps the painted-army bonus out of the total while the table is still setting up', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { kind: 'set-painted', painted: true }]))
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ painted: true, paintedPoints: 10, total: 0 })
  })

  it('carries the painted-army bonus into the finished total', () => {
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, { kind: 'set-painted', painted: true }], ...started(), [ALICE, { kind: 'end-battle', reason: 'finished-early' }]),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ paintedPoints: 10, total: 10 })
  })

  it('refuses a battle ready bonus once the battle has started', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'set-painted', painted: true })).toBe('the battle ready bonus is set before the battle begins')
  })

  it('cannot take back the moment the battle began', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(state.undoable).toBeNull()
  })

  it('names whose army a battle ready bonus was recorded for', () => {
    const history = log([BOB, roster('Death Guard')], [ALICE, { kind: 'set-painted', painted: true, playerId: BOB }])
    expect(text(battleReport(NAMES, history))).toContain('Alice marks Bob’s army battle ready')
  })

  it('says the army is your own when you record your own bonus', () => {
    const history = log([ALICE, roster('Ultramarines')], [ALICE, { kind: 'set-painted', painted: true, playerId: ALICE }])
    expect(text(battleReport(NAMES, history))).toContain('Alice marks their army battle ready')
  })

  it('lets one device arrange an ally’s reserves while the table is being set', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [BOB, builtRoster('Death Guard', ['Plague Marines'])],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: BOB }],
      ),
    )
    expect(state.players[1]?.units[0]?.formation).toBe('strategic-reserves')
  })

  it('records an embarked unit and its transport through the battle view and report', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const history = log(
      [ALICE, armyRoster],
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' }],
    )
    const state = reduceBattle(PLAYERS, history)

    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.units[0]).toMatchObject({
      formation: 'embarked',
      embarkedIn: 'u1',
    })
    expect(text(battleReport(NAMES, history))).toContain('Alice embarks their Intercessors in Rhino')
  })

  it('moves an attached character with the embarked unit and clears the transport when it disembarks', () => {
    const armyRoster = attachedRoster()
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units.push({
      key: 'u2',
      name: 'Rhino',
      points: 100,
      models: 1,
      transport: true,
      transportRule: 'This model has a transport capacity of 12 INFANTRY models.',
    })
    const embarked = log(
      [ALICE, armyRoster],
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' }],
    )
    expect(
      reduceBattle(PLAYERS, embarked)
        .players[0]?.units.slice(0, 2)
        .map((unit) => unit.embarkedIn),
    ).toEqual(['u2', 'u2'])
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, armyRoster],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'battlefield' }],
      ),
    )

    expect(state.players[0]?.units.map((unit) => [unit.formation, unit.embarkedIn])).toEqual([
      ['battlefield', undefined],
      ['battlefield', undefined],
      ['battlefield', undefined],
    ])
  })

  it('rejects an unknown, opposing, or non-transport destination', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster], [BOB, builtRoster('Death Guard', ['Rhino'])]))
    const embark = (transportKey?: string): Extract<Command, { kind: 'set-unit-formation' }> => ({
      kind: 'set-unit-formation',
      unitKey: 'u0',
      formation: 'embarked',
      ...(transportKey ? { transportKey } : {}),
    })

    expect(validate(state, ALICE, embark())).toBe('choose a transport for the embarked unit')
    expect(validate(state, ALICE, embark('missing'))).toBe('choose a transport in this army')
    expect(validate(state, ALICE, embark('u0'))).toBe('choose a transport in this army')
    expect(validate(state, ALICE, { ...embark('u1'), unitKey: 'u0', playerId: BOB })).toBe('choose a transport in this army')
    expect(validate(state, ALICE, { ...embark('u1'), unitKey: 'u1' })).toBe('a transport cannot embark in another transport')
    expect(validate(state, ALICE, embark('u1'))).toBeNull()
  })

  it.each([
    ['fits exactly with its leader', 6, null],
    ['exceeds capacity with its leader', 5, 'this transport can carry at most 5 models'],
  ])('%s', (_scenario, capacity, expected) => {
    const armyRoster = attachedRoster()
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units.push({
      key: 'u2',
      name: 'Rhino',
      points: 100,
      models: 1,
      transport: true,
      transportRule: `This model has a transport capacity of ${capacity} INFANTRY models.`,
    })
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' })).toBe(expected)
  })

  it.each([
    ['embarks a leader whose ability lets it ride with its bodyguard', true, null],
    ['refuses a leader the transport does not carry', false, 'this transport cannot carry Inquisitor'],
  ])('%s', (_scenario, embarksWithBodyguard, expected) => {
    const armyRoster = builtRoster('Astra Militarum', ['Tempestus Scions', 'Inquisitor', 'Chimera'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    const [scions, inquisitor, chimera] = armyRoster.roster.built.units
    scions!.keywords = ['Faction: Astra Militarum', 'Infantry', 'Militarum Tempestus']
    Object.assign(inquisitor!, {
      keywords: ['Faction: Agents of the Imperium', 'Infantry', 'Character'],
      attachedTo: 'u0',
      ...(embarksWithBodyguard ? { embarksWithBodyguard } : {}),
    })
    chimera!.transport = true
    chimera!.transportRule = 'This model has a transport capacity of 12 ASTRA MILITARUM INFANTRY models.'
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' })).toBe(expected)
  })

  it.each([
    ['takes the space its ability fixes', 9, null],
    ['refuses a load its fixed space overfills', 8, 'this transport can carry at most 8 models'],
  ])('a Loyal Protector joined to a Command Squad %s', (_scenario, capacity, expected) => {
    const armyRoster = builtRoster('Astra Militarum', ['Tempestus Scions', 'Command Squad', 'Ogryn Bodyguard', 'Taurox Prime'], {
      models: 3,
    })
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    const [scions, command, ogryn, taurox] = armyRoster.roster.built.units
    scions!.keywords = ['Faction: Astra Militarum', 'Infantry', 'Militarum Tempestus']
    Object.assign(command!, { keywords: ['Faction: Astra Militarum', 'Infantry', 'Militarum Tempestus'], attachedTo: 'u0' })
    Object.assign(ogryn!, {
      models: 1,
      keywords: ['Faction: Astra Militarum', 'Infantry', 'Ogryn'],
      attachedTo: 'u1',
      embarksWithBodyguard: true,
      embarkedSpace: 3,
    })
    taurox!.transport = true
    taurox!.transportRule = `This model has a transport capacity of ${capacity} MILITARUM TEMPESTUS INFANTRY models.`
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u3' })).toBe(expected)
  })

  it('counts passengers already aboard before accepting another unit', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5 })
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[2]!.transport = true
    armyRoster.roster.built.units[2]!.transportRule = 'This model has a transport capacity of 8 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, armyRoster], [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' }]),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'embarked', transportKey: 'u2' })).toBe(
      'this transport can carry at most 8 models',
    )
  })

  it('rejects boarding above a transport’s selected loadout capacity', () => {
    const armyRoster = builtRoster('Orks', ['Boyz', 'Battlewagon'], { models: 16 })
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.wargear = [{ name: 'supa-kannon', count: 1 }]
    armyRoster.roster.built.units[1]!.transportRule =
      'This model has a transport capacity of 20 ORKS INFANTRY models. If this model is equipped with a supa-kannon, it has a transport capacity of 15 ORKS INFANTRY models.'
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' })).toBe(
      'this transport can carry at most 15 models',
    )
  })

  it.each([
    ['wound-unit', { kind: 'wound-unit', unitKey: 'u0', delta: -2 }, { kind: 'wound-unit', unitKey: 'u0', delta: 2 }],
    ['damage-unit', { kind: 'damage-unit', unitKey: 'u0', delta: -4 }, { kind: 'damage-unit', unitKey: 'u0', delta: 4 }],
    ['set-unit', { kind: 'set-unit', unitKey: 'u0', destroyed: true }, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
  ] as const)('rejects %s restoring models beyond occupied capacity', (_scenario, loss, restore) => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5, wounds: 2 })
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[2]!.transport = true
    armyRoster.roster.built.units[2]!.transportRule = 'This model has a transport capacity of 8 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, armyRoster],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u2' }],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        [ALICE, loss],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'embarked', transportKey: 'u2' }],
      ),
    )

    expect(validate(state, ALICE, restore)).toBe('this transport can carry at most 8 models')
  })

  it.each([
    ['no passengers', [], 0],
    ['one squad', ['u0'], 5],
    ['two squads', ['u0', 'u1'], 10],
  ])('shows the occupied model count for %s after folding the log', (_scenario, passengers, expected) => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5 })
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[2]!.transport = true
    armyRoster.roster.built.units[2]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, armyRoster],
        ...passengers.map((unitKey): [string, Command] => [
          ALICE,
          { kind: 'set-unit-formation', unitKey, formation: 'embarked', transportKey: 'u2' },
        ]),
      ),
    )

    const units = state.players[0]!.units
    const load = transportLoadOf(
      units.find((unit) => unit.key === 'u2'),
      units.filter((unit) => unit.embarkedIn === 'u2'),
    )
    expect(Array.isArray(load) && load[0]?.used).toBe(expected)
  })

  it('refuses boarding when the printed capacity is unavailable', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[1]!.transport = true
    const state = reduceBattle(PLAYERS, log([ALICE, armyRoster]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' })).toBe(
      'this transport has no known model capacity',
    )
  })

  it('checks the reserve limit when embarking in a transport already held back', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.strategicReserveLimit = 100
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, armyRoster], [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }]),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' })).toBe(
      'over the 100 pt reserve limit',
    )
  })

  it('counts passengers when their transport starts in strategic reserves', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.strategicReserveLimit = 100
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, armyRoster], [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' }]),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' })).toBe(
      'over the 100 pt reserve limit',
    )
  })

  it.each([
    ['no passengers', [], 100],
    ['one passenger', ['u0'], 200],
    ['two passengers', ['u0', 'u1'], 300],
  ])('counts %s with a transport held in reserve', (_scenario, passengers, expected) => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[2]!.transport = true
    armyRoster.roster.built.units[2]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, armyRoster],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u2', formation: 'strategic-reserves' }],
        ...passengers.map((unitKey): [string, Command] => [
          ALICE,
          { kind: 'set-unit-formation', unitKey, formation: 'embarked', transportKey: 'u2' },
        ]),
      ),
    )

    expect(strategicReservePoints(state.players[0]!.units)).toBe(expected)
  })

  it('disembarks passengers when their transport is lost', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    if (armyRoster.kind !== 'attach-roster' || !armyRoster.roster.built) throw new Error('expected built roster')
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, armyRoster],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1' }],
        [ALICE, { kind: 'set-unit', unitKey: 'u1', destroyed: true }],
      ),
    )

    expect(state.players[0]?.units[0]).toMatchObject({ formation: 'battlefield', embarkedIn: undefined })
  })

  it('distinguishes transports with the same datasheet name', () => {
    expect(
      transportLabel(
        [
          { key: 'u0', name: 'Rhino' },
          { key: 'u1', name: 'Rhino' },
        ],
        'u1',
      ),
    ).toBe('Rhino #2')
  })

  it('keeps custom names and numbering when transports share a datasheet', () => {
    expect(
      transportLabel(
        [
          { key: 'u0', name: 'Rhino', nickname: 'Ironclad' },
          { key: 'u1', name: 'Rhino', nickname: 'Ironclad' },
        ],
        'u1',
      ),
    ).toBe('Ironclad · Rhino #2')
  })

  it('lets one participant arrange another army after the battle starts', () => {
    const history = log(
      [ALICE, builtRoster('Ultramarines', ['Intercessors'])],
      [BOB, builtRoster('Death Guard', ['Plague Marines'])],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    )
    const command: Command = { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: BOB }

    expect(validate(reduceBattle(PLAYERS, history), ALICE, command)).toBeNull()
    expect(
      reduceBattle(PLAYERS, [...history, { seq: history.length + 1, by: ALICE, at: 9, command }]).players[1]?.units[0]?.formation,
    ).toBe('strategic-reserves')
  })

  it('allows a catalogue-backed deep strike formation', () => {
    const command = builtRoster('Death Guard', ['Lord of Virulence'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.units[0]!.formationOptions = ['deep-strike']
    const state = reduceBattle(PLAYERS, log([ALICE, command]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })).toBeNull()
  })

  it('limits strategic reserves and deep strike to half the army points limit', () => {
    const command = builtRoster('Death Guard', ['Plague Marines', 'Lord of Virulence', 'Foetid Bloat-drone'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 400
    command.roster.built.units[1]!.points = 100
    command.roster.built.units[1]!.formationOptions = ['deep-strike']
    command.roster.built.units[2]!.points = 1
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'deep-strike' }],
      ),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'deep-strike' })).toBeNull()
    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u2', formation: 'strategic-reserves' })).toBe(
      'over the 500 pt reserve limit',
    )
    expect(validate(state, ALICE, { kind: 'deploy-unit', unitKey: 'u2', deployed: false })).toBe('over the 500 pt reserve limit')
  })

  describe('a formation asked from the screen a player reads', () => {
    const army = builtRoster('Ultramarines', ['Intercessors', 'Rhino', 'Hellblasters'])
    if (army.kind !== 'attach-roster' || !army.roster.built) throw new Error('expected built roster')
    army.roster.built.strategicReserveLimit = 100
    army.roster.built.units[1]!.transport = true
    army.roster.built.units[1]!.transportRule = 'This model has a transport capacity of 12 INFANTRY models.'
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, army],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }],
      ),
    )
    const view = battleView({ token: 'abc' }, NAMES, state, BOB)

    it.each<[string, Extract<Command, { kind: 'set-unit-formation' }>, string | null]>([
      [
        'refuses a unit over the reserve limit',
        { kind: 'set-unit-formation', unitKey: 'u2', formation: 'strategic-reserves', playerId: ALICE },
        'over the 100 pt reserve limit',
      ],
      [
        'refuses boarding a transport held in reserve once the limit is reached',
        { kind: 'set-unit-formation', unitKey: 'u0', formation: 'embarked', transportKey: 'u1', playerId: ALICE },
        'over the 100 pt reserve limit',
      ],
      [
        'refuses a formation the roster data does not support',
        { kind: 'set-unit-formation', unitKey: 'u2', formation: 'deep-strike', playerId: ALICE },
        'the roster data does not support that formation',
      ],
      ['allows freeing reserve points', { kind: 'set-unit-formation', unitKey: 'u1', formation: 'battlefield', playerId: ALICE }, null],
    ])('%s', (_, command, refusal) => {
      expect(unitFormationRefusal(view, view.players[0]!, command)?.message ?? null).toBe(refusal)
    })

    it('agrees with the server for the same command', () => {
      const command = { kind: 'set-unit-formation', unitKey: 'u2', formation: 'strategic-reserves', playerId: ALICE } as const
      expect(unitFormationRefusal(view, view.players[0]!, command)?.message ?? null).toBe(validate(state, BOB, command))
    })
  })

  it('shares the 2v1 reserve allowance across allied armies', () => {
    const ally = builtRoster('Necrons', ['Immortals', 'Lychguard'])
    const partner = builtRoster('Necrons', ['Warriors', 'Skorpekh Destroyers'])
    if (ally.kind !== 'attach-roster' || !ally.roster.built || partner.kind !== 'attach-roster' || !partner.roster.built)
      throw new Error('expected built rosters')
    ally.roster.built.limit = partner.roster.built.limit = 1_000
    ally.roster.built.strategicReserveLimit = partner.roster.built.strategicReserveLimit = 500
    ally.roster.built.units[0]!.points = 600
    partner.roster.built.units[0]!.points = 400
    partner.roster.built.units[1]!.points = 1
    const entries: [string, Command][] = [
      [ALICE, roster('Solo')],
      [BOB, ally],
      [CAROL, partner],
    ]
    const settingUp = reduceBattle([ALICE, BOB, CAROL], log(...entries), [0, 1, 1])
    settingUp.settings = { ...settingUp.settings, limit: 2_000, teamBattle: true, playerCount: 3 }
    expect(
      validate(settingUp, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: BOB }),
    ).toBeNull()

    const history = log(
      ...entries,
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: BOB }],
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: CAROL }],
    )
    const state = reduceBattle([ALICE, BOB, CAROL], history, [0, 1, 1])
    state.settings = { ...state.settings, limit: 2_000, teamBattle: true, playerCount: 3 }

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves', playerId: CAROL })).toBe(
      "over this side's 1000 pt reserve limit",
    )
    expect(validate(state, ALICE, { kind: 'deploy-unit', unitKey: 'u1', deployed: false, playerId: CAROL })).toBe(
      "over this side's 1000 pt reserve limit",
    )

    const over = reduceBattle(
      [ALICE, BOB, CAROL],
      [
        ...history,
        {
          seq: history.length + 1,
          by: ALICE,
          at: history.length,
          command: { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves', playerId: CAROL },
        },
      ],
      [0, 1, 1],
    )
    over.settings = state.settings
    expect(validate(over, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe("over this side's 1000 pt reserve limit")
    expect(validate(over, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield', playerId: BOB })).toBeNull()
  })

  it('does not count source-declared or post-deployment reserve exemptions', () => {
    const command = builtRoster('Orks', ['Boyz', 'Dakkajet', 'Kommandos'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.limit = 2_000
    command.roster.built.strategicReserveLimit = 1_000
    command.roster.built.units[0]!.points = 1_000
    command.roster.built.units[1]!.points = 600
    command.roster.built.units[1]!.strategicReserveExempt = true
    command.roster.built.units[2]!.points = 200
    const beforeRoll = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }],
      ),
    )

    expect(validate(beforeRoll, ALICE, { kind: 'set-unit-formation', unitKey: 'u2', formation: 'strategic-reserves' })).toBe(
      'over the 1000 pt reserve limit',
    )
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
      ),
    )
    expect(
      validate(state, ALICE, {
        kind: 'set-unit-formation',
        unitKey: 'u2',
        formation: 'strategic-reserves',
      }),
    ).toBeNull()
    const exempt = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
        [
          ALICE,
          {
            kind: 'set-unit-formation',
            unitKey: 'u2',
            formation: 'strategic-reserves',
          },
        ],
      ),
    )
    expect(exempt.players[0]?.units[2]).toMatchObject({ formation: 'strategic-reserves', postDeploymentReserve: true })
    expect(validate(exempt, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
  })

  it('applies a bearer exemption to their whole attached unit', () => {
    const command = attachedRoster()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 600
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = reduceBattle(PLAYERS, log([ALICE, command]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' })).toBeNull()
  })

  it('counts a non-exempt attached unit as one combined reserve formation', () => {
    const command = attachedRoster()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.strategicReserveLimit = 150
    const state = reduceBattle(PLAYERS, log([ALICE, command]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' })).toBe(
      'over the 150 pt reserve limit',
    )
  })

  it('moves and validates a whole attached unit through the legacy deployment command', () => {
    const command = attachedRoster()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.strategicReserveLimit = 150
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = reduceBattle(PLAYERS, log([ALICE, command]))
    const deployment: Command = { kind: 'deploy-unit', unitKey: 'u0', deployed: false }

    expect(validate(state, ALICE, deployment)).toBeNull()
    const deployed = reduceBattle(PLAYERS, log([ALICE, command], [ALICE, deployment]))
    expect(deployed.players[0]?.units.map((unit) => unit.formation)).toEqual(['strategic-reserves', 'strategic-reserves'])
  })

  it('does not let a battlefield exemption hide a malformed split reserve formation', () => {
    const command = attachedRoster()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.strategicReserveLimit = 50
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = reduceBattle(PLAYERS, log([ALICE, command], [BOB, roster('Death Guard')]))
    state.players[0]!.units[0]!.formation = 'strategic-reserves'

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('over the 50 pt reserve limit')
  })

  it('refuses to begin with a known setup over the strategic reserves limit', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.strategicReserveLimit = 1_000
    command.roster.built.units[0]!.points = 1_001
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
      ),
    )

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBe('over the 1000 pt reserve limit')
  })

  it('keeps an older roster snapshot without reserve-limit facts startable', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.units[0]!.points = 1_001
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
      ),
    )

    expect(validate(state, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })).toBeNull()
  })

  it('allows an over-limit legacy setup to be corrected one unit at a time', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Hellblasters'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 600
    command.roster.built.units[1]!.points = 100
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' }],
      ),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'battlefield' })).toBeNull()
  })

  it('does not apply the starting reserve limit to moves made during the battle', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 501
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, command], [BOB, roster('Death Guard')], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]),
    )

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' })).toBeNull()
  })

  it('does not let a unit held in reserve at roll-off return later as an exempt redeployment', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.strategicReserveLimit = 0
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield' }],
      ),
    )

    expect(state.players[0]?.units[0]).toMatchObject({ formation: 'battlefield', deployedAtRollOff: false })
    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' })).toBe(
      'over the 0 pt reserve limit',
    )
  })

  it('invalidates the roll-off history when a setup roster is replaced', () => {
    const replacement = builtRoster('Ultramarines', ['Intercessors'])
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, builtRoster('Ultramarines', ['Hellblasters'])],
        [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
        [ALICE, replacement],
      ),
    )

    expect(state.firstPlayerId).toBeNull()
    expect(state.players[0]?.units[0]?.deployedAtRollOff).toBeUndefined()
  })

  it('refuses a deep strike formation absent from catalogue data', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, builtRoster('Ultramarines', ['Intercessors'])]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })).toBe(
      'the roster data does not support that formation',
    )
  })

  it('holds a character and the unit they joined back together', () => {
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, attachedRoster()], [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }]),
    )

    expect(state.players[0]?.units.map((unit) => unit.formation)).toEqual(['strategic-reserves', 'strategic-reserves'])
  })

  it('puts a character and the unit they joined back on the battlefield together', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, attachedRoster()],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'battlefield' }],
      ),
    )

    expect(state.players[0]?.units.every((unit) => unit.formation === 'battlefield' && unit.deployed)).toBe(true)
  })

  it('refuses a deep strike the unit a character joined cannot make', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, attachedRoster({ marines: [], lord: ['deep-strike'] })]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'deep-strike' })).toBe(
      'the roster data does not support that formation',
    )
  })

  it('allows a deep strike every part of an attached unit can make', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, attachedRoster({ marines: ['deep-strike'], lord: ['deep-strike'] })]))

    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u1', formation: 'deep-strike' })).toBeNull()
  })
})

describe('undo', () => {
  it('takes back a complete primary and secondary settlement at once', () => {
    const settlement: Command = {
      kind: 'score-settlement',
      scores: [
        { category: 'primary', delta: 5 },
        { category: 'secondary', key: 'beacon', delta: 4, status: 'achieved' },
        { category: 'secondary', key: 'assassination', delta: 3, status: 'achieved' },
      ],
    }
    const history = log(
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [],
          secondaries: [
            { key: 'beacon', name: 'Establish Locus' },
            { key: 'assassination', name: 'Assassination' },
          ],
          primary: null,
          secondaryMode: 'fixed',
        },
      ],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, settlement],
    )
    const scored = reduceBattle(PLAYERS, history)
    expect(scored.players[0]).toMatchObject({
      primary: 5,
      secondary: 7,
      secondaryStatus: { beacon: 'achieved', assassination: 'achieved' },
    })

    const undone = reduceBattle(PLAYERS, [
      ...history,
      { seq: history.length + 1, by: BOB, at: 9, command: { kind: 'undo', target: history.length } },
    ])
    expect(undone.players[0]).toMatchObject({ primary: 0, secondary: 0, secondaryStatus: { beacon: 'active', assassination: 'active' } })
  })

  it('takes back the newest command', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    const undo = reduceBattle(PLAYERS, [
      ...history,
      { seq: history.length + 1, by: ALICE, at: 9, command: { kind: 'undo', target: history.length } },
    ])
    expect(undo.players.find((player) => player.id === ALICE)?.primary).toBe(0)
  })

  it('is refused for anything older than the newest command', () => {
    const state = reduceBattle(PLAYERS, log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }]))
    expect(validate(state, ALICE, { kind: 'undo', target: 1 })).toBe('only the last action can be undone')
  })

  it('lets either player undo the latest command', () => {
    const state = reduceBattle(PLAYERS, log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }]))
    expect(validate(state, BOB, { kind: 'undo', target: state.undoable?.seq ?? 0 })).toBeNull()
  })

  it('keeps rewinding across player turns', () => {
    const history = log(...started(), [ALICE, { kind: 'advance' }], [BOB, { kind: 'score', category: 'primary', delta: 5 }])
    const firstUndo = reduceBattle(PLAYERS, [
      ...history,
      { seq: history.length + 1, by: ALICE, at: 9, command: { kind: 'undo', target: history.length } },
    ])

    expect(validate(firstUndo, BOB, { kind: 'undo', target: firstUndo.undoable?.seq ?? 0 })).toBeNull()
  })

  it('still counts towards the concurrency token, so a stale client is caught', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    const undo = reduceBattle(PLAYERS, [
      ...history,
      { seq: history.length + 1, by: ALICE, at: 9, command: { kind: 'undo', target: history.length } },
    ])
    expect(undo.seq).toBe(history.length + 1)
  })
})

describe('deployment', () => {
  const withUnits = (): [string, Command][] => [
    [ALICE, builtRoster('Ultramarines', ['Intercessors', 'Captain'])],
    [BOB, roster('Death Guard')],
  ]

  const alice = (state: ReturnType<typeof reduceBattle>) => state.players.find((player) => player.id === ALICE)

  it('starts every unit on the battlefield', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits()))
    expect(alice(state)?.units.every((unit) => unit.deployed)).toBe(true)
  })

  it('keeps supporting legacy commands that move a unit to reserve', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits(), [ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: false }]))
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((player) => player.isViewer)?.deployed).toBe(1)
  })

  it('leaves untouched units on the battlefield', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits(), [ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: false }]))
    expect(alice(state)?.units.find((unit) => unit.key === 'u1')?.deployed).toBe(true)
  })

  it('belongs to the player whose unit it is', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits()))
    expect(validate(state, BOB, { kind: 'deploy-unit', unitKey: 'u0', deployed: true })).toBe('that is not one of your units')
  })

  it('shares the battlefield: either player may set it', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits(), [BOB, { kind: 'set-deployment', patternId: 'tipping-point' }]))
    expect(state.deploymentId).toBe('tipping-point')
  })

  it('sets a combined deployment and terrain layout atomically', () => {
    const state = reduceBattle(
      PLAYERS,
      log(...withUnits(), [BOB, { kind: 'set-battlefield', patternId: 'tipping-point', terrainLayoutId: 'layout-b' }]),
    )
    expect(state).toMatchObject({ deploymentId: 'tipping-point', settings: { terrainLayoutId: 'layout-b' } })
  })

  it('refuses to move the zones once the battle has started', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'set-deployment', patternId: 'tipping-point' })).toBe('the battle has started')
  })

  it('refuses to replace the combined battlefield once the battle has started', () => {
    const state = reduceBattle(PLAYERS, log(...started()))
    expect(validate(state, ALICE, { kind: 'set-battlefield', patternId: 'tipping-point', terrainLayoutId: 'layout-b' })).toBe(
      'the battle has started',
    )
  })

  it('counts a destroyed unit as no longer on the table', () => {
    const history = log(
      ...withUnits(),
      [ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: true }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
    )
    expect(battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, history), ALICE).players[0]?.deployed).toBe(1)
  })

  it('sets up a unit arriving from reserves during the battle', () => {
    const history = log(
      ...withUnits(),
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield' }],
    )
    expect(alice(reduceBattle(PLAYERS, history))?.units[0]?.formation).toBe('battlefield')
  })

  it('reports a unit arriving from reserves as set up on the battlefield', () => {
    const history = log(
      ...withUnits(),
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield' }],
    )
    expect(text(battleReport(NAMES, history))).toContain('Alice sets up their Intercessors on the battlefield')
  })

  it('refuses to mark an already lost unit lost again', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        ...withUnits(),
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
      ),
    )

    expect(validate(state, ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true })).toBe('the unit is already lost')
  })
})

describe('a list fielded before choices started on their printed default', () => {
  const fielded = (printedDefaults?: true) => {
    const command = builtRoster('Astra Militarum', ['Leman Russ Battle Tank'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected built roster')
    command.roster.built.picks = [{ entryId: 'leman-russ' }]
    if (printedDefaults) command.roster.built.printedDefaults = printedDefaults
    return reduceBattle(PLAYERS, log([ALICE, command])).players[0]?.roster?.built?.picks
  }

  it('keeps the cheapest of each choice its units never made', () => {
    expect(fielded()).toEqual([{ entryId: 'leman-russ', floor: true }])
  })

  it('leaves a list fielded since then on the printed default', () => {
    expect(fielded(true)).toEqual([{ entryId: 'leman-russ' }])
  })
})

describe('a unit picked for a rule as the battle begins', () => {
  const army = () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Hellblasters', 'Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    for (const unit of command.roster.built.units) unit.grantPicks = [{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 1 }]
    command.roster.built.units[1]!.grantPicks = undefined
    return command
  }
  const pick = (unitKey: string, picked = true): Command => ({ kind: 'pick-unit-grant', unitKey, rule: 'Thunderhawk Insertion', picked })
  const after = (...commands: Command[]) =>
    reduceBattle(
      PLAYERS,
      log([ALICE, army()], [BOB, roster('Death Guard')], ...commands.map((command): [string, Command] => [ALICE, command])),
    )

  it('can then deep strike', () => {
    expect(validate(after(pick('u0')), ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })).toBeNull()
  })

  it('cannot deep strike unpicked', () => {
    expect(validate(after(), ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })).toBe(
      'the roster data does not support that formation',
    )
  })

  it('is only a unit the rule names', () => {
    expect(validate(after(), ALICE, pick('u1'))).toBe('Thunderhawk Insertion cannot pick that unit')
  })

  it('stops at the rule’s count', () => {
    expect(validate(after(pick('u0')), ALICE, pick('u2'))).toBe('Thunderhawk Insertion picks at most 1')
  })

  it('frees its place when taken back', () => {
    expect(validate(after(pick('u0'), pick('u0', false)), ALICE, pick('u2'))).toBeNull()
  })

  it('cannot be taken back while the unit deep strikes on it', () => {
    const state = after(pick('u0'), { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })
    expect(validate(state, ALICE, pick('u0', false))).toBe('set the unit up elsewhere before taking back the Deep Strike it was picked for')
  })

  it('keeps deep striking on a second rule when the first is taken back', () => {
    const command = army()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.units[0]!.grantPicks!.push({ rule: 'Orbital Assault', ability: 'deep-strike' })
    const second: Command = { kind: 'pick-unit-grant', unitKey: 'u0', rule: 'Orbital Assault', picked: true }
    const state = reduceBattle(
      PLAYERS,
      log([ALICE, command], [BOB, roster('Death Guard')], [ALICE, pick('u0')], [ALICE, second], [ALICE, pick('u0', false)]),
    )
    expect(validate(state, ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' })).toBeNull()
  })

  it('counts an attached unit once towards the rule’s count, however its members chain', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Captain', 'Lieutenant', 'Hellblasters'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    const [squad, captain, lieutenant, other] = command.roster.built.units
    for (const unit of command.roster.built.units) unit.grantPicks = [{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 2 }]
    captain!.attachedTo = squad!.key
    lieutenant!.attachedTo = captain!.key
    const state = reduceBattle(PLAYERS, log([ALICE, command], [BOB, roster('Death Guard')], [ALICE, pick(squad!.key)]))
    expect(validate(state, ALICE, pick(other!.key))).toBeNull()
  })

  it('is made before the battle begins', () => {
    expect(validate(after({ kind: 'begin-battle', firstPlayerId: ALICE }), ALICE, pick('u0'))).toBe(
      'units are picked for a rule as the battle begins',
    )
  })
})

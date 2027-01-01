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
import { plannedPlacements, unitsArriving } from './battleUnits'
import { battleView } from './battleView'
import { battleReport } from './battleReport'
import {
  ALICE,
  append,
  attachedRoster,
  BOB,
  builtRoster,
  CAROL,
  configureBattle,
  fold,
  log,
  NAMES,
  PLAYERS,
  roster,
  setPrep,
  started,
  text,
} from './battle.fixtures'
import { guestSeatId } from './newBattle'
import { commandSchema } from './commands'
import { sameLoggedCommand } from './offlineBattle'

type SetFormation = Extract<Command, { kind: 'set-unit-formation' }>

const BEGIN: Command = { kind: 'begin-battle', firstPlayerId: ALICE }
const move = (unitKey: string, formation: SetFormation['formation'], playerId?: string): SetFormation => ({
  kind: 'set-unit-formation',
  unitKey,
  formation,
  ...(playerId ? { playerId } : {}),
})
const embark = (unitKey: string, transportKey: string, playerId?: string): SetFormation => ({
  ...move(unitKey, 'embarked', playerId),
  transportKey,
})
const capacityOf = (models: number, carried = 'INFANTRY') => ({
  transport: true,
  transportRule: `This model has a transport capacity of ${models} ${carried} models.`,
})
/** Makes the last unit of a list a transport for this many Infantry. */
const withTransport = (army: ReturnType<typeof builtRoster>, models = 12) => {
  Object.assign(army.roster.built.units.at(-1)!, capacityOf(models))
  return army
}
/** A character's unit, and a Rhino for it. */
const attachedWithRhino = (capacity?: number) => {
  const army = attachedRoster()
  army.roster.built.units.push({ key: 'u2', name: 'Rhino', points: 100, models: 1 })
  return withTransport(army, capacity)
}

describe('a reported score', () => {
  const report = { kind: 'report-result', vp: { [ALICE]: 72, [BOB]: 60 } } as const
  const event = { kind: 'lock-sealed-event-rosters', sealedEventToken: 'event', eventToken: 'event' } as const
  const reported = () => fold([ALICE, event], [ALICE, report])

  it('is not a player’s to report, even at a table with sealed lists', () => {
    expect([reduceBattle(PLAYERS, []), fold([ALICE, event])].map((state) => validate(state, ALICE, report))).toEqual([
      'only someone running this game can report a score',
      'only someone running this game can report a score',
    ])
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
    const state = fold([ALICE, event])
    expect(validate(state, ALICE, { kind: 'report-result', vp: { [ALICE]: 72 } }, true)).toBe('give a score for each player')
  })

  it('is refused from an outsider', () => {
    expect(validate(fold([ALICE, event]), 'stranger', report)).toBe('only someone running this game can report a score')
  })

  it('goes back to setup when a battle reported before it started is reopened', () => {
    const state = fold([ALICE, event], [ALICE, report], [ALICE, { kind: 'reopen-battle' }])
    expect([state.status, state.result, state.players[0]!.primary]).toEqual(['setup', null, 0])
  })
})

describe('a score reported by another tracker', () => {
  const report = { kind: 'report-result', vp: { [ALICE]: 72, [BOB]: 60 } } as const
  const fresh = () => reduceBattle(PLAYERS, [])

  it('is accepted from a seated player at a table no organizer runs', () => {
    expect(importedCommandRefusal(fresh(), ALICE, report)).toBeNull()
  })

  it.each([
    [
      'a finished battle',
      () => fold(...started(), [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: ALICE }]),
      ALICE,
      report,
      'the battle is over',
    ],
    ['a sender without a seat', fresh, 'stranger', report, 'you are not in this battle'],
    ['a missing seat score', fresh, ALICE, { kind: 'report-result', vp: { [ALICE]: 72 } } as const, 'give a score for each player'],
  ] as const)('still refuses %s', (_case, state, sender, command, refusal) => {
    expect(importedCommandRefusal(state(), sender, command)).toBe(refusal)
  })
})

describe('an organizer-set battlefield', () => {
  const fixed = { kind: 'fix-battlefield', patternId: 'dawn', terrainLayoutId: 'layout' } as const
  const state = () => fold([ALICE, fixed])

  it('stops a player setting it', () => {
    expect(validate(reduceBattle(PLAYERS, []), ALICE, fixed)).toBe('only someone running this game can set its battlefield')
  })

  it('stops a side changing the Force Disposition it was set for', () => {
    expect(validate(state(), ALICE, { kind: 'set-side-disposition', side: 0, disposition: 'recon' })).toBe(
      'this battlefield was set for these Force Dispositions',
    )
  })

  it('lets an organizer without a seat change it during setup', () => {
    expect(validate(state(), 'organizer', { ...fixed, patternId: 'dusk' }, true)).toBeNull()
  })

  it.each<[string, Command]>([
    ['set-battlefield', { kind: 'set-battlefield', patternId: 'dusk', terrainLayoutId: 'other' }],
    ['set-deployment', { kind: 'set-deployment', patternId: 'dusk' }],
  ])('refuses %s from a player', (_, command) => {
    expect(validate(state(), ALICE, command)).toBe('this game’s battlefield is already set')
  })

  it('applies the battlefield without a seated sender', () => {
    const after = fold(['organizer', fixed])
    expect([after.deploymentId, after.settings.terrainLayoutId, after.battlefieldFixed]).toEqual(['dawn', 'layout', true])
  })

  it('refuses changes once the battle has started', () => {
    expect(validate(fold(...started()), 'organizer', fixed, true)).toBe('the battle has started')
  })
})

describe('an organizer-set chess clock', () => {
  const fixed = { kind: 'fix-clock', minutes: 90 } as const
  const configure = (clockLimitMinutes: number | null): Command => configureBattle({ limit: null, clockLimitMinutes })

  it('stops a player setting it', () => {
    expect(validate(reduceBattle(PLAYERS, []), ALICE, fixed)).toBe('only someone running this game can set its chess clock')
  })

  it('applies the limit without a seated sender', () => {
    const after = fold(['organizer', fixed])
    expect([after.settings.clockLimitMinutes, after.clockFixed]).toEqual([90, true])
  })

  it('refuses a setup change to the limit', () => {
    expect(validate(fold(['organizer', fixed]), ALICE, configure(60))).toBe('this game’s chess clock is already set')
  })

  it('hands the choice back when the organizer lifts it', () => {
    const after = fold(['organizer', fixed], ['organizer', { kind: 'fix-clock', minutes: null }])
    expect(validate(after, ALICE, configure(60))).toBeNull()
  })

  it('refuses changes once the battle has started', () => {
    expect(validate(fold(...started()), 'organizer', fixed, true)).toBe('the battle has started')
  })
})

describe('battle management', () => {
  const guest = guestSeatId('battle', 0)
  const guestBattle = () =>
    reduceBattle([ALICE, guest], log([ALICE, roster('Ultramarines')], [guest, roster('Death Guard')], [ALICE, BEGIN]), undefined, [guest])

  it('requires a conceding player for a concession', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded' })).toBe('choose who conceded')
  })

  it('refuses to call a battle early', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBe(
      'a battle ends after its last turn or by concession',
    )
  })

  it('lets a practice battle finish early', () => {
    const state = reduceBattle(PLAYERS, log(...started()), undefined, [BOB])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBeNull()
  })

  it('refuses to call a guest battle early', () => {
    expect(validate(guestBattle(), ALICE, { kind: 'end-battle', reason: 'finished-early' })).toBe(
      'a battle ends after its last turn or by concession',
    )
  })

  it('records natural completion only from the final turn', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'completed' })).toBe('a battle ends after its last turn or by concession')
  })
  it('records concessions and who conceded', () => {
    const state = fold(...started(), [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }])
    expect(state).toMatchObject({ status: 'finished', result: { reason: 'conceded', concededBy: BOB } })
  })

  it('allows any seated player to record another player conceding', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB })).toBeNull()
  })

  it('refuses a concession from someone outside the battle', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: CAROL })).toBe('that player is not in this battle')
  })

  it('does not let a practice opponent concede', () => {
    const state = reduceBattle(PLAYERS, log(...started()), undefined, [BOB])
    expect(validate(state, ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB })).toBe('a practice opponent cannot concede')
  })

  it('records a guest conceding', () => {
    expect(validate(guestBattle(), ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: guest })).toBeNull()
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
    const state = fold([ALICE, { kind: 'set-painted', painted: true }], ...started())
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ painted: true, paintedPoints: 10, total: 10 })
  })

  it('keeps the painted-army bonus out of the total while the table is still setting up', () => {
    const state = fold([ALICE, { kind: 'set-painted', painted: true }])
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ painted: true, paintedPoints: 10, total: 0 })
  })

  it('carries the painted-army bonus into the finished total', () => {
    const state = fold([ALICE, { kind: 'set-painted', painted: true }], ...started(), [
      ALICE,
      { kind: 'end-battle', reason: 'finished-early' },
    ])
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]).toMatchObject({ paintedPoints: 10, total: 10 })
  })

  it('refuses a battle ready bonus once the battle has started', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'set-painted', painted: true })).toBe('the battle ready bonus is set before the battle begins')
  })

  it('cannot take back the moment the battle began', () => {
    const state = fold(...started())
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
    const state = fold([BOB, builtRoster('Death Guard', ['Plague Marines'])], [ALICE, move('u0', 'strategic-reserves', BOB)])
    expect(state.players[1]?.units[0]?.formation).toBe('strategic-reserves')
  })

  it('records an embarked unit and its transport through the battle view and report', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Rhino']))
    const history = log([ALICE, armyRoster], [ALICE, embark('u0', 'u1')])
    const state = reduceBattle(PLAYERS, history)

    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.units[0]).toMatchObject({
      formation: 'embarked',
      embarkedIn: 'u1',
    })
    expect(text(battleReport(NAMES, history))).toContain('Alice embarks their Intercessors in Rhino')
  })

  it('moves an attached character with the embarked unit and clears the transport when it disembarks', () => {
    const armyRoster = attachedWithRhino()
    const embarked = fold([ALICE, armyRoster], [ALICE, embark('u0', 'u2')])
    expect(embarked.players[0]?.units.slice(0, 2).map((unit) => unit.embarkedIn)).toEqual(['u2', 'u2'])
    const state = fold([ALICE, armyRoster], [ALICE, embark('u0', 'u2')], [ALICE, move('u1', 'battlefield')])

    expect(state.players[0]?.units.map((unit) => [unit.formation, unit.embarkedIn])).toEqual([
      ['battlefield', undefined],
      ['battlefield', undefined],
      ['battlefield', undefined],
    ])
  })

  it('rejects an unknown, opposing, or non-transport destination', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Rhino']))
    const state = fold([ALICE, armyRoster], [BOB, builtRoster('Death Guard', ['Rhino'])])
    expect(validate(state, ALICE, move('u0', 'embarked'))).toBe('choose a transport for the embarked unit')
    expect(validate(state, ALICE, embark('u0', 'missing'))).toBe('choose a transport in this army')
    expect(validate(state, ALICE, embark('u0', 'u0'))).toBe('choose a transport in this army')
    expect(validate(state, ALICE, embark('u0', 'u1', BOB))).toBe('choose a transport in this army')
    expect(validate(state, ALICE, embark('u1', 'u1'))).toBe('a transport cannot embark in another transport')
    expect(validate(state, ALICE, embark('u0', 'u1'))).toBeNull()
  })

  it.each([
    ['fits exactly with its leader', 6, null],
    ['exceeds capacity with its leader', 5, 'this transport can carry at most 5 models'],
  ])('%s', (_scenario, capacity, expected) => {
    const armyRoster = attachedWithRhino(capacity)
    const state = fold([ALICE, armyRoster])

    expect(validate(state, ALICE, embark('u0', 'u2'))).toBe(expected)
  })

  it.each([
    ['embarks a leader whose ability lets it ride with its bodyguard', true, null],
    ['refuses a leader the transport does not carry', false, 'this transport cannot carry Inquisitor'],
  ])('%s', (_scenario, embarksWithBodyguard, expected) => {
    const armyRoster = builtRoster('Astra Militarum', ['Tempestus Scions', 'Inquisitor', 'Chimera'])
    const [scions, inquisitor, chimera] = armyRoster.roster.built.units
    scions!.keywords = ['Faction: Astra Militarum', 'Infantry', 'Militarum Tempestus']
    Object.assign(inquisitor!, {
      keywords: ['Faction: Agents of the Imperium', 'Infantry', 'Character'],
      attachedTo: 'u0',
      ...(embarksWithBodyguard ? { embarksWithBodyguard } : {}),
    })
    Object.assign(chimera!, capacityOf(12, 'ASTRA MILITARUM INFANTRY'))
    const state = fold([ALICE, armyRoster])

    expect(validate(state, ALICE, embark('u0', 'u2'))).toBe(expected)
  })

  it.each([
    ['takes the space its ability fixes', 9, null],
    ['refuses a load its fixed space overfills', 8, 'this transport can carry at most 8 models'],
  ])('a Loyal Protector joined to a Command Squad %s', (_scenario, capacity, expected) => {
    const armyRoster = builtRoster('Astra Militarum', ['Tempestus Scions', 'Command Squad', 'Ogryn Bodyguard', 'Taurox Prime'], {
      models: 3,
    })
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
    Object.assign(taurox!, capacityOf(capacity, 'MILITARUM TEMPESTUS INFANTRY'))
    const state = fold([ALICE, armyRoster])

    expect(validate(state, ALICE, embark('u0', 'u3'))).toBe(expected)
  })

  it('counts passengers already aboard before accepting another unit', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5 }), 8)
    const state = fold([ALICE, armyRoster], [ALICE, embark('u0', 'u2')])

    expect(validate(state, ALICE, embark('u1', 'u2'))).toBe('this transport can carry at most 8 models')
  })

  it('rejects boarding above a transport’s selected loadout capacity', () => {
    const armyRoster = builtRoster('Orks', ['Boyz', 'Battlewagon'], { models: 16 })
    armyRoster.roster.built.units[1]!.transport = true
    armyRoster.roster.built.units[1]!.wargear = [{ name: 'supa-kannon', count: 1 }]
    armyRoster.roster.built.units[1]!.transportRule =
      'This model has a transport capacity of 20 ORKS INFANTRY models. If this model is equipped with a supa-kannon, it has a transport capacity of 15 ORKS INFANTRY models.'
    const state = fold([ALICE, armyRoster])

    expect(validate(state, ALICE, embark('u0', 'u1'))).toBe('this transport can carry at most 15 models')
  })

  it.each([
    ['wound-unit', { kind: 'wound-unit', unitKey: 'u0', delta: -2 }, { kind: 'wound-unit', unitKey: 'u0', delta: 2 }],
    ['damage-unit', { kind: 'damage-unit', unitKey: 'u0', delta: -4 }, { kind: 'damage-unit', unitKey: 'u0', delta: 4 }],
    ['set-unit', { kind: 'set-unit', unitKey: 'u0', destroyed: true }, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
  ] as const)('rejects %s restoring models beyond occupied capacity', (_scenario, loss, restore) => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5, wounds: 2 }), 8)
    const state = fold(
      [ALICE, armyRoster],
      [BOB, roster('Death Guard')],
      [ALICE, embark('u0', 'u2')],
      [ALICE, BEGIN],
      [ALICE, loss],
      [ALICE, embark('u1', 'u2')],
    )

    expect(validate(state, ALICE, restore)).toBe('this transport can carry at most 8 models')
  })

  it.each([
    ['no passengers', [], 0],
    ['one squad', ['u0'], 5],
    ['two squads', ['u0', 'u1'], 10],
  ])('shows the occupied model count for %s after folding the log', (_scenario, passengers, expected) => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino'], { models: 5 }))
    const state = fold([ALICE, armyRoster], ...passengers.map((unitKey): [string, Command] => [ALICE, embark(unitKey, 'u2')]))

    const units = state.players[0]!.units
    const load = transportLoadOf(
      units.find((unit) => unit.key === 'u2'),
      units.filter((unit) => unit.embarkedIn === 'u2'),
    )
    expect(Array.isArray(load) && load[0]?.used).toBe(expected)
  })

  it('refuses boarding when the printed capacity is unavailable', () => {
    const armyRoster = builtRoster('Ultramarines', ['Intercessors', 'Rhino'])
    armyRoster.roster.built.units[1]!.transport = true
    const state = fold([ALICE, armyRoster])

    expect(validate(state, ALICE, embark('u0', 'u1'))).toBe('this transport has no known model capacity')
  })

  it('checks the reserve limit when embarking in a transport already held back', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Rhino']))
    armyRoster.roster.built.strategicReserveLimit = 100
    const state = fold([ALICE, armyRoster], [ALICE, move('u1', 'strategic-reserves')])

    expect(validate(state, ALICE, embark('u0', 'u1'))).toBe('over the 100 pt reserve limit')
  })

  it('counts passengers when their transport starts in strategic reserves', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Rhino']))
    armyRoster.roster.built.strategicReserveLimit = 100
    const state = fold([ALICE, armyRoster], [ALICE, embark('u0', 'u1')])

    expect(validate(state, ALICE, move('u1', 'strategic-reserves'))).toBe('over the 100 pt reserve limit')
  })

  it.each([
    ['no passengers', [], 100],
    ['one passenger', ['u0'], 200],
    ['two passengers', ['u0', 'u1'], 300],
  ])('counts %s with a transport held in reserve', (_scenario, passengers, expected) => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Scouts', 'Rhino']))
    const state = fold(
      [ALICE, armyRoster],
      [ALICE, move('u2', 'strategic-reserves')],
      ...passengers.map((unitKey): [string, Command] => [ALICE, embark(unitKey, 'u2')]),
    )

    expect(strategicReservePoints(state.players[0]!.units)).toBe(expected)
  })

  it('disembarks passengers when their transport is lost', () => {
    const armyRoster = withTransport(builtRoster('Ultramarines', ['Intercessors', 'Rhino']))
    const state = fold([ALICE, armyRoster], [ALICE, embark('u0', 'u1')], [ALICE, { kind: 'set-unit', unitKey: 'u1', destroyed: true }])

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
      [ALICE, BEGIN],
    )
    const command: Command = move('u0', 'strategic-reserves', BOB)

    expect(validate(reduceBattle(PLAYERS, history), ALICE, command)).toBeNull()
    expect(reduceBattle(PLAYERS, append(history, ALICE, command)).players[1]?.units[0]?.formation).toBe('strategic-reserves')
  })

  it('allows a catalogue-backed deep strike formation', () => {
    const command = builtRoster('Death Guard', ['Lord of Virulence'])
    command.roster.built.units[0]!.formationOptions = ['deep-strike']
    const state = fold([ALICE, command])

    expect(validate(state, ALICE, move('u0', 'deep-strike'))).toBeNull()
  })

  it('limits strategic reserves and deep strike to half the army points limit', () => {
    const command = builtRoster('Death Guard', ['Plague Marines', 'Lord of Virulence', 'Foetid Bloat-drone'])
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 400
    command.roster.built.units[1]!.points = 100
    command.roster.built.units[1]!.formationOptions = ['deep-strike']
    command.roster.built.units[2]!.points = 1
    const state = fold(
      [ALICE, command],
      [BOB, roster('Death Guard')],
      [ALICE, move('u0', 'strategic-reserves')],
      [ALICE, move('u1', 'deep-strike')],
    )

    expect(validate(state, ALICE, move('u1', 'deep-strike'))).toBeNull()
    expect(validate(state, ALICE, BEGIN)).toBeNull()
    expect(validate(state, ALICE, move('u2', 'strategic-reserves'))).toBe('over the 500 pt reserve limit')
    expect(validate(state, ALICE, { kind: 'deploy-unit', unitKey: 'u2', deployed: false })).toBe('over the 500 pt reserve limit')
  })

  describe('a formation asked from the screen a player reads', () => {
    const army = builtRoster('Ultramarines', ['Intercessors', 'Rhino', 'Hellblasters'])
    army.roster.built.strategicReserveLimit = 100
    Object.assign(army.roster.built.units[1]!, capacityOf(12))
    const state = fold([ALICE, army], [BOB, roster('Death Guard')], [ALICE, move('u1', 'strategic-reserves')])
    const view = battleView({ token: 'abc' }, NAMES, state, BOB)

    it.each<[string, SetFormation, string | null]>([
      ['refuses a unit over the reserve limit', move('u2', 'strategic-reserves', ALICE), 'over the 100 pt reserve limit'],
      [
        'refuses boarding a transport held in reserve once the limit is reached',
        embark('u0', 'u1', ALICE),
        'over the 100 pt reserve limit',
      ],
      [
        'refuses a formation the roster data does not support',
        move('u2', 'deep-strike', ALICE),
        'the roster data does not support that formation',
      ],
      ['allows freeing reserve points', move('u1', 'battlefield', ALICE), null],
    ])('%s', (_, command, refusal) => {
      expect(unitFormationRefusal(view, view.players[0]!, command)?.message ?? null).toBe(refusal)
    })
  })

  it('refuses starting Strategic Reserves for an excluded unit and replays its recorded placements', () => {
    const army = builtRoster('Defenders', ['Aegis Defence Line', 'Infantry'])
    Object.assign(army.roster.built.units[0]!, {
      startingReservesExcluded: true,
      plannedStart: { formation: 'strategic-reserves' },
    })
    const attach: [string, Command] = [ALICE, commandSchema.parse(army)]
    const reserve = move('u0', 'strategic-reserves')
    const setup = fold(attach)
    const player = setup.players[0]!
    const message = 'this unit cannot start in Strategic Reserves'

    expect(validate(setup, ALICE, reserve)).toBe(message)
    expect(validate(setup, ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: false })).toBe(message)
    expect(validate(setup, ALICE, move('u1', 'strategic-reserves'))).toBeNull()
    expect(plannedPlacements(setup, player)).toMatchObject({
      placements: [],
      refused: [{ unitKey: 'u0', refusal: { message } }],
    })
    expect(importedCommandRefusal(setup, ALICE, reserve)).toBeNull()
    expect(fold(attach, [ALICE, reserve]).players[0]?.units[0]?.formation).toBe('strategic-reserves')
    const oldAttach = structuredClone(army)
    delete oldAttach.roster.built.units[0]!.startingReservesExcluded
    expect(sameLoggedCommand(oldAttach, attach[1])).toBe(true)
    expect(sameLoggedCommand(attach[1], oldAttach)).toBe(true)
    const rolled = fold(attach, [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }])
    expect(validate(rolled, ALICE, reserve)).toBeNull()
    expect(validate(fold(...started(attach[1])), ALICE, reserve)).toBeNull()
  })

  it('shares the 2v1 reserve allowance across allied armies', () => {
    const ally = builtRoster('Necrons', ['Immortals', 'Lychguard'])
    const partner = builtRoster('Necrons', ['Warriors', 'Skorpekh Destroyers'])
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
    expect(validate(settingUp, ALICE, move('u0', 'strategic-reserves', BOB))).toBeNull()

    const history = log(...entries, [ALICE, move('u0', 'strategic-reserves', BOB)], [ALICE, move('u0', 'strategic-reserves', CAROL)])
    const state = reduceBattle([ALICE, BOB, CAROL], history, [0, 1, 1])
    state.settings = { ...state.settings, limit: 2_000, teamBattle: true, playerCount: 3 }

    expect(validate(state, ALICE, BEGIN)).toBeNull()
    expect(validate(state, ALICE, move('u1', 'strategic-reserves', CAROL))).toBe("over this side's 1000 pt reserve limit")
    expect(validate(state, ALICE, { kind: 'deploy-unit', unitKey: 'u1', deployed: false, playerId: CAROL })).toBe(
      "over this side's 1000 pt reserve limit",
    )

    const over = reduceBattle([ALICE, BOB, CAROL], append(history, ALICE, move('u1', 'strategic-reserves', CAROL)), [0, 1, 1])
    over.settings = state.settings
    expect(validate(over, ALICE, BEGIN)).toBe("over this side's 1000 pt reserve limit")
    expect(validate(over, ALICE, move('u0', 'battlefield', BOB))).toBeNull()
  })

  it('does not count source-declared or post-deployment reserve exemptions', () => {
    const command = builtRoster('Orks', ['Boyz', 'Dakkajet', 'Kommandos'])
    command.roster.built.limit = 2_000
    command.roster.built.strategicReserveLimit = 1_000
    command.roster.built.units[0]!.points = 1_000
    command.roster.built.units[1]!.points = 600
    command.roster.built.units[1]!.strategicReserveExempt = true
    command.roster.built.units[2]!.points = 200
    const history: [string, Command][] = [
      [ALICE, command],
      [BOB, roster('Death Guard')],
      [ALICE, move('u0', 'strategic-reserves')],
      [ALICE, move('u1', 'strategic-reserves')],
    ]
    const beforeRoll = fold(...history)

    expect(validate(beforeRoll, ALICE, move('u2', 'strategic-reserves'))).toBe('over the 1000 pt reserve limit')
    const rolled: [string, Command][] = [...history, [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }]]
    expect(validate(fold(...rolled), ALICE, move('u2', 'strategic-reserves'))).toBeNull()
    const exempt = fold(...rolled, [ALICE, move('u2', 'strategic-reserves')])
    expect(exempt.players[0]?.units[2]).toMatchObject({ formation: 'strategic-reserves', postDeploymentReserve: true })
    expect(validate(exempt, ALICE, BEGIN)).toBeNull()
  })

  it('tells a unit a rule moved to reserves during the battle from one that started there', () => {
    const begun: [string, Command][] = [
      [ALICE, builtRoster('Orks', ['Boyz', 'Kommandos'])],
      [BOB, roster('Death Guard')],
      [ALICE, move('u1', 'strategic-reserves')],
      [ALICE, BEGIN],
    ]
    const repositioned = (...more: [string, Command][]) =>
      fold(...begun, ...more).players[0]!.units.map((unit) => unit.repositioned ?? false)
    const left: [string, Command] = [ALICE, move('u0', 'strategic-reserves')]
    expect(repositioned(left)).toEqual([true, false])
    expect(repositioned(left, [ALICE, move('u0', 'battlefield')])).toEqual([false, false])
    const arriving = (round: number) => unitsArriving(fold(...begun, left).players[0]!.units, round).map(({ key }) => key)
    expect([arriving(1), arriving(2)]).toEqual([['u0'], ['u0', 'u1']])
  })

  it('applies a bearer exemption to their whole attached unit', () => {
    const command = attachedRoster()
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 600
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = fold([ALICE, command])

    expect(validate(state, ALICE, move('u0', 'strategic-reserves'))).toBeNull()
  })

  it('counts a non-exempt attached unit as one combined reserve formation', () => {
    const command = attachedRoster()
    command.roster.built.strategicReserveLimit = 150
    const state = fold([ALICE, command])

    expect(validate(state, ALICE, move('u0', 'strategic-reserves'))).toBe('over the 150 pt reserve limit')
  })

  it('moves and validates a whole attached unit through the legacy deployment command', () => {
    const command = attachedRoster()
    command.roster.built.strategicReserveLimit = 150
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = fold([ALICE, command])
    const deployment: Command = { kind: 'deploy-unit', unitKey: 'u0', deployed: false }

    expect(validate(state, ALICE, deployment)).toBeNull()
    const deployed = fold([ALICE, command], [ALICE, deployment])
    expect(deployed.players[0]?.units.map((unit) => unit.formation)).toEqual(['strategic-reserves', 'strategic-reserves'])
  })

  it('does not let a battlefield exemption hide a malformed split reserve formation', () => {
    const command = attachedRoster()
    command.roster.built.strategicReserveLimit = 50
    command.roster.built.units[1]!.strategicReserveExempt = true
    const state = fold([ALICE, command], [BOB, roster('Death Guard')])
    state.players[0]!.units[0]!.formation = 'strategic-reserves'

    expect(validate(state, ALICE, BEGIN)).toBe('over the 50 pt reserve limit')
  })

  it.each([
    ['refuses to begin with a known setup over the strategic reserves limit', 1_000, 'over the 1000 pt reserve limit'],
    ['keeps an older roster snapshot without reserve-limit facts startable', undefined, null],
  ])('%s', (_title, strategicReserveLimit, message) => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    Object.assign(command.roster.built, strategicReserveLimit === undefined ? {} : { strategicReserveLimit })
    command.roster.built.units[0]!.points = 1_001
    const state = fold([ALICE, command], [BOB, roster('Death Guard')], [ALICE, move('u0', 'strategic-reserves')])

    expect(validate(state, ALICE, BEGIN)).toBe(message)
  })

  it('allows an over-limit legacy setup to be corrected one unit at a time', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Hellblasters'])
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 600
    command.roster.built.units[1]!.points = 100
    const state = fold([ALICE, command], [ALICE, move('u0', 'strategic-reserves')], [ALICE, move('u1', 'strategic-reserves')])

    expect(validate(state, ALICE, move('u1', 'battlefield'))).toBeNull()
  })

  it('does not apply the starting reserve limit to moves made during the battle', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    command.roster.built.limit = 1_000
    command.roster.built.strategicReserveLimit = 500
    command.roster.built.units[0]!.points = 501
    const state = fold(...started(command))

    expect(validate(state, ALICE, move('u0', 'strategic-reserves'))).toBeNull()
  })

  it('does not let a unit held in reserve at roll-off return later as an exempt redeployment', () => {
    const command = builtRoster('Ultramarines', ['Intercessors'])
    command.roster.built.strategicReserveLimit = 0
    const state = fold(
      [ALICE, command],
      [ALICE, move('u0', 'strategic-reserves')],
      [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
      [ALICE, move('u0', 'battlefield')],
    )

    expect(state.players[0]?.units[0]).toMatchObject({ formation: 'battlefield', deployedAtRollOff: false })
    expect(validate(state, ALICE, move('u0', 'strategic-reserves'))).toBe('over the 0 pt reserve limit')
  })

  it('invalidates the roll-off history when a setup roster is replaced', () => {
    const replacement = builtRoster('Ultramarines', ['Intercessors'])
    const state = fold(
      [ALICE, builtRoster('Ultramarines', ['Hellblasters'])],
      [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
      [ALICE, replacement],
    )

    expect(state.firstPlayerId).toBeNull()
    expect(state.players[0]?.units[0]?.deployedAtRollOff).toBeUndefined()
  })

  it('refuses a deep strike formation absent from catalogue data', () => {
    const state = fold([ALICE, builtRoster('Ultramarines', ['Intercessors'])])

    expect(validate(state, ALICE, move('u0', 'deep-strike'))).toBe('the roster data does not support that formation')
  })

  it('holds a character and the unit they joined back together', () => {
    const state = fold([ALICE, attachedRoster()], [ALICE, move('u0', 'strategic-reserves')])

    expect(state.players[0]?.units.map((unit) => unit.formation)).toEqual(['strategic-reserves', 'strategic-reserves'])
  })

  it('puts a character and the unit they joined back on the battlefield together', () => {
    const state = fold([ALICE, attachedRoster()], [ALICE, move('u0', 'strategic-reserves')], [ALICE, move('u1', 'battlefield')])

    expect(state.players[0]?.units.every((unit) => unit.formation === 'battlefield' && unit.deployed)).toBe(true)
  })

  it('refuses a deep strike the unit a character joined cannot make', () => {
    const state = fold([ALICE, attachedRoster({ marines: [], lord: ['deep-strike'] })])

    expect(validate(state, ALICE, move('u1', 'deep-strike'))).toBe('the roster data does not support that formation')
  })

  it('allows a deep strike every part of an attached unit can make', () => {
    const state = fold([ALICE, attachedRoster({ marines: ['deep-strike'], lord: ['deep-strike'] })])

    expect(validate(state, ALICE, move('u1', 'deep-strike'))).toBeNull()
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
        setPrep({
          secondaries: [
            { key: 'beacon', name: 'Establish Locus' },
            { key: 'assassination', name: 'Assassination' },
          ],
        }),
      ],
      [ALICE, BEGIN],
      [ALICE, settlement],
    )
    const scored = reduceBattle(PLAYERS, history)
    expect(scored.players[0]).toMatchObject({
      primary: 5,
      secondary: 7,
      secondaryStatus: { beacon: 'achieved', assassination: 'achieved' },
    })

    const undone = reduceBattle(PLAYERS, append(history, BOB, { kind: 'undo', target: history.length }))
    expect(undone.players[0]).toMatchObject({ primary: 0, secondary: 0, secondaryStatus: { beacon: 'active', assassination: 'active' } })
  })

  it('takes back the newest command', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    const undo = reduceBattle(PLAYERS, append(history, ALICE, { kind: 'undo', target: history.length }))
    expect(undo.players.find((player) => player.id === ALICE)?.primary).toBe(0)
  })

  it('is refused for anything older than the newest command', () => {
    const state = fold(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    expect(validate(state, ALICE, { kind: 'undo', target: 1 })).toBe('only the last action can be undone')
  })

  it('lets either player undo the latest command', () => {
    const state = fold(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    expect(validate(state, BOB, { kind: 'undo', target: state.undoable?.seq ?? 0 })).toBeNull()
  })

  it('keeps rewinding across player turns', () => {
    const history = log(...started(), [ALICE, { kind: 'advance' }], [BOB, { kind: 'score', category: 'primary', delta: 5 }])
    const firstUndo = reduceBattle(PLAYERS, append(history, ALICE, { kind: 'undo', target: history.length }))

    expect(validate(firstUndo, BOB, { kind: 'undo', target: firstUndo.undoable?.seq ?? 0 })).toBeNull()
  })

  it('still counts towards the concurrency token, so a stale client is caught', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    const undo = reduceBattle(PLAYERS, append(history, ALICE, { kind: 'undo', target: history.length }))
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
    const state = fold(...withUnits())
    expect(alice(state)?.units.every((unit) => unit.deployed)).toBe(true)
  })

  it('keeps supporting legacy commands that move one unit to reserve', () => {
    const state = fold(...withUnits(), [ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: false }])
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((player) => player.isViewer)?.deployed).toBe(1)
    expect(alice(state)?.units.find((unit) => unit.key === 'u1')?.deployed).toBe(true)
  })

  it('belongs to the player whose unit it is', () => {
    const state = fold(...withUnits())
    expect(validate(state, BOB, { kind: 'deploy-unit', unitKey: 'u0', deployed: true })).toBe('that is not one of your units')
  })

  it('shares the battlefield: either player may set it', () => {
    const state = fold(...withUnits(), [BOB, { kind: 'set-deployment', patternId: 'tipping-point' }])
    expect(state.deploymentId).toBe('tipping-point')
  })

  it('sets a combined deployment and terrain layout atomically', () => {
    const state = fold(...withUnits(), [BOB, { kind: 'set-battlefield', patternId: 'tipping-point', terrainLayoutId: 'layout-b' }])
    expect(state).toMatchObject({ deploymentId: 'tipping-point', settings: { terrainLayoutId: 'layout-b' } })
  })

  it.each<[string, Command]>([
    ['move the zones', { kind: 'set-deployment', patternId: 'tipping-point' }],
    ['replace the combined battlefield', { kind: 'set-battlefield', patternId: 'tipping-point', terrainLayoutId: 'layout-b' }],
  ])('refuses to %s once the battle has started', (_title, command) => {
    expect(validate(fold(...started()), ALICE, command)).toBe('the battle has started')
  })

  it('counts a destroyed unit as no longer on the table', () => {
    const history = log(
      ...withUnits(),
      [ALICE, { kind: 'deploy-unit', unitKey: 'u0', deployed: true }],
      [ALICE, BEGIN],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
    )
    expect(battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, history), ALICE).players[0]?.deployed).toBe(1)
  })

  it('sets up and reports a unit arriving from reserves during the battle', () => {
    const history = log(...withUnits(), [ALICE, move('u0', 'strategic-reserves')], [ALICE, BEGIN], [ALICE, move('u0', 'battlefield')])
    expect(alice(reduceBattle(PLAYERS, history))?.units[0]?.formation).toBe('battlefield')
    expect(text(battleReport(NAMES, history))).toContain('Alice sets up their Intercessors on the battlefield')
  })

  it('refuses to mark an already lost unit lost again', () => {
    const state = fold(...withUnits(), [ALICE, BEGIN], [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }])

    expect(validate(state, ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true })).toBe('the unit is already lost')
  })
})

describe('a list fielded before choices started on their printed default', () => {
  const fielded = (printedDefaults?: true) => {
    const command = builtRoster('Astra Militarum', ['Leman Russ Battle Tank'])
    command.roster.built.picks = [{ entryId: 'leman-russ' }]
    if (printedDefaults) command.roster.built.printedDefaults = printedDefaults
    return fold([ALICE, command]).players[0]?.roster?.built?.picks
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
    for (const unit of command.roster.built.units) unit.grantPicks = [{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 1 }]
    command.roster.built.units[1]!.grantPicks = undefined
    return command
  }
  const pick = (unitKey: string, picked = true): Command => ({ kind: 'pick-unit-grant', unitKey, rule: 'Thunderhawk Insertion', picked })
  const after = (...commands: Command[]) =>
    fold([ALICE, army()], [BOB, roster('Death Guard')], ...commands.map((command): [string, Command] => [ALICE, command]))

  it('can then deep strike', () => {
    expect(validate(after(pick('u0')), ALICE, move('u0', 'deep-strike'))).toBeNull()
  })

  it('cannot deep strike unpicked', () => {
    expect(validate(after(), ALICE, move('u0', 'deep-strike'))).toBe('the roster data does not support that formation')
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
    const state = after(pick('u0'), move('u0', 'deep-strike'))
    expect(validate(state, ALICE, pick('u0', false))).toBe('set the unit up elsewhere before taking back the Deep Strike it was picked for')
  })

  it('keeps deep striking on a second rule when the first is taken back', () => {
    const command = army()
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster')
    command.roster.built.units[0]!.grantPicks!.push({ rule: 'Orbital Assault', ability: 'deep-strike' })
    const second: Command = { kind: 'pick-unit-grant', unitKey: 'u0', rule: 'Orbital Assault', picked: true }
    const state = fold([ALICE, command], [BOB, roster('Death Guard')], [ALICE, pick('u0')], [ALICE, second], [ALICE, pick('u0', false)])
    expect(validate(state, ALICE, move('u0', 'deep-strike'))).toBeNull()
  })

  it('counts an attached unit once towards the rule’s count, however its members chain', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Captain', 'Lieutenant', 'Hellblasters'])
    const [squad, captain, lieutenant, other] = command.roster.built.units
    for (const unit of command.roster.built.units) unit.grantPicks = [{ rule: 'Thunderhawk Insertion', ability: 'deep-strike', count: 2 }]
    captain!.attachedTo = squad!.key
    lieutenant!.attachedTo = captain!.key
    const state = fold([ALICE, command], [BOB, roster('Death Guard')], [ALICE, pick(squad!.key)])
    expect(validate(state, ALICE, pick(other!.key))).toBeNull()
  })

  it('is made before the battle begins', () => {
    expect(validate(after(BEGIN), ALICE, pick('u0'))).toBe('units are picked for a rule as the battle begins')
  })
})

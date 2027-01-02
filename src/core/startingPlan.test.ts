import { describe, expect, it } from 'vitest'
import { type Command, commandRefusal, type LoggedCommand, reduceBattle, senderRefusal, type SubmittedUnit } from './battle'
import { plannedPlacements, strategicReservePoints } from './battleUnits'
import { ALICE, append, attachedRoster, BOB, fold, log, NAMES, PLAYERS, roster, text } from './battle.fixtures'
import { battleDigest } from './battleDigest'
import { screenChanges } from './battleParts'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { commandSchema } from './commands'
import { localBattleState, sameLoggedCommand, visibleBattleLog } from './offlineBattle'
import type { RosterPick } from './roster'
import { type EntryPlan, picksKeepingStarts, planReader, type PlannedStart, withEntryPlan, withInertPlan } from './startingPlan'

const SQUAD = 'u0'
const RHINO = 'rhino'
const TERMINATORS = 'terminators'
const VENOM = 'venom'

const EMBARKED: PlannedStart = { formation: 'embarked', transportKey: RHINO }
const PLAN = { [SQUAD]: EMBARKED, [TERMINATORS]: { formation: 'deep-strike' } } satisfies Record<string, PlannedStart>

const vehicle = (key: string, capacity: number): SubmittedUnit => ({
  key,
  name: key,
  points: 75,
  models: 1,
  transport: true,
  transportRule: `This model has a transport capacity of ${capacity} INFANTRY models.`,
})

type Attach = Extract<Command, { kind: 'attach-roster' }>

/** A led squad, Terminators that can Deep Strike, a Rhino, and a Venom that can split the squad, with where each starts. */
function army(plan: Record<string, PlannedStart> = PLAN, { capacity = 10, limit = 1000 } = {}): Attach {
  const command: Attach = structuredClone(attachedRoster())
  const built = command.roster.built!
  built.strategicReserveLimit = limit
  built.units[0]!.keywords = ['INFANTRY', 'SPLITTABLE']
  built.units.push(
    { key: TERMINATORS, name: 'Terminators', points: 170, models: 5, formationOptions: ['deep-strike'] },
    vehicle(RHINO, capacity),
    { ...vehicle(VENOM, 10), splitsUnit: { selectors: ['SPLITTABLE'] } },
  )
  built.units = built.units.map((unit) => (plan[unit.key] ? { ...unit, plannedStart: plan[unit.key] } : unit))
  return command
}

const planOf = (history: LoggedCommand[]) => {
  const state = reduceBattle(PLAYERS, history)
  return plannedPlacements(state, state.players[0]!)
}
const usePlan = (history: LoggedCommand[]): Command => ({ kind: 'use-starting-plan', placements: planOf(history).placements })
const standing = (history: LoggedCommand[]) =>
  Object.fromEntries(
    reduceBattle(PLAYERS, history).players[0]!.units.map((unit) => [unit.key, unit.embarkedIn ? `in ${unit.embarkedIn}` : unit.formation]),
  )
const refusalOf = (history: LoggedCommand[], command: Command, by = ALICE) =>
  commandRefusal(reduceBattle(PLAYERS, history), by, command)?.code ?? null
const viewOf = (history: LoggedCommand[], viewerId: string) => battleView({ token: 't' }, NAMES, reduceBattle(PLAYERS, history), viewerId)

const SEATS = NAMES.map((player, side) => ({ ...player, side, automated: false }))
const fielded = (plan?: Record<string, PlannedStart>, options?: Parameters<typeof army>[1]) =>
  log([ALICE, army(plan, options)], [BOB, roster('Death Guard')])

describe('using a starting plan', () => {
  it('places nobody until it is used, then every planned unit and whoever joined it', () => {
    const history = fielded()
    expect(new Set(Object.values(standing(history)))).toEqual(new Set(['battlefield']))
    expect(standing(append(history, ALICE, usePlan(history)))).toEqual({
      [SQUAD]: `in ${RHINO}`,
      u1: `in ${RHINO}`,
      [TERMINATORS]: 'deep-strike',
      [RHINO]: 'battlefield',
      [VENOM]: 'battlefield',
    })
  })

  it('is taken back whole by one undo, and leaves each unit free to move', () => {
    const history = fielded()
    const used = append(history, ALICE, usePlan(history))
    expect(standing(append(used, ALICE, { kind: 'undo', target: used.length }))).toEqual(standing(history))
    const moved = append(used, ALICE, { kind: 'set-unit-formation', unitKey: TERMINATORS, formation: 'battlefield' })
    expect(standing(moved)[TERMINATORS]).toBe('battlefield')
  })

  it('places an ally’s own army in a team battle, never the first player’s of their side', () => {
    const seats = [ALICE, 'carol', BOB].map((id, at) => ({ id, name: id, side: at === 2 ? 1 : 0, automated: false }))
    // Both allies field the same units, so the wrong army would take the placements too.
    const history = log([ALICE, army({})], ['carol', army()])
    const placed = (at: number, now = history) => localBattleState(seats, now).players[at]!.units.map((unit) => unit.formation)
    const state = localBattleState(seats, history)
    const command: Command = { kind: 'use-starting-plan', placements: plannedPlacements(state, state.players[1]!).placements }
    expect(commandRefusal(state, 'carol', command)).toBeNull()
    const used = append(history, 'carol', command)
    expect(placed(1, used)).toEqual(['embarked', 'embarked', 'deep-strike', 'battlefield', 'battlefield'])
    expect(placed(0, used)).toEqual(placed(0))
  })

  it('is forgotten with its list, and ready again with the next one', () => {
    const used = append(fielded(), ALICE, usePlan(fielded()))
    const placedOn = (history: LoggedCommand[]) => viewOf(history, ALICE).players[0]!.planPlaced
    expect(placedOn(used)).toEqual([SQUAD, TERMINATORS])
    const taken = append(used, ALICE, { kind: 'detach-roster' })
    expect(placedOn(taken)).toBeUndefined()
    for (const again of [append(taken, ALICE, army()), append(used, ALICE, army())]) {
      expect(placedOn(again)).toBeUndefined()
      expect(refusalOf(again, usePlan(again))).toBeNull()
      expect(standing(append(again, ALICE, usePlan(again)))[SQUAD]).toBe(`in ${RHINO}`)
    }
  })

  it('leaves on the battlefield, with why, a unit its transport has no room for', () => {
    const history = fielded(PLAN, { capacity: 5 })
    const { placements, refused } = planOf(history)
    expect(placements.map(({ unitKey }) => unitKey)).toEqual([TERMINATORS])
    expect(refused.map(({ unitKey, refusal }) => [unitKey, refusal.code])).toEqual([[SQUAD, 'transport-full']])
    expect(standing(append(history, ALICE, usePlan(history)))[SQUAD]).toBe('battlefield')
  })

  it('leaves a unit that redeploys on the battlefield, then lets it into full reserves before the first-turn roll', () => {
    const redeploy: PlannedStart = { formation: 'strategic-reserves', redeploys: true }
    const history = fielded({ [SQUAD]: EMBARKED, [TERMINATORS]: { formation: 'deep-strike' }, [RHINO]: redeploy }, { limit: 170 })
    expect(planOf(history).refused).toEqual([])
    const used = append(history, ALICE, usePlan(history))
    expect(standing(used)).toMatchObject({ [TERMINATORS]: 'deep-strike', [RHINO]: 'battlefield' })

    const hold: Command = { kind: 'set-unit-formation', unitKey: RHINO, formation: 'strategic-reserves' }
    expect(refusalOf(used, hold)).toBe('reserves-over-limit')
    // Its passengers go with it and stay out of the limit too.
    expect(refusalOf(used, { ...hold, redeploys: true })).toBeNull()
    const redeployed = append(used, ALICE, { ...hold, redeploys: true })
    expect(standing(redeployed)).toMatchObject({ [RHINO]: 'strategic-reserves', [SQUAD]: `in ${RHINO}` })
    expect(refusalOf(redeployed, { kind: 'begin-battle', firstPlayerId: ALICE })).not.toBe('reserves-over-limit')

    // Brought back after the roll, it was still deployed before it, so it may redeploy again.
    const rolled = append(redeployed, ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE })
    const back = append(rolled, ALICE, { kind: 'set-unit-formation', unitKey: RHINO, formation: 'battlefield' })
    expect(refusalOf(back, hold)).toBeNull()
  })

  it('counts a unit that boards a transport after it redeployed, as it was never deployed itself', () => {
    const history = append(fielded({}, { limit: 170 }), ALICE, {
      kind: 'set-unit-formation',
      unitKey: RHINO,
      formation: 'strategic-reserves',
      redeploys: true,
    })
    const held = append(history, ALICE, { kind: 'set-unit-formation', unitKey: TERMINATORS, formation: 'deep-strike' })
    const board: Command = { kind: 'set-unit-formation', unitKey: SQUAD, formation: 'embarked', transportKey: RHINO }
    expect(refusalOf(held, board)).toBe('reserves-over-limit')
  })

  it('keeps both halves of a split unit redeployed when the split changes', () => {
    const split = (models: number): Command => ({
      kind: 'split-unit',
      unitKey: SQUAD,
      split: { transportKey: VENOM, models: [models], joined: [] },
    })
    const redeploy = (unitKey: string): Command => ({
      kind: 'set-unit-formation',
      unitKey,
      formation: 'strategic-reserves',
      redeploys: true,
    })
    const held: Command = { kind: 'set-unit-formation', unitKey: TERMINATORS, formation: 'deep-strike' }
    const redeployed = [held, split(3), redeploy(VENOM), redeploy('0-half-2')].reduce(
      (history, command) => append(history, ALICE, command),
      fielded({}, { limit: 170 }),
    )
    expect(refusalOf(redeployed, split(2))).toBeNull()
    const changed = append(redeployed, ALICE, split(2))
    expect(standing(changed)).toMatchObject({ [SQUAD]: `in ${VENOM}`, '0-half-2': 'strategic-reserves' })
    expect(strategicReservePoints(reduceBattle(PLAYERS, changed).players[0]!.units)).toBe(170)
  })

  it('counts a unit that was never on the battlefield however it asks to redeploy', () => {
    const history = append(fielded({}, { limit: 100 }), ALICE, {
      kind: 'set-unit-formation',
      unitKey: TERMINATORS,
      formation: 'embarked',
      transportKey: RHINO,
    })
    const asked: Command = { kind: 'set-unit-formation', unitKey: TERMINATORS, formation: 'strategic-reserves', redeploys: true }
    expect(refusalOf(history, asked)).toBe('reserves-over-limit')
  })

  it('counts units riding in a reserved transport against the limit as it places them one after another', () => {
    const plan = { [SQUAD]: EMBARKED, [RHINO]: { formation: 'strategic-reserves' }, [TERMINATORS]: { formation: 'deep-strike' } } as const
    // The Terminators' 170 points come first; the Rhino would bring its 75 and its passengers' 200.
    expect(planOf(fielded(plan, { limit: 400 })).refused.map(({ unitKey, refusal }) => [unitKey, refusal.code])).toEqual([
      [RHINO, 'reserves-over-limit'],
    ])
  })

  it('keeps the half of a split unit in the transport that split it, and starts the other half where the unit was planned', () => {
    const split: Command = { kind: 'split-unit', unitKey: SQUAD, split: { transportKey: VENOM, models: [3], joined: [] } }
    const history = append(fielded(), ALICE, split)
    expect(standing(append(history, ALICE, usePlan(history)))).toMatchObject({
      [SQUAD]: `in ${VENOM}`,
      '0-half-2': `in ${RHINO}`,
      u1: `in ${RHINO}`,
    })
    // The half that stays is no unit the plan failed to place.
    expect(planOf(history).refused).toEqual([])
  })

  it('takes only placements its own player may make, before the first-turn roll', () => {
    const history = fielded(PLAN, { capacity: 5 })
    const overfull: Command = { kind: 'use-starting-plan', placements: [{ unitKey: SQUAD, ...EMBARKED }] }
    expect(refusalOf(history, overfull)).toBe('transport-full')
    // Each fits the reserve limit alone; the last goes over it beside the two before it.
    const [strike, squad, rhino] = [
      { unitKey: TERMINATORS, formation: 'deep-strike' },
      { unitKey: SQUAD, formation: 'strategic-reserves' },
      { unitKey: RHINO, formation: 'strategic-reserves' },
    ] as const
    const reserves = fielded(PLAN, { limit: 400 })
    const together = [[rhino], [strike, squad], [strike, squad, rhino]].map((placements) =>
      refusalOf(reserves, { kind: 'use-starting-plan', placements }),
    )
    expect(together).toEqual([null, null, 'reserves-over-limit'])
    expect(refusalOf(history, usePlan(history), BOB)).toBe('unknown-unit')
    expect(refusalOf(append(history, ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }), usePlan(history))).toBe('battle-started')
  })
})

/** What everybody may know of an army: all of it but its player's plan and whether they used one. */
const publicUnits = (history: readonly LoggedCommand[]) =>
  reduceBattle(PLAYERS, history).players[0]!.units.map(({ plannedStart: _plan, ...unit }) => unit)

describe('a plan nobody but its player may read', () => {
  const split: Command = { kind: 'split-unit', unitKey: SQUAD, split: { transportKey: VENOM, models: [3], joined: [] } }
  const before = fielded(PLAN, { capacity: 5 })
  const halved = append(fielded(), ALICE, split)
  const used = append(before, ALICE, usePlan(before))

  it.each([
    ['before it is used', before],
    ['after it is used', used],
    ['after that is undone', append(used, ALICE, { kind: 'undo', target: used.length })],
    ['with a split unit', append(halved, ALICE, usePlan(halved))],
  ])('folds an opponent’s copy of the log to the same units as its player’s, %s', (_when, history) => {
    const theirs = visibleBattleLog(SEATS, history, BOB)
    expect(JSON.stringify(theirs)).not.toContain('plannedStart')
    expect(JSON.stringify(visibleBattleLog(SEATS, history, ALICE))).toContain('plannedStart')
    expect(publicUnits(theirs)).toEqual(publicUnits(history))
  })

  it('leaves it out of an opponent’s and a spectator’s screen, used or not, with a split unit held whole', () => {
    const splitUsed = append(halved, ALICE, usePlan(halved))
    for (const history of [before, used, splitUsed])
      for (const viewer of [BOB, 'spectator']) expect(JSON.stringify(viewOf(history, viewer))).not.toMatch(/plannedStart|planPlaced/)
    expect(viewOf(splitUsed, ALICE).players[0]!.splitOriginals?.[0]?.plannedStart).toEqual(EMBARKED)
    expect(viewOf(used, ALICE).players[0]!.planPlaced).toEqual([TERMINATORS])
  })

  it('leaves it out of the picks an opponent or a spectator is sent, on the screen and in the log, and in their player’s own', () => {
    const planned: RosterPick[] = [
      { entryId: 'marines', nickname: 'First', embarkedIn: 41 },
      { entryId: 'terminators', startsIn: 'deep-strike' },
      { entryId: 'rhino', startsIn: 'strategic-reserves', redeploys: true },
    ]
    const command = army()
    Object.assign(command.roster.built!, { picks: planned, printedDefaults: true })
    const history = log([ALICE, command])
    const picksFor = (viewerId: string) => {
      const attached = visibleBattleLog(SEATS, history, viewerId)[0]!.command as Attach
      return [viewOf(history, viewerId).players[0]!.roster!.built!.picks, attached.roster.built!.picks]
    }
    const plain = [{ entryId: 'marines', nickname: 'First' }, { entryId: 'terminators' }, { entryId: 'rhino' }]
    for (const viewer of [BOB, 'spectator']) {
      expect(picksFor(viewer)).toEqual([plain, plain])
      expect(JSON.stringify(picksFor(viewer))).not.toMatch(/embarkedIn|startsIn|redeploys|41|deep-strike/)
    }
    expect(picksFor(ALICE)).toEqual([planned, planned])
  })

  it('changes nothing an opponent is answered when only the plan differs', () => {
    const answer = (history: LoggedCommand[]) => {
      const view = viewOf(history, BOB)
      return {
        marks: screenChanges({ kind: 'battle', view, clock: { spans: [] } as never, missions: [] }, undefined).marks,
        log: visibleBattleLog(SEATS, history, BOB),
      }
    }
    expect(answer(fielded({}))).toEqual(answer(fielded()))
  })

  it('names what was placed to everybody, and what did not fit nowhere but its player’s screen', () => {
    const told = [text(battleReport(NAMES, used)), battleDigest(reduceBattle(PLAYERS, used), used), used.at(-1)]
    expect(told[0]).toContain('Alice uses their starting plan: Terminators in Deep Strike')
    expect(JSON.stringify(told)).not.toContain(RHINO)
  })
})

describe('an army one player fields for the other side', () => {
  const PRACTICE = 'practice'
  const CAROL = 'carol'
  /** Alice and her ally Carol against one place, for which Alice fields her planned list, its unit carrying a note. */
  function played(seatId = PRACTICE, { lent = false, refereed = false, automated = true } = {}) {
    const seats = [
      { id: ALICE, name: 'Alice', side: 0, automated: false },
      { id: CAROL, name: 'Carol', side: 0, automated: false },
      { id: seatId, name: 'Other', side: 1, automated },
    ]
    const command = army()
    command.roster.built!.units[2]!.note = 'Hold back'
    if (lent) command.roster.lentBy = { id: CAROL, name: 'Carol' }
    const appointed: [string, Command][] = refereed ? [[ALICE, { kind: 'appoint-referee', refereeId: 'referee' }]] : []
    const history = log(...appointed, [ALICE, { ...command, playerId: seatId }])
    return { seats, seatId, history }
  }
  const seatOf = ({ seats, seatId }: ReturnType<typeof played>, history: LoggedCommand[], viewerId: string) =>
    battleView({ token: 't' }, seats, localBattleState(seats, history), viewerId).players.find(({ id }) => id === seatId)!
  const readers = (table: ReturnType<typeof played>, history = table.history) =>
    [ALICE, CAROL, table.seatId, 'referee', 'spectator'].filter((viewerId) => {
      const screen = JSON.stringify(seatOf(table, history, viewerId)).includes('plannedStart')
      expect(JSON.stringify(visibleBattleLog(table.seats, history, viewerId)).includes('plannedStart')).toBe(screen)
      return screen
    })
  /** `history` with Alice using the plan her own screen shows her. */
  const using = (table: ReturnType<typeof played>): Command => {
    const state = localBattleState(table.seats, table.history)
    const { placements } = plannedPlacements(state, state.players[2]!)
    return { kind: 'use-starting-plan', placements, playerId: table.seatId }
  }

  it('shows the plan at a place nobody plays to the player who brought the list, and to nobody else', () => {
    const table = played()
    expect(readers(table)).toEqual([ALICE])
    // Its notes and the rest of that army read as they did.
    expect(JSON.stringify(seatOf(table, table.history, ALICE))).not.toContain('Hold back')
    const used = append(table.history, ALICE, using(table))
    expect(readers(table, used)).toEqual([ALICE])
    expect(readers(table, append(used, ALICE, { kind: 'undo', target: used.length }))).toEqual([ALICE])
    expect([ALICE, CAROL].map((viewerId) => seatOf(table, used, viewerId).planPlaced)).toEqual([[SQUAD, TERMINATORS], undefined])
    const units = (viewerId: string) =>
      localBattleState(table.seats, visibleBattleLog(table.seats, used, viewerId)).players[2]!.units.map(
        ({ plannedStart: _plan, note: _note, ...unit }) => unit,
      )
    expect(units(CAROL)).toEqual(units(ALICE))
    expect(units(CAROL)[0]).toMatchObject({ formation: 'embarked', embarkedIn: RHINO })
  })

  it('lets nobody else use it', () => {
    const table = played()
    const state = localBattleState(table.seats, table.history)
    expect([ALICE, CAROL].map((by) => commandRefusal(state, by, using(table))?.code ?? null)).toEqual([null, 'not-your-plan'])
    // Nor its sender once they have no seat, as nobody then plays the list.
    const alone = { refereeId: null, players: [{ id: PRACTICE, automated: true }] }
    expect(planReader(alone, PRACTICE, ALICE, {})).toBe(PRACTICE)
  })

  it.each([
    ['a borrowed list', played(PRACTICE, { lent: true })],
    ['a list in a refereed battle, whose log names the opener for its referee', played(PRACTICE, { refereed: true })],
    ['a list for a guest, who may still claim the place', played('guest:battle:1')],
  ])('keeps the plan of %s from its sender', (_list, table) => {
    expect(readers(table)).not.toContain(ALICE)
    expect(commandRefusal(localBattleState(table.seats, table.history), ALICE, using(table))?.code).toBe('not-your-plan')
  })

  it('leaves the plan of a player’s own place to them, whoever sent the list', () => {
    expect(readers(played(BOB, { automated: false }))).toEqual([BOB])
  })
})

describe('a list from before plans', () => {
  const older = (): Attach => {
    const command = army({})
    command.roster.built!.units[0]!.startsEmbarkedIn = RHINO
    command.roster.built!.picks = [{ entryId: 'marines', embarkedIn: 3 }]
    return command
  }

  it('still embarks its units by itself in a log that holds it, for every reader', () => {
    const history = log([ALICE, older()])
    expect(standing(history)[SQUAD]).toBe(`in ${RHINO}`)
    expect(publicUnits(visibleBattleLog(SEATS, history, BOB))).toEqual(publicUnits(history))
  })

  it('enters a new battle with nobody embarked and its plan ready to use', () => {
    const command = older()
    const history = log([ALICE, { ...command, roster: withInertPlan(command.roster) }])
    expect(standing(history)[SQUAD]).toBe('battlefield')
    expect(planOf(history).placements).toEqual([{ unitKey: SQUAD, ...EMBARKED }])
    // A unit planned since keeps that start over the embark it was sealed with.
    const planned = army()
    planned.roster.built!.units[2]!.startsEmbarkedIn = RHINO
    expect(withInertPlan(planned.roster).built!.units).toEqual(army().roster.built!.units)
  })

  it('takes an event entry’s plan whole, an empty one starting everybody on the battlefield', () => {
    const { roster: sealed } = older()
    const replaced: (EntryPlan | null)[] = [null, {}, { [TERMINATORS]: { formation: 'deep-strike' } }]
    const plans = replaced.map((plan) =>
      Object.fromEntries(
        withEntryPlan(sealed, plan).built!.units.flatMap(({ key, plannedStart }) => (plannedStart ? [[key, plannedStart]] : [])),
      ),
    )
    expect(plans).toEqual([{ [SQUAD]: EMBARKED }, {}, { [TERMINATORS]: { formation: 'deep-strike' } }])
  })
})

it('acknowledges a lost attach whose plan differs, and never one whose units do', () => {
  const sent = army()
  expect(sameLoggedCommand(sent, army({}))).toBe(true)
  const smaller = army()
  smaller.roster.built!.units[0]!.models = 4
  expect(sameLoggedCommand(sent, smaller)).toBe(false)
})

it('reads the command back from storage as it was sent', () => {
  const command = usePlan(fielded())
  expect(commandSchema.parse(JSON.parse(JSON.stringify(command)))).toEqual(command)
  expect(fold([ALICE, army()], [ALICE, command]).players[0]!.units[0]!.embarkedIn).toBe(RHINO)
})

it('lets a sender with a seat use a plan, and refuses one whose command a seat would carry', () => {
  const state = reduceBattle(PLAYERS, fielded())
  const command = usePlan(fielded())
  expect([ALICE, 'referee'].map((sender) => senderRefusal(state, sender, command)?.code ?? null)).toEqual([null, 'not-your-plan'])
  // Everything else a referee sends is the seat's.
  expect(senderRefusal(state, 'referee', { kind: 'set-first-turn', firstPlayerId: ALICE })).toBeNull()
})

describe('a save from an app that can’t read a start in reserves', () => {
  const RESERVED = { startsIn: 'strategic-reserves' } as const
  const squad = (told: Partial<RosterPick> = {}): RosterPick => ({ entryId: 'squad', ...told })
  /** The starts each sent pick keeps from the stored ones. */
  const kept = (sent: RosterPick[], stored: RosterPick[]) =>
    (JSON.parse(picksKeepingStarts(JSON.stringify(sent), JSON.stringify(stored), 'list')) as RosterPick[]).map(
      ({ startsIn }) => startsIn ?? null,
    )
  const [first, second] = [squad({ nickname: 'First' }), squad({ nickname: 'Second' })]
  const start = RESERVED.startsIn

  it('keeps a surviving squad its own once another of its datasheet is deleted or moved', () => {
    const stored = [first, { ...second, ...RESERVED }]
    expect(kept([second], stored)).toEqual([start])
    expect(kept([second, first], stored)).toEqual([start, null])
    // Told by its nickname where its loadout changed too, and by its loadout where it has no nickname.
    expect(kept([{ ...second, models: 10 }], stored)).toEqual([start])
    expect(kept([squad({ models: 10 })], [squad({ models: 5 }), squad({ models: 10, ...RESERVED })])).toEqual([start])
  })

  it('keeps that a unit redeploys with its start', () => {
    const stored = [squad({ ...RESERVED, redeploys: true })]
    expect(JSON.parse(picksKeepingStarts(JSON.stringify([squad({ models: 10 })]), JSON.stringify(stored), 'list'))).toEqual([
      squad({ models: 10, ...RESERVED, redeploys: true }),
    ])
  })

  it('tells squads apart by neither the places they name nor what that app drops', () => {
    const custom = { points: 20 }
    const stored = [squad({ models: 9 }), squad({ embarkedIn: 2, custom }), squad({ ...RESERVED, attachedTo: 3 })]
    expect(kept([squad({ embarkedIn: 1 }), squad({ attachedTo: 2 })], stored)).toEqual([null, start])
  })

  it('goes by order between squads nothing tells apart, and leaves an added one without a start', () => {
    const stored = [squad(RESERVED), squad()]
    expect(kept([squad({ models: 10 }), squad()], stored)).toEqual([start, null])
    expect(kept([squad(), squad(), squad()], stored)).toEqual([start, null, null])
    expect(kept([squad({ catalogueId: 'allies' }), squad()], stored)).toEqual([null, start])
  })
})

import { describe, expect, it } from 'vitest'
import { type Command, commandRefusal, type LoggedCommand, plannedPlacements, reduceBattle, type SubmittedUnit } from './battle'
import { ALICE, append, attachedRoster, BOB, fold, log, NAMES, PLAYERS, roster, text } from './battle.fixtures'
import { battleDigest } from './battleDigest'
import { screenChanges } from './battleParts'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { commandSchema } from './commands'
import { sameLoggedCommand, visibleBattleLog } from './offlineBattle'
import { type EntryPlan, type PlannedStart, withEntryPlan, withInertPlan } from './startingPlan'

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

  it('leaves on the battlefield, with why, a unit its transport has no room for', () => {
    const history = fielded(PLAN, { capacity: 5 })
    const { placements, refused } = planOf(history)
    expect(placements.map(({ unitKey }) => unitKey)).toEqual([TERMINATORS])
    expect(refused.map(({ unitKey, refusal }) => [unitKey, refusal.code])).toEqual([[SQUAD, 'transport-full']])
    expect(standing(append(history, ALICE, usePlan(history)))[SQUAD]).toBe('battlefield')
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
  })

  it('takes only placements its own player may make, before the first-turn roll', () => {
    const history = fielded(PLAN, { capacity: 5 })
    const overfull: Command = { kind: 'use-starting-plan', placements: [{ unitKey: SQUAD, ...EMBARKED }] }
    expect(refusalOf(history, overfull)).toBe('transport-full')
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

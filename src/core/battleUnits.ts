import { groupBy } from './collections'
import { nicknamedUnit } from './unitNotes'
import { attachedUnitList, attachedHost, attachedUnits } from './attachedUnits'
import { refuse, sidePlayers } from './battlePrimitives'
import { matchesKeywordSelector } from './keywords'
import { combatTargetAdmits } from './combatRules'
import type { Stratagem } from './battleStratagems'
import { reserveSelectionAllows, type ReserveSelection } from './battleReserveSelection'
import { withoutFactionPrefix } from './name'
import type { RosterReminder } from './reminders'
import type { PlannedStart } from './startingPlan'
import { printedTransport } from './storedTransportText'
import { countedIn, type Passenger, type TransportLoad, transportLoad, transportRule } from './transport'
import type { GrantPick, SubmittedUnit, UnitState, Command, Refusal, BattleState } from './battle'

export const UNIT_FORMATIONS = ['battlefield', 'strategic-reserves', 'deep-strike', 'embarked'] as const
export type UnitFormation = (typeof UNIT_FORMATIONS)[number]

/** Of the battle size's points limit; compaction refuses a VS Data release whose reserves rule prints another. */
export const STRATEGIC_RESERVES_PERCENT = 50

/**
 * Floored because the attach-roster schema refuses a fraction; unit points are whole, so reserves fit under the share exactly when they
 * fit under the floor. Fielding freezes it into the army, so a battle keeps the limit it was fielded with.
 */
export const strategicReserveLimit = (pointsLimit: number) => Math.floor((pointsLimit * STRATEGIC_RESERVES_PERCENT) / 100)
const startsInStrategicReserves = (formation: UnitFormation) => formation === 'strategic-reserves' || formation === 'deep-strike'

/** A unit in reserves, Deep Strike among them, or a transport stays off the table until its player says it arrived. */
export const onTheTable = (unit: Pick<UnitState, 'formation'>) => unit.formation === 'battlefield'

type ReserveUnit = Pick<
  UnitState,
  'key' | 'attachedTo' | 'formation' | 'embarkedIn' | 'points' | 'strategicReserveExempt' | 'postDeploymentReserve' | 'redeployedWith'
>

/** Deep Strike changes an ingress move; the unit still starts in Strategic Reserves. */
export function strategicReservePoints(units: readonly ReserveUnit[]): number {
  const byKey = new Map(units.map((unit) => [unit.key, unit]))
  return [...groupBy(units, (unit) => attachedHost(units, unit).key).values()].reduce((total, attached) => {
    const reserved = attached.filter(
      (unit) =>
        startsInStrategicReserves(unit.formation) ||
        (unit.embarkedIn && startsInStrategicReserves(byKey.get(unit.embarkedIn)?.formation ?? 'battlefield')),
    )
    const redeployed = (unit: ReserveUnit) =>
      unit.embarkedIn ? byKey.get(unit.embarkedIn)?.redeployedWith?.includes(unit.key) : unit.postDeploymentReserve
    if (reserved.some((unit) => unit.strategicReserveExempt || redeployed(unit))) return total
    return total + reserved.reduce((points, unit) => points + unit.points, 0)
  }, 0)
}

export function transportLabel(units: readonly Pick<UnitState, 'key' | 'name' | 'nickname'>[], key: string): string | null {
  const transport = units.find((unit) => unit.key === key)
  if (!transport) return null
  const matching = units.filter((unit) => unit.name === transport.name)
  const name = matching.length > 1 ? `${transport.name} #${matching.findIndex((unit) => unit.key === key) + 1}` : transport.name
  return nicknamedUnit(name, transport.nickname)
}

type Labelled = Pick<UnitState, 'key' | 'name' | 'nickname'>

/** How a player picks a unit out of the army: its nickname and datasheet name, numbered where the army repeats it, with who joined it. */
export const attachedUnitLabels = (units: readonly Labelled[], { host, joined }: { host: Labelled; joined: readonly Labelled[] }) => ({
  name: transportLabel(units, host.key) ?? host.name,
  joined: joined.map((unit) => nicknamedUnit(unit.name, unit.nickname)),
})

type Carrier = Pick<UnitState, 'transportRule' | 'transportCapacity' | 'wargear'> &
  Partial<Pick<UnitState, 'modelLines' | 'lines' | 'keywords'>>

/** Its wargear and standing models, as a Tidewall Shieldline's load grows while its Tidewall Defence Platform stands. */
function equipmentOf(transport: Carrier) {
  if (!transport.wargear && !transport.modelLines) return undefined
  const models = (transport.modelLines ?? []).map((line, at) => ({
    name: line.name,
    count: transport.lines?.[at]?.alive ?? line.models,
    model: line.model,
  }))
  return [...(transport.wargear ?? []), ...models]
}

type Split = Pick<UnitState, 'key' | 'splitFrom'>
/** The half that keeps the unit's key and place, and starts in the transport that split it. */
export const isFirstHalf = (unit: Split) => unit.splitFrom?.key === unit.key
export const isSecondHalf = (unit: Split) => unit.splitFrom !== undefined && unit.splitFrom.key !== unit.key

/** Every reader finds a unit's place in the list through this, as a second half stands after the list's units. */
export const splitOriginKey = (unit: Split) => unit.splitFrom?.key ?? unit.key

/** -1 where the army holds no such unit. */
export const fieldedPlace = (units: readonly Pick<UnitState, 'key'>[], unit: Split) =>
  units.findIndex((candidate) => candidate.key === splitOriginKey(unit))

/** The first half stays in the transport that split it until the unit is rejoined, and the second starts anywhere but there. */
export function splitMoveRefusal(
  units: readonly UnitState[],
  attached: readonly UnitState[],
  formation: UnitFormation,
  transportKey?: string,
): Refusal | null {
  for (const unit of attached) {
    if (isFirstHalf(unit) && unit.embarkedIn && (formation !== 'embarked' || transportKey !== unit.embarkedIn))
      return refuse('split-embarked', `${unit.name} starts in the transport that split it; rejoin the unit to move it`)
    if (!isSecondHalf(unit) || formation !== 'embarked') continue
    if (units.find((candidate) => candidate.key === unit.splitFrom!.key)?.embarkedIn === transportKey)
      return refuse('split-embarked', `${unit.name} cannot start in the transport that split it`)
  }
  return null
}

type Aboard = Passenger & Pick<UnitState, 'embarksWithBodyguard' | 'embarkedSpace' | 'embarksWithOwnUnit' | 'embarksAs'>

/** The keywords a unit rides by, which leave out those only its models that ride with the rest hold. */
const ridingKeywords = (unit: Aboard) => unit.embarksWithOwnUnit?.keywords ?? unit.keywords

/**
 * A unit some of whose models ride wherever the rest of it can rides as two passengers, those models counted with the rest as one
 * unit; one whose lines don't keep their IDs rides whole by its keywords.
 */
function withOwnRiders(passenger: Aboard): Passenger[] {
  const own = passenger.embarksWithOwnUnit
  const lines = passenger.modelLines?.map((line, at) => ({ line, alive: passenger.lines?.[at]?.alive ?? line.models }))
  const rides = (line: { model?: string }) => line.model !== undefined && Boolean(own?.models.includes(line.model))
  if (!own || !lines?.some(({ line }) => rides(line))) return [passenger]
  const part = (kept: typeof lines) => ({
    alive: kept.reduce((total, { alive }) => total + alive, 0),
    modelLines: kept.map(({ line }) => line),
    lines: kept.map(({ alive }) => ({ alive })),
  })
  const rest = part(lines.filter(({ line }) => !rides(line)))
  const riders = part(lines.filter(({ line }) => rides(line)))
  // A part with no model standing is no passenger, so it counts as no unit.
  const aboard: Passenger[] = [
    ...(rest.alive > 0 ? [{ ...passenger, ...rest, keywords: own.keywords }] : []),
    ...(riders.alive > 0
      ? [
          {
            name: passenger.name,
            ...riders,
            ...(passenger.keywords ? { keywords: passenger.keywords } : {}),
            ...(passenger.wounds === undefined ? {} : { wounds: passenger.wounds }),
            ridesAs: own.keywords,
            ...(own.space ? { space: own.space } : {}),
            // With the rest gone they are the unit a leader is attached to.
            ...(passenger.key ? (rest.alive > 0 ? { attachedTo: passenger.key } : { key: passenger.key }) : {}),
          },
        ]
      : []),
  ]
  return aboard.length ? aboard : [passenger]
}

export function transportLoadOf(transport: Carrier | undefined, passengers: readonly Aboard[]): TransportLoad | Refusal {
  const rule = transportRule(
    transport?.transportCapacity ?? printedTransport(transport?.transportRule),
    transport && equipmentOf(transport),
  )
  if (!rule) return refuse('transport-capacity-unknown', 'this transport has no known model capacity')
  const keywords = (transport?.keywords ?? []).map(withoutFactionPrefix)
  return transportLoad(
    rule,
    passengers.flatMap((passenger) => {
      const bodyguard = passenger.embarksWithBodyguard && passengers.find((candidate) => candidate.key === passenger.attachedTo)
      const ridesAs = bodyguard && ridingKeywords(bodyguard)
      if (ridesAs) return [{ ...passenger, ridesAs, ...(passenger.embarkedSpace ? { space: passenger.embarkedSpace } : {}) }]
      const byKeyword = passenger.embarksAs?.find(({ within }) => within.some((selector) => matchesKeywordSelector(selector, keywords)))
      if (!byKeyword) return withOwnRiders(passenger)
      return [
        {
          ...passenger,
          keywords: [...(passenger.keywords ?? []), ...byKeyword.as],
          ...(byKeyword.space === undefined ? {} : { space: byKeyword.space }),
        },
      ]
    }),
  )
}

/** Null when the transport's capacity is unknown. */
export function transportAboard(transport: Carrier | undefined, passengers: readonly Aboard[]): string | null {
  const load = transportLoadOf(transport, passengers)
  if (!Array.isArray(load)) return null
  if (load.length === 1) return `${load[0]!.used}/${load[0]!.capacity} ${countedIn(load[0]!)}`
  if (load.some((pool) => pool.units))
    return load.map((pool) => `${pool.used}/${pool.capacity} ${pool.carries} ${countedIn(pool)}`).join(', ')
  return `${load.map((pool) => `${pool.used}/${pool.capacity} ${pool.carries}`).join(', ')} models`
}

const loadRefusal = (load: TransportLoad | Refusal): Refusal | null => (Array.isArray(load) ? null : load)

/** Why its transport has no room for it standing as `next`, with models back that it had lost. */
export function embarkedCapacityError(
  units: readonly UnitState[],
  unit: UnitState,
  next: Pick<UnitState, 'alive' | 'lines'>,
): Refusal | null {
  if (!unit.embarkedIn || next.alive <= unit.alive) return null
  const transport = units.find((candidate) => candidate.key === unit.embarkedIn)
  const aboard = units.filter((candidate) => candidate.embarkedIn === unit.embarkedIn)
  return loadRefusal(
    transportLoadOf(
      transport,
      aboard.map((candidate) => (candidate === unit ? { ...unit, alive: next.alive, lines: next.lines } : candidate)),
    ),
  )
}

export const canTransport = (unit: Pick<UnitState, 'transport' | 'group'>): boolean => unit.transport === true || unit.group === 'transport'

export function strategicReserveSideTotals(
  armies: readonly { units: readonly ReserveUnit[]; roster: ReserveRoster }[],
): { points: number; limit: number } | null {
  const limits = armies.map((army) => army.roster?.built?.strategicReserveLimit)
  if (limits.some((limit) => limit === undefined)) return null
  return {
    points: armies.reduce((total, army) => total + strategicReservePoints(army.units), 0),
    limit: limits.reduce<number>((total, limit) => total + (limit ?? 0), 0),
  }
}

type FormationArmy = { side: number; units: readonly UnitState[]; roster: ReserveRoster }
type ReserveRoster = { built?: { strategicReserveLimit?: number } | null } | null
type FormationTable = Pick<BattleState, 'status' | 'firstPlayerId'> & { players: readonly FormationArmy[] }

/** `validate` refuses `set-unit-formation` with this, and the setup screen disables with it. */
export function unitFormationRefusal(
  state: FormationTable,
  player: FormationArmy,
  command: Pick<Extract<Command, { kind: 'set-unit-formation' }>, 'unitKey' | 'formation' | 'transportKey' | 'redeploys'>,
): Refusal | null {
  const attached = attachedUnits(player.units, command.unitKey)
  const split = state.status === 'setup' ? splitMoveRefusal(player.units, attached, command.formation, command.transportKey) : null
  if (split) return split
  if (command.formation === 'embarked') {
    if (!command.transportKey) return refuse('invalid-transport', 'choose a transport for the embarked unit')
    const transport = player.units.find((unit) => unit.key === command.transportKey)
    if (!transport || !canTransport(transport) || transport.attachedTo || transport.destroyed || transport.formation === 'embarked')
      return refuse('invalid-transport', 'choose a transport in this army')
    if (attached.some((unit) => unit.key === transport.key || canTransport(unit)))
      return refuse('invalid-transport', 'a transport cannot embark in another transport')
    if (attached.some((unit) => unit.destroyed)) return refuse('invalid-transport', 'a destroyed unit cannot embark')
    const moving = new Set(attached.map((unit) => unit.key))
    const aboard = player.units.filter((unit) => unit.embarkedIn === transport.key && !moving.has(unit.key))
    const refusal = loadRefusal(transportLoadOf(transport, [...aboard, ...attached]))
    if (refusal) return refusal
  } else if (command.transportKey) {
    return refuse('invalid-transport', 'only an embarked unit can name a transport')
  }
  // Asked of the whole attached unit, because a deployment ability needs every model in it.
  if (
    !['battlefield', 'strategic-reserves', 'embarked'].includes(command.formation) &&
    !attached.every((unit) => unit.formationOptions?.includes(command.formation))
  ) {
    return refuse('formation-unsupported', 'the roster data does not support that formation')
  }
  if (state.status !== 'setup') return null
  return movedReserveError(
    state,
    player,
    attached,
    command.formation,
    redeploysToReserves(state, attached, command.formation, command.redeploys),
    command.transportKey,
  )
}

/**
 * Redeploys come once both armies are down. After the first-turn roll, sending a unit deployed at the roll to reserves can be nothing
 * else; before it the player says so (`asked`), as the same move then is declaring it in reserves.
 */
export function redeploysToReserves(
  state: Pick<BattleState, 'status' | 'firstPlayerId'>,
  attached: readonly UnitState[],
  formation: UnitFormation,
  asked = false,
) {
  return (
    state.status === 'setup' &&
    formation === 'strategic-reserves' &&
    attached.every((unit) => unit.formation === 'battlefield' && (state.firstPlayerId ? unit.deployedAtRollOff : asked))
  )
}

export function movedReserveError(
  state: FormationTable,
  player: FormationArmy,
  attached: readonly UnitState[],
  formation: UnitFormation,
  redeployed = false,
  transportKey?: string,
): Refusal | null {
  // Redeploy abilities can explicitly send a deployed unit into Strategic Reserves after formations were declared.
  if (
    formation === 'strategic-reserves' &&
    !redeployed &&
    !redeploysToReserves(state, attached, formation) &&
    attached.some((unit) => unit.startingReservesExcluded)
  )
    return refuse('starting-reserves-excluded', 'this unit cannot start in Strategic Reserves')
  const keys = new Set(attached.map((unit) => unit.key))
  const changed = player.units.map((unit) =>
    keys.has(unit.key) ? movedUnit(player.units, unit, formation, redeployed, transportKey) : unit,
  )
  return strategicReserveSideError(state, player, changed)
}

export function strategicReserveSideError(state: FormationTable, player: FormationArmy, changed?: readonly ReserveUnit[]): Refusal | null {
  const armies = sidePlayers(state, player.side)
  const totals = strategicReserveSideTotals(armies)
  if (!totals) return null
  const points = changed ? totals.points - strategicReservePoints(player.units) + strategicReservePoints(changed) : totals.points
  // Old logs may already be over the limit, so a change that reduces their total must stay legal.
  if (changed && points <= totals.points) return null
  return points > totals.limit
    ? refuse(
        'reserves-over-limit',
        armies.length > 1 ? `over this side's ${totals.limit} pt reserve limit` : `over the ${totals.limit} pt reserve limit`,
      )
    : null
}

/** The unit moved, a redeployed transport with who is aboard it. */
export function movedUnit(
  units: readonly UnitState[],
  unit: UnitState,
  formation: UnitFormation,
  redeployed: boolean,
  transportKey?: string,
) {
  const moved = changedFormation(unit, formation, redeployed, transportKey)
  const aboard = redeployed ? units.filter((passenger) => passenger.embarkedIn === unit.key) : []
  return aboard.length ? { ...moved, redeployedWith: aboard.map((passenger) => passenger.key) } : moved
}

export function changedFormation(unit: UnitState, formation: UnitFormation, redeployed = false, transportKey?: string): UnitState {
  const remainsInReserves = startsInStrategicReserves(unit.formation) && startsInStrategicReserves(formation)
  return {
    ...unit,
    formation,
    embarkedIn: formation === 'embarked' ? transportKey : undefined,
    startingEmbarkRefused: undefined,
    deployed: formation === 'battlefield',
    postDeploymentReserve: startsInStrategicReserves(formation) && (redeployed || (remainsInReserves && unit.postDeploymentReserve)),
    redeployedWith: remainsInReserves ? unit.redeployedWith : undefined,
  }
}

export const fieldedUnits = (submitted: readonly SubmittedUnit[]): UnitState[] =>
  submitted.map((unit) =>
    Object.assign(
      {
        destroyed: false,
        deployed: true,
        formation: 'battlefield' as const,
        alive: unit.models,
        damage: 0,
        ...(unit.modelLines ? { lines: unit.modelLines.map((line) => ({ alive: line.models, damage: 0 })) } : {}),
      },
      unit,
    ),
  )

/** Only older logs start a unit embarked by themselves; each is judged again, in list order, as the table's rules may have moved on. */
export function startingEmbarks(fielded: readonly UnitState[]): UnitState[] {
  // Most lists start nobody embarked, and every fold asks this of each army it fields.
  if (!fielded.some((unit) => unit.startsEmbarkedIn)) return [...fielded]
  const units = fielded.map((unit) => ({ ...unit }))
  const table = settingUp(units)
  for (const { host } of attachedUnitList(units)) {
    const transportKey = host.startsEmbarkedIn
    if (!transportKey) continue
    const refusal = unitFormationRefusal(table, table.players[0]!, { unitKey: host.key, formation: 'embarked', transportKey })
    if (refusal) host.startingEmbarkRefused = refusal.message
    else for (const unit of attachedUnits(units, host.key)) Object.assign(unit, changedFormation(unit, 'embarked', false, transportKey))
  }
  return units
}

/** Without a limit, as for an older list, reserves are not judged. */
const settingUp = (units: readonly UnitState[], limit?: number): FormationTable => ({
  status: 'setup',
  firstPlayerId: null,
  players: [{ side: 0, units, roster: limit === undefined ? null : { built: { strategicReserveLimit: limit } } }],
})

/** One unit's place in a `use-starting-plan`; units attached to it go with it. */
export type Placement = { unitKey: string } & PlannedStart

/** The army with an attached unit started elsewhere, on a table holding it. */
export function withPlacement(state: FormationTable, player: FormationArmy, { unitKey, formation, transportKey }: Placement) {
  const moving = new Set(attachedUnits(player.units, unitKey).map((unit) => unit.key))
  const units = player.units.map((unit) => (moving.has(unit.key) ? changedFormation(unit, formation, false, transportKey) : unit))
  const army = { ...player, units }
  return { state: { ...state, players: state.players.map((each) => (each === player ? army : each)) }, player: army }
}

/**
 * What using the starting plan would place: each planned unit in list order, judged against the army with those before it placed. The half
 * of a split unit in the transport that split it stays there, and a unit that redeploys waits on the battlefield for that step. `last` names units judged after the rest, so an edit that overfills a
 * transport refuses the unit it changed.
 */
export function plannedPlacements(state: FormationTable, player: FormationArmy, last: readonly string[] = []) {
  const placements: Placement[] = []
  const refused: { unitKey: string; start: PlannedStart; refusal: Refusal }[] = []
  let now = { state, player }
  const waits = ({ host, joined }: { host: UnitState; joined: readonly UnitState[] }) =>
    [host, ...joined].some((unit) => last.includes(unit.key))
  const planned = attachedUnitList(player.units).filter(
    ({ host }) => host.plannedStart && !host.plannedStart.redeploys && !isFirstHalf(host),
  )
  for (const { host } of [...planned.filter((unit) => !waits(unit)), ...planned.filter(waits)]) {
    const start = host.plannedStart!
    if (host.formation === start.formation && host.embarkedIn === start.transportKey) continue
    const placement = { unitKey: host.key, ...start }
    const refusal = unitFormationRefusal(now.state, now.player, placement)
    if (refusal) refused.push({ unitKey: host.key, start, refusal })
    else {
      placements.push(placement)
      now = withPlacement(now.state, now.player, placement)
    }
  }
  return { placements, refused, units: now.player.units }
}

/** `plannedPlacements` of a list no battle holds yet. */
export function plannedList(units: readonly UnitState[], limit?: number, last?: readonly string[]) {
  const table = settingUp(units, limit)
  return plannedPlacements(table, table.players[0]!, last)
}

/** Judges one unit's starts beside the rest of the list's plan, which is placed once however many are asked about. */
export function plannedStartRefusals(units: readonly UnitState[], unitKey: string, limit?: number) {
  const moving = new Set(attachedUnits(units, unitKey).map((unit) => unit.key))
  const others = units.map((unit) => (moving.has(unit.key) ? { ...unit, plannedStart: undefined } : unit))
  // Placed whatever the limit says, so a plan already over it counts in full against this unit.
  const table = settingUp(plannedList(others).units, limit)
  return (start: PlannedStart): Refusal | null => unitFormationRefusal(table, table.players[0]!, { unitKey, ...start })
}

export function disembarkPassengers(units: UnitState[], transport: UnitState): void {
  if (!transport.destroyed || !canTransport(transport)) return
  for (const passenger of units.filter((unit) => unit.embarkedIn === transport.key)) {
    Object.assign(passenger, changedFormation(passenger, 'battlefield'))
  }
}

type CasualtyCommand = Extract<Command, { kind: 'set-unit' | 'wound-unit' | 'damage-unit' }>
type Standing = { alive: number; damage: number }

/**
 * Damage lands on one model until it is gone, so what is left is one number of wounds; when a model leaves or returns, nothing is still
 * wounded.
 */
function standingAfter(standing: Standing, command: Extract<CasualtyCommand, { delta: number }>, wounds: number | undefined): Standing {
  if (command.kind === 'wound-unit') return { alive: standing.alive + command.delta, damage: 0 }
  if (!wounds) return standing
  const remaining = standing.alive * wounds - standing.damage + command.delta
  const alive = Math.ceil(remaining / wounds)
  return { alive, damage: alive * wounds - remaining }
}

const lineWounds = (unit: Pick<UnitState, 'modelLines' | 'wounds'>, line: number) => unit.modelLines?.[line]?.wounds ?? unit.wounds

/** Read by both the fold and the roster's pending presses. */
export function casualtyOutcome(unit: UnitState, command: CasualtyCommand): Pick<UnitState, 'alive' | 'damage' | 'destroyed' | 'lines'> {
  // A unit brought back is whole again, and one that is gone has nothing left to carry a wound.
  if (command.kind === 'set-unit')
    return {
      destroyed: command.destroyed,
      alive: command.destroyed ? 0 : unit.models,
      damage: 0,
      ...(unit.modelLines ? { lines: unit.modelLines.map((line) => ({ alive: command.destroyed ? 0 : line.models, damage: 0 })) } : {}),
    }
  const at = command.line
  if (at === undefined || !unit.lines) {
    // Losing the last model is losing the unit.
    const { alive, damage } = standingAfter(unit, command, unit.wounds)
    return { alive, damage, destroyed: alive === 0 }
  }
  const lines = unit.lines.map((line, index) => (index === at ? standingAfter(line, command, lineWounds(unit, at)) : line))
  const alive = lines.reduce((total, line) => total + line.alive, 0)
  return { lines, alive, damage: lines.reduce((total, line) => total + line.damage, 0), destroyed: alive === 0 }
}

/** A unit split into model lines names the line every time. */
export function casualtyRefusal(units: readonly UnitState[], command: Extract<CasualtyCommand, { delta: number }>): Refusal | null {
  const unit = units.find((candidate) => candidate.key === command.unitKey)
  if (!unit) return refuse('unknown-unit', 'that is not one of your units')
  const noun = command.kind === 'wound-unit' ? 'models' : 'wounds'
  if (!Number.isInteger(command.delta) || command.delta === 0) return refuse('invalid-amount', `${noun} come off in whole numbers`)
  if (unit.lines && command.line === undefined) return refuse('unnamed-model', 'say which of the unit’s models this is')
  const line = command.line === undefined ? undefined : unit.modelLines?.[command.line]
  if (command.line !== undefined && !line) return refuse('unknown-model', 'that is not one of the unit’s models')
  const standing = (line && unit.lines?.[command.line!]) || unit
  const models = line?.models ?? unit.models
  if (command.kind === 'wound-unit') {
    if (standing.alive + command.delta < 0) return refuse('out-of-range', 'there are not that many models left')
    if (standing.alive + command.delta > models) return refuse('out-of-range', 'that is more models than the unit has')
  } else {
    // A unit whose models do not share a wounds characteristic has no single number to count against.
    const wounds = command.line === undefined ? unit.wounds : lineWounds(unit, command.line)
    if (!wounds) return refuse('wounds-unknown', 'the datasheet does not give this unit a single wounds characteristic')
    const left = standing.alive * wounds - standing.damage
    if (left + command.delta < 0) return refuse('out-of-range', 'there are not that many wounds left')
    if (left + command.delta > models * wounds) return refuse('out-of-range', 'that is more wounds than the unit has')
  }
  return embarkedCapacityError(units, unit, casualtyOutcome(unit, command))
}

const holdsDeployment = (unit: UnitState, ability: GrantPick['ability']) =>
  ability === 'deep-strike' ? Boolean(unit.formationOptions?.includes(ability)) : Boolean(unit.prebattleRules?.includes(ability))

/** Never touches the arrays its roster froze. */
export function giveDeployment(unit: UnitState, ability: GrantPick['ability'], on: boolean) {
  if (ability === 'deep-strike')
    unit.formationOptions = on ? [...(unit.formationOptions ?? []), ability] : unit.formationOptions?.filter((option) => option !== ability)
  else unit.prebattleRules = on ? [...(unit.prebattleRules ?? []), ability] : unit.prebattleRules?.filter((rule) => rule !== ability)
}

export function grantDeployment(unit: UnitState, rule: string, ability: GrantPick['ability']) {
  const added = !holdsDeployment(unit, ability)
  if (added) giveDeployment(unit, ability, true)
  unit.picked = [...(unit.picked ?? []), { rule, ability, added }]
}

/**
 * The units on the table a reminder's rule can put into Strategic Reserves, each by the unit the ones attached to it move with; a
 * rule that names no units reaches any, as only its summary says which it allows.
 */
export function unitsToReserves<T extends UnitState>(units: readonly T[], reminder: Pick<RosterReminder, 'unit' | 'toReserves'>): T[] {
  if (!reminder.toReserves) return []
  const places = reminder.toReserves.units ?? (reminder.unit && [reminder.unit.index])
  return [...new Set(units.map((unit) => attachedHost(units, unit)))].filter((host) => {
    const standing = attachedUnits(units, host.key).filter((unit) => !unit.destroyed)
    return onTheTable(host) && standing.length > 0 && (!places || standing.some((unit) => places.includes(fieldedPlace(units, unit))))
  })
}

/**
 * Units may arrive from reserves from this battle round, and those that never did are destroyed as the last one ends; compaction refuses
 * a VS Data release whose arrival rule prints others.
 */
export const ARRIVAL_ROUNDS = { first: 2, last: 3 } as const

/** Each unit still standing where `there` says, by the one the units attached to it move with. */
const standingHosts = <T extends UnitState>(units: readonly T[], there: (host: T) => boolean): T[] =>
  [...new Set(units.map((unit) => attachedHost(units, unit)))].filter(
    (host) => there(host) && attachedUnits(units, host.key).some((unit) => !unit.destroyed),
  )

export const unitsInReserves = <T extends UnitState>(units: readonly T[]) =>
  standingHosts(units, (host) => startsInStrategicReserves(host.formation))
/** Those that may arrive as a Movement phase of this round starts: in round 1, only what a rule lets in or put there during the battle. */
export const unitsArriving = <T extends UnitState>(units: readonly T[], round: number) =>
  unitsInReserves(units).filter(
    (host) =>
      round >= ARRIVAL_ROUNDS.first ||
      host.repositioned ||
      attachedUnits(units, host.key).some((unit) => unit.arrivesEarly && !unit.destroyed),
  )
export const unitsOnTable = <T extends UnitState>(units: readonly T[]) => standingHosts(units, onTheTable)

/** A reserve arrival follows the standing holder of its rule into the unit it has joined. */
export function unitsFromReserves<T extends UnitState>(units: readonly T[], reminder: Pick<RosterReminder, 'unit' | 'fromReserves'>): T[] {
  if (!reminder.fromReserves) return []
  const places = reminder.fromReserves.units ?? (reminder.unit && [reminder.unit.index])
  return unitsInReserves(units).filter(
    (host) => !places || attachedUnits(units, host.key).some((unit) => !unit.destroyed && places.includes(fieldedPlace(units, unit))),
  )
}

/** The standing members of an attached unit share its keywords for a Stratagem that targets a unit. */
export function unitsMovedByStratagem<T extends UnitState>(
  units: readonly T[],
  { reserves, reserveTargets }: Pick<Stratagem, 'reserves' | 'reserveTargets'>,
): T[] {
  if (!reserves) return []
  const hosts = stratagemHosts(units, reserves)
  if (reserveTargets === undefined) return hosts // Frozen pools before target filters asked about all standing hosts.
  return hosts.filter((host) => {
    const keywords = standingKeywords(units, host.key)
    return reserveTargets.some((target) => combatTargetAdmits(target, keywords))
  })
}

const stratagemHosts = <T extends UnitState>(units: readonly T[], reserves: Stratagem['reserves']) =>
  reserves === 'to-reserves' ? unitsOnTable(units) : unitsInReserves(units)

const standingKeywords = <T extends UnitState>(units: readonly T[], key: string) =>
  attachedUnits(units, key).flatMap((unit) => (unit.destroyed ? [] : (unit.keywords ?? [])))

export function stratagemReservePicker<T extends UnitState>(
  army: readonly T[],
  stratagem: Pick<Stratagem, 'reserves' | 'reserveTargets'> & { reserveSelection?: ReserveSelection },
) {
  const units = unitsMovedByStratagem(army, stratagem)
  const { reserveSelection, reserves } = stratagem
  if (!reserveSelection || !reserves) return { units } // Older frozen pools only know the candidates.
  const moving = new Set(units.map(({ key }) => key))
  const candidates = stratagemHosts(army, reserves).map(({ key }) => ({
    key,
    moves: moving.has(key),
    keywords: standingKeywords(army, key),
  }))
  const allows = (picked: readonly string[], complete: boolean) => reserveSelectionAllows(reserveSelection, candidates, picked, complete)
  return { units: units.filter(({ key }) => allows([key], false)), allows }
}

import { reduceBattle, validate, type Command, type HeldWargear, type LoggedCommand } from './battle'
import { undrawnSecondaries } from './battleSecondaries'
import { commandArmy } from './battleSides'
import { planReader, rosterWithoutPlan } from './startingPlan'
import { rosterWithoutUnitNotes } from './unitNotes'
import { canonicalJson } from './text'
import type { PrintedTransport } from './transport'

type Players = { id: string; name: string; side: number; automated: boolean }[]

export function battleFoldArgs(seats: readonly { id: string; side: number; automated: boolean }[], log: readonly LoggedCommand[]) {
  return [
    seats.map((seat) => seat.id),
    log,
    seats.map((seat) => seat.side),
    seats.filter((seat) => seat.automated).map((seat) => seat.id),
  ] as const
}

export function visibleBattleLog(players: Players, log: readonly LoggedCommand[], viewerId: string): LoggedCommand[] {
  const state = localBattleState(players, log)
  return log.map((entry) => {
    if (entry.command.kind !== 'attach-roster') return entry
    // What the simulator froze of an army stays on the server, which answers it through the battle read.
    const { frozenCombat: _combat, ...roster } = entry.command.roster
    const army = commandArmy(state, entry.by, entry.command)
    const readsPlan = army !== undefined && planReader(state, army.id, entry.by, roster) === viewerId
    const planned = readsPlan ? roster : rosterWithoutPlan(roster)
    if (army?.id === viewerId) return { ...entry, command: { ...entry.command, roster: planned } }
    const command = structuredClone({ ...entry.command, roster: planned })
    delete command.roster.reminders
    delete command.roster.remindersEnabled
    command.roster = rosterWithoutUnitNotes(command.roster)
    return { ...entry, command }
  })
}

/**
 * Ignores what the service adds from its own reads (freezes, CP gains, pick limits, splits, carrier details, alerts) and each side's own waivers,
 * notes and starting plan, so a lost attach answer replays as the command it landed as while a list whose units, picks or points changed
 * still differs.
 */
export function sameLoggedCommand(logged: Command, replayed: Command) {
  return canonicalJson(withoutServiceFreeze(logged, replayed)) === canonicalJson(withoutServiceFreeze(asLogged(logged, replayed), logged))
}

/**
 * An older server strips optional attribution from a CP claim, Stratagem or pick, and that a unit redeploys. Match a newer
 * device's retry to the command that landed.
 */
function asLogged(logged: Command, replayed: Command): Command {
  if (logged.kind === 'adjust-cp' && replayed.kind === 'adjust-cp') {
    return {
      ...replayed,
      ...(logged.rule === undefined ? { rule: undefined } : {}),
      ...(logged.exemptClaim === undefined ? { exemptClaim: undefined } : {}),
    }
  }
  if (logged.kind === 'use-army-choice' && replayed.kind === 'use-army-choice')
    return {
      ...replayed,
      ...(logged.ruleRecord === undefined ? { ruleRecord: undefined } : {}),
      ...(logged.unitOptionId === undefined ? { unitOptionId: undefined } : {}),
    }
  if (logged.kind === 'use-stratagem' && replayed.kind === 'use-stratagem' && logged.ruleUse === undefined) {
    const { ruleUse: _rule, ...command } = replayed
    return command
  }
  if (logged.kind === 'set-unit-formation' && replayed.kind === 'set-unit-formation' && logged.redeploys === undefined)
    return { ...replayed, redeploys: undefined }
  return replayed
}

function withoutServiceFreeze(command: Command, other: Command) {
  if (command.kind !== 'attach-roster') return command
  const {
    frozenCombat: _combat,
    reminders: _reminders,
    remindersEnabled: _enabled,
    ...roster
  } = rosterWithoutPlan(rosterWithoutUnitNotes(command.roster))
  if (!roster.built) return { ...command, roster }
  // The service freezes CP gains from the picks (`withFrozenCpGains`), so they differ only where the releases freeze them differently.
  const {
    waivedRules: _waived,
    choiceLimits: _limits,
    eventCpGains: _events,
    claimCpGains: _claims,
    exemptCpGains: _exempt,
    ...built
  } = roster.built
  const units = built.units.map(
    ({
      splitsUnit: _splits,
      cpGains: _gains,
      stratagemRules: _stratagemRules,
      startingReservesExcluded: _excluded,
      transportAbility: _capacityRule,
      wounds: _wounds,
      ...unit
    }) => ({
      ...unit,
      ...(unit.wargear ? { wargear: unit.wargear.map(withoutGearRecords) } : {}),
      ...(unit.transportCapacity ? { transportCapacity: withoutCapacityRecords(unit.transportCapacity) } : {}),
      ...(unit.modelLines
        ? {
            modelLines: unit.modelLines.map(({ model: _model, loadout: _loadout, wounds: _lineWounds, ...line }) => ({
              ...line,
              wargear: line.wargear.map(withoutGearRecords),
            })),
          }
        : {}),
    }),
  )
  const otherDetachments = other.kind === 'attach-roster' ? other.roster.built?.detachments : undefined
  // A retry can cross a release that strips the purchased IDs. Compare IDs where both copies supply them.
  const detachments = built.detachments?.map(({ id, ...detail }, at) => ({
    ...detail,
    ...(id !== undefined && otherDetachments?.[at]?.id !== undefined ? { id } : {}),
  }))
  return { ...command, roster: { ...roster, built: { ...built, units, ...(detachments ? { detachments } : {}) } } }
}

/** The transport's printed capacity was already on older copies of the same fielding. */
function withoutCapacityRecords(read: PrintedTransport): PrintedTransport {
  const cap = ({ selectorTerms: _terms, ...rest }: NonNullable<PrintedTransport['main']['upTo']>[number]) => rest
  const pool = <T extends PrintedTransport['main']>({ selectorTerms: _terms, ...rest }: T) => ({
    ...rest,
    ...(rest.upTo ? { upTo: rest.upTo.map(cap) } : {}),
    ...(rest.byWounds ? { byWounds: rest.byWounds.map(cap) } : {}),
  })
  return {
    ...read,
    main: pool(read.main),
    instead: read.instead ? pool(read.instead) : null,
    ...(read.insteadWith ? { insteadWith: read.insteadWith.map(pool) } : {}),
    pools: read.pools.map(pool),
    conditions: read.conditions.map(({ equipment: _equipment, ...condition }) => pool(condition)),
    excluded: read.excluded.map(({ selectorTerms: _terms, exceptTerms: _exceptions, ...rest }) => rest),
    space: read.space.map(({ selectorTerms: _terms, ...rest }) => rest),
  }
}

const withoutGearRecords = ({ records: _records, ...piece }: HeldWargear) => piece

export function localBattleState(players: Players, log: readonly LoggedCommand[]) {
  return reduceBattle(...battleFoldArgs(players, log))
}

export function resolveLocalDraw(
  players: Players,
  log: readonly LoggedCommand[],
  viewerId: string,
  command: Command,
  randomIndex: (limit: number) => number,
): Command {
  if (command.kind !== 'draw-secondary' && command.kind !== 'draw-secondaries' && command.kind !== 'use-new-orders') return command
  if (command.kind === 'draw-secondaries' && command.selected) return command
  const state = localBattleState(players, log)
  const player = commandArmy(state, viewerId, command)
  if (!player?.secondaryDeck)
    throw new Error('This player’s private deck is unavailable on this device. Reconnect or continue on their device.')
  const available = undrawnSecondaries(player)
  if (!available.length) return command
  if (command.kind === 'draw-secondary' || command.kind === 'use-new-orders')
    return { ...command, secondary: available[randomIndex(available.length)]! }
  const secondaries = command.secondaries.slice(0, available.length).map(() => available.splice(randomIndex(available.length), 1)[0]!)
  return { ...command, secondaries }
}

export function appendLocalCommand(
  players: Players,
  log: readonly LoggedCommand[],
  viewerId: string,
  command: Command,
  at: number,
): LoggedCommand[] {
  const state = localBattleState(players, log)
  const refusal = validate(state, viewerId, command)
  if (refusal) throw new Error(refusal)
  return [...log, { seq: state.seq + 1, by: viewerId, command, at: Math.max(at, log.at(-1)?.at ?? 0) }]
}

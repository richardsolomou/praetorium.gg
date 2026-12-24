import {
  type AttackerPhases,
  rosterSourceFromKey,
  rosterSourceKey,
  type SimulatorRosterSource,
  type SimulatorSide,
  type SimulatorState,
} from '../../../contracts/simulatorState'
import type { RosterOwner } from './rosterOwners'
import { unitPick } from './battleUnits'
import type { CombatRoster } from './useCombatant'

/**
 * A roster a side can field: one a link can name, or one only this simulator holds, such as the roster editor's
 * unsaved draft. A held roster is never written into a link.
 */
export type SessionRosterSource = SimulatorRosterSource | { local: string }
/** `unitIndex` is the unit's place in a battle's army where it isn't its pick's, as a split unit's second half; no link carries it. */
export type SessionSide = Omit<SimulatorSide, 'roster'> & { roster?: SessionRosterSource & { pickIndex: number; unitIndex?: number } }
/** Another unit attacking the target, its side null until the player picks it. */
export type OtherAttacker = { side: SessionSide | null; phases: AttackerPhases }
export type SessionState = Omit<SimulatorState, 'sides' | 'others'> & {
  sides: [SessionSide | null, SessionSide | null]
  others?: OtherAttacker[]
}

export const localRosterKey = (name: string) => JSON.stringify(['local', name])

export function sessionSourceKey(source: SessionRosterSource) {
  return 'local' in source ? localRosterKey(source.local) : rosterSourceKey(source)
}

export function sessionSourceFromKey(key: string): SessionRosterSource {
  if (key.startsWith('["local"')) return { local: (JSON.parse(key) as string[])[1]! }
  return rosterSourceFromKey(key)
}

/** The state as a link can carry it, or null while a side fields a roster only this simulator holds. */
export function linkableState({ others, ...state }: SessionState): SimulatorState | null {
  const chosen = (others ?? []).filter((other) => other.side)
  if ([...state.sides, ...chosen.map(({ side }) => side)].some((side) => side?.roster && 'local' in side.roster)) return null
  return {
    ...state,
    sides: state.sides.map(linkedSide),
    ...(chosen.length ? { others: chosen.map((other) => ({ ...other, side: linkedSide(other.side) })) } : {}),
  } as SimulatorState
}

function linkedSide(side: SessionSide | null): SessionSide | null {
  if (side?.roster?.unitIndex === undefined) return side
  const { unitIndex: _unit, ...roster } = side.roster
  return { ...side, roster }
}

/**
 * The rosters the place a simulator opens from adds to every picker, listed first under its own heading: the roster
 * being edited, a battle's armies, or a sealed event's revealed lists. A roster given here is fielded as given, such as
 * a battle army with its losses; one without is opened by its key like any other.
 */
export type SimulatorContext = {
  group: string
  rosters: readonly { key: string; label: string; catalogueId?: string; owners?: readonly RosterOwner[]; roster?: CombatRoster }[]
  /** Keys of held rosters that are gone, such as a battle army with no unit left standing: never opened by key instead. */
  gone?: readonly string[]
}

/** One of a roster's units as a side, fielded with the roster's detachments and gear. */
export function rosterUnitSide(roster: CombatRoster, key: string, unitIndex: number): SessionSide | null {
  const pickIndex = unitPick(roster, unitIndex)
  const chosen = roster.picks[pickIndex]
  if (!chosen) return null
  const { attachedTo: _attachedTo, note: _note, ...pick } = chosen
  return {
    catalogueId: roster.catalogueId,
    pick,
    rules: {},
    roster: { ...sessionSourceFromKey(key), pickIndex, ...(unitIndex === pickIndex ? {} : { unitIndex }) },
  }
}

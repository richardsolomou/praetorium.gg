/** Saved picks are rebuilt and repriced against the current rules version's VS Data. */

import type { CustomUnit } from './customUnits'
import type { FrozenPick } from './frozenPicks'
import type { UnitChoice, UnitToggle } from './unitChoices'
import type { ReserveStart } from './startingPlan'
import type { UnitSize } from './unitShape'
import { type VsBuiltUnit, vsBuiltUnit } from './vsDataBuild'
import type { VsDataDefinitions } from './vsDataConstruction'

export const ROSTER_PICKS_MAX = 100

export type RosterPick = {
  entryId: string
  /** Absent for the primary force. */
  catalogueId?: string
  models?: number
  choices?: Record<string, string>
  /**
   * For groups that hold more than one option, as eight gauss blasters and two tesla carbines, which a single chosen id
   * cannot say.
   */
  spreads?: Record<string, Record<string, number>>
  /** Keyed by catalogue path, as Warlord. */
  toggles?: Record<string, number>
  /** A position in the saved pick list. */
  attachedTo?: number
  /** A position in the saved pick list; kept on the unit a character joined, never on the character. */
  embarkedIn?: number
  /** Where it starts off the table, never beside `embarkedIn` and kept on the same unit; both are its player's own (`picksWithoutPlan`). */
  startsIn?: ReserveStart
  /** Beside `startsIn: 'strategic-reserves'` alone; read it through `plansRedeploy`. */
  redeploys?: true
  /** Shown beside the datasheet name rather than replacing it. */
  nickname?: string
  /** Private to the owner; see `withoutUnitNotes`. */
  note?: string
  /** Public, as a nickname is; read it through `isCustomPick`. */
  custom?: CustomUnit
  /** Saved before a choice started on the option its card prints: a choice it never made stays on the cheapest, as it was. */
  floor?: true
  /**
   * The unit as VS Data's definitions field it, read in place of `models`, `choices`, `spreads` and `toggles`; its VS Data
   * unit is the one `entryId` names through `catalogue/legacy-ids/units.json`.
   */
  vs?: VsPick
  /**
   * Attached by the server on a read for a pick saved before VS Data, and saved as `vs` once the player edits it; never
   * stored itself, as the pick schema drops it.
   */
  translatedVs?: VsPick
  /**
   * The version a pick's `vs` was saved in before its list was converted or copied, which a reader falls back to when the
   * list's own no longer holds the pick.
   */
  rulesVersion?: string
  /** For a pick VS Data can't take over: what a reader shows and prices once it can't build it (`servedFrozenPick`). */
  frozen?: FrozenPick
}

/**
 * `VsRosterUnit` without the unit, which the datasheet names, or its size, which its models give; a unit holds one
 * Enhancement at most, an upgrade counting as one, as the core rules say.
 */
export type VsPick = {
  models: Record<string, number>
  options: Record<string, Record<string, number>>
  enhancement?: string
  allegiance?: string
  warlord?: string
  /**
   * Where a translation guessed an item's carrier, for the player to check: `item` is the option choice's VS Data ID
   * (perhaps a bundle) and `kind` the carrying model's; changing the unit's wargear or size drops it.
   */
  carrierGuessed?: { item: string; kind: string }
}

export type BuiltUnit = {
  size: UnitSize
  choices: UnitChoice[]
  toggles: UnitToggle[]
  vs: VsBuiltUnit
}

/** Its choices and toggles are VS Data's, which the builder fills in (`buildPick`). */
export function buildVsUnit(
  pick: RosterPick & { vs: VsPick },
  vs: { definitions: VsDataDefinitions; unit: string; army?: string },
): BuiltUnit {
  const built = vsBuiltUnit(vs.definitions, vs.unit, pick.vs, vs.army)
  return { size: { ...built.size, path: [] }, choices: [], toggles: [], vs: built }
}

/**
 * A pick's place by the entry ID it stands in under (`rosterSelectionOf`), or a bought Detachment's option under its
 * wrapper (`rosterDetachments`).
 */
export type Selection = { id: string; count?: number; selections?: readonly Selection[] }

export type EvaluationError = {
  entryId: string
  entryName: string
  message: string
  limit?: { max: number; measured: number }
}

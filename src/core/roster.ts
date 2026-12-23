/** Saved picks are rebuilt and repriced against the current rules version's VS Data. */

import type { CustomUnit } from './customUnits'
import type { FrozenPick } from './frozenPicks'
import type { UnitChoice, UnitToggle } from './unitChoices'
import type { UnitSize } from './unitShape'
import { type VsBuiltUnit, vsBuiltUnit } from './vsDataBuild'
import type { VsDataDefinitions } from './vsDataConstruction'

export const ROSTER_PICKS_MAX = 100

/**
 * What a player picked, in the form a saved list keeps.
 */
export type RosterPick = {
  entryId: string
  /** The catalogue that owns an allied unit; absent for the primary force. */
  catalogueId?: string
  models?: number
  choices?: Record<string, string>
  /**
   * How many of each option a group holds, for groups that hold more than one.
   *
   * "Eight keep the gauss blaster, two take tesla carbines" is a squad splitting
   * one group between two options, which a single chosen id cannot say.
   */
  spreads?: Record<string, Record<string, number>>
  /** Optional single entries such as Warlord, keyed by their catalogue path. */
  toggles?: Record<string, number>
  /** The position of the unit this one joins in the saved pick list. */
  attachedTo?: number
  /** The position of the transport this unit starts the battle in; kept on the unit a character joined, never on the character. */
  embarkedIn?: number
  /** The player's name for this unit, shown beside the datasheet name rather than replacing it. */
  nickname?: string
  /** The owner's private preparation note; see `withoutUnitNotes`. */
  note?: string
  /** The player's customisation of the unit, public as a nickname is; read it through `isCustomPick`. */
  custom?: CustomUnit
  /** Saved before a choice started on the option its card prints: a choice it never made stays on the cheapest, as it was. */
  floor?: true
  /**
   * The unit as VS Data's definitions field it, for a datasheet VS Data defines exactly: its model counts, its taken
   * selections, and its Enhancement, allegiance and Warlord model by VS Data ID, read against the VS Data unit `entryId`
   * names through `catalogue/legacy-ids/units.json`. A pick with it reads `models`, `choices`, `spreads` and `toggles` from
   * it instead, and keeps every other field.
   */
  vs?: VsPick
  /**
   * The frozen translation of a pick saved before VS Data, as the server attached it on a read: the builder prices, shows
   * and edits the pick from it until the player edits the pick, which saves it as `vs`. It is never stored (the pick
   * schema drops it), so every save, comparison and battle reads the pick as it is stored.
   */
  translatedVs?: VsPick
  /**
   * The retained rules version a pick's `vs` was saved in, where its list was later converted or copied into another:
   * the version a reader falls back to when the list's own no longer holds the pick.
   */
  rulesVersion?: string
  /**
   * The pick as the BSData catalogue last built it, for one VS Data can't take over: what a reader shows and prices once
   * it can no longer build the pick (`servedFrozenPick`, `src/core/frozenPicks.ts`). Only `scripts/freezeSavedPicks.ts`
   * writes it.
   */
  frozen?: FrozenPick
}

/**
 * VS Data's saved roster unit (`VsRosterUnit`) without the unit, which the pick's datasheet names, or its size, which its
 * models give. A unit holds one Enhancement at most, an upgrade counting as one, as the core rules say.
 */
export type VsPick = {
  models: Record<string, number>
  options: Record<string, Record<string, number>>
  enhancement?: string
  allegiance?: string
  warlord?: string
  /**
   * Where a translation placed an item the saved pick named no carrier for, for the player to check: `item` is the chosen
   * option choice's VS Data ID, which may be a bundle holding the item, and `kind` the model ID of the kind carrying it.
   * Changing the unit's wargear or size drops it.
   */
  carrierGuessed?: { item: string; kind: string }
}

/** A built pick: VS Data's unit, which its size, models, wargear and points are read from, with what the player may edit. */
export type BuiltUnit = {
  size: UnitSize
  choices: UnitChoice[]
  toggles: UnitToggle[]
  vs: VsBuiltUnit
}

/** A VS pick built from VS Data's unit; its choices and toggles are VS Data's, which the builder fills in (`buildPick`). */
export function buildVsUnit(
  pick: RosterPick & { vs: VsPick },
  vs: { definitions: VsDataDefinitions; unit: string; army?: string },
): BuiltUnit {
  const built = vsBuiltUnit(vs.definitions, vs.unit, pick.vs, vs.army)
  return { size: { ...built.size, path: [] }, choices: [], toggles: [], vs: built }
}

/**
 * A place in a roster: a pick's, by the entry ID it stands in under (`rosterSelectionOf`), where readers find its VS Data
 * unit, or a bought Detachment's, its option held under its wrapper (`rosterDetachments`).
 */
export type Selection = { id: string; count?: number; selections?: readonly Selection[] }

/** A rule a list breaks, as its price reports it. */
export type EvaluationError = {
  entryId: string
  entryName: string
  message: string
  /** The broken maximum, when the error is one. */
  limit?: { max: number; measured: number }
}

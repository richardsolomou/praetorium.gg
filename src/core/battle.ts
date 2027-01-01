/**
 * State is only ever folded from the append-only command log, so server and clients derive the same battle, and `validate` is the one
 * authority on who may do what.
 */

import type { NonMatchedPlayKind } from './name'
import { attachedHost, attachedUnits } from './attachedUnits'
import { refuse, sameSide, sidePlayers } from './battlePrimitives'
import { isGuestSeat, isPracticeSeat } from './newBattle'
import { finalAwardTotal, type MissionAward } from './scoring'
import type { UnitGroup } from './unitGroups'
import type { RosterPick } from './roster'
import type { RosterReminder } from './reminders'
import type { PrintedTransport } from './transport'
import type { ScoutsTransport } from './scoutsTransport'
import type { CatalogueEdition } from './catalogueEdition'
import type { FrozenArmyRules, FrozenCombat } from './commands'
import { planReader, type PlannedStart } from './startingPlan'
import type { ChoiceBlock, FrozenChoiceLimit } from './armyChoiceLimits'
import type { MissionSelection, MissionSelectionKind } from './missionSelections'
import {
  applyMissionSelection,
  beaconLost,
  missionSelectionRefusal,
  recordBeaconDestruction,
  type SavedMissionSelection,
} from './missionSelections'
import { PHASES, type Phase, BATTLE_ROUNDS } from './battlePhases'
import { PLAYERS_PER_BATTLE, battleCapacity, missionsOpen, setupOpen } from './battleSeats'
import {
  DETACHMENTS_MAX,
  ROSTER_NAME_MAX_LENGTH,
  isGameSize,
  isKotcLimit,
  validArmyPoints,
  ARMY_POINTS_ERROR,
  type FormatRuleId,
  detachmentPointsError,
  fitsBattleSize,
  rosterBattleFormat,
  allowsFactionOnly,
  isFactionOnlyArmy,
  rosterlessDuel,
} from './battleFormat'
import {
  type UnitFormation,
  onTheTable,
  embarkedCapacityError,
  unitFormationRefusal,
  redeploysToReserves,
  movedReserveError,
  strategicReserveSideError,
  changedFormation,
  fieldedUnits,
  startingEmbarks,
  disembarkPassengers,
  casualtyOutcome,
  casualtyRefusal,
  splitMoveRefusal,
  giveDeployment,
  grantDeployment,
  type Placement,
  withPlacement,
} from './battleUnits'
import { sideDispositionChoices, sideWarlordChoices, sideCaptain, namesAnotherArmy, commandTarget, targetArmy } from './battleSides'
import {
  holdsSecondary,
  sideOwes,
  secondaryDrawTarget,
  undrawnSecondaries,
  activeTacticalSecondaries,
  scoringDue,
  atBattleEnd,
} from './battleSecondaries'
import { playedMoment, momentOrder, missedMomentRefusal, missedScoreRefusal } from './battleMoments'
import { flooredPicks } from './printedDefaults'
import {
  type CpGainCondition,
  type CpRule,
  type ExemptCpClaim,
  type FrozenClaimCpGain,
  type FrozenCpGain,
  type FrozenEventCpGain,
  type FrozenExemptCpGain,
  sameCpRule,
} from './abilityCp'
import { type SplitsUnit, type UnitSplit, unitsAfterSplit, unitSplitRefusal } from './unitSplit'
import {
  type Stratagem,
  type FrozenStratagemRule,
  type StratagemRuleUse,
  type StratagemTargetPick,
  isNewOrders,
  NEW_ORDERS,
  newOrdersRefusal,
  stratagemRefusal,
  stratagemPicksRefusal,
  stratagemRuleOf,
  applyStratagemUse,
} from './battleStratagems'
import {
  type BattlePrep,
  type DealtPrep,
  missingRosterRefusal,
  armiesRefusal,
  missionsIn,
  dealsRefusal,
  prepRefusal,
  dealMissions,
  applyPrep,
  repairPrep,
  canRepairPlayingPrep,
  validatePrep,
} from './battlePrep'
import {
  roundChoiceUses,
  applyArmyChoice,
  markOverLimit,
  choiceUsesFullRefusal,
  choiceCorrectionRefusal,
  choiceCompletionRefusal,
  missedChoiceRefusal,
  pickLimitRefusal,
  roundChoiceOptions,
  unitOptionRefusal,
} from './battleArmyChoices'
import {
  bonusCpRefusal,
  adjustCp,
  startMoments,
  sideInTurn,
  reachMoment,
  dueAbilityCpGains,
  eventAbilityCpGains,
  heldClaimCpGains,
  exemptAbilityCpGains,
} from './battleCp'

export { PHASES, type Phase, TURN_SCOPES, type TurnScope, type StratagemWindow, BATTLE_ROUNDS } from './battlePhases'
export { actingSeat, battleCapacity, missionsOpen, openPlaces, refereeSeat, setupOpen, stillFilling } from './battleSeats'
export {
  DETACHMENTS_MAX,
  DEFAULT_GAME_LIMIT,
  GAME_SIZES,
  listSizeChoices,
  listSizeLabel,
  isGameSize,
  type BattleSize,
  detachmentPointBudget,
  isKotcLimit,
  POINTS_BUDGET_MIN,
  POINTS_BUDGET_MAX,
  validArmyPoints,
  ARMY_POINTS_ERROR,
  allowsPointsBudget,
  pointsBudgetError,
  customPointsBudget,
  pointsBudgetOf,
  pointsLabel,
  ROSTER_NAME_MAX_LENGTH,
  pointsSize,
  battleSizeName,
  battleSizeTitle,
  battleSizeOptionLabel,
  battleSizeLabel,
  FORMAT_RULE_IDS,
  type FormatRuleId,
  type FormatRule,
  enforces,
  detachmentLimit,
  formatDatasheetLimit,
  kotcDatasheetRepeatable,
  formatRules,
  waivedFormatRules,
  kotcUnitExclusions,
  BORROWED_DISPOSITION_BUDGET,
  OPTIONAL_RULE_IDS,
  type OptionalRuleId,
  type OptionalRule,
  plays,
  optionalRules,
  pickedOptionalRules,
  borrowedDispositionError,
  detachmentPointsError,
  factionOnlyFormat,
  allowsFactionOnly,
  isFactionOnlyArmy,
  rosterlessDuel,
  fitsBattleSize,
  armyPointsFor,
  pointsSpent,
  withinArmyPoints,
  withinSharedArmyPoints,
  sharedSidePoints,
  teamArmyProblems,
  shortSides,
  rosterBattleFormat,
  battlePointsBudget,
  battleSizeText,
} from './battleFormat'
export {
  UNIT_FORMATIONS,
  type UnitFormation,
  strategicReserveLimit,
  strategicReservePoints,
  transportLabel,
  attachedUnitLabels,
  transportLoadOf,
  transportAboard,
  canTransport,
  strategicReserveSideTotals,
  unitFormationRefusal,
  fieldedUnits,
  startingEmbarks,
  type Placement,
  plannedPlacements,
  plannedList,
  plannedStartRefusals,
  casualtyOutcome,
  onTheTable,
  splitOriginKey,
  fieldedPlace,
  isFirstHalf,
  isSecondHalf,
} from './battleUnits'
export {
  sideDisposition,
  sideDispositionChoices,
  sideWarlord,
  sideWarlordChoices,
  sideCaptain,
  commandTarget,
  commandArmy,
  scoringTarget,
} from './battleSides'
export { sideOwes, secondaryDrawTarget, undrawnSecondaries, scoringDue, atBattleEnd } from './battleSecondaries'
export { mayRebase, rebasesOver } from './battleRebase'
export { missedMoments } from './battleMoments'

export const COMMAND_PHASE_CP = 1
/** The most CP one gain the rules exempt from the additional-gain limit may record (`adjust-cp` with `exempt`). */
export const MAX_EXEMPT_CP = 3

/** Sized for every detachment an army fields joined together, since a pool over the limit is refused outright. */
export const STRATAGEM_SOURCE_MAX_LENGTH = DETACHMENTS_MAX * (ROSTER_NAME_MAX_LENGTH + 3)
export const ROSTER_MAX_LENGTH = 20_000

export type PlayerId = string

/**
 * `text` is always present and is what an opponent reads; `built` is added for a list from catalogue data, with the revision it was
 * validated against.
 */
export type Roster = {
  name: string
  text: string
  id?: string
  lentBy?: { id: string; name: string }
  /** Player-authored prompts frozen with the army, hidden from the other side. */
  reminders?: RosterReminder[]
  remindersEnabled?: boolean
  built?: BuiltRoster
  /** What its rules version said, frozen once that version retired, which the battle reads instead of the catalogue. */
  frozenRules?: FrozenArmyRules
  /** What the simulator reads of the units as fielded, which only the server writes and reads. */
  frozenCombat?: FrozenCombat
  /** Set by the fold, never sent: it dates a list on a plain book ID to its rules version. */
  fieldedAt?: number
}

/** What the catalogue said about the list when it was attached. */
export type BuiltRoster = {
  catalogueId: string
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'>
  revision: string
  limit: number
  /** A custom points budget the list was priced against; absent means the battle size's own total. */
  pointsBudget?: number
  /** Frozen when reserve-limit facts are known; absent from older snapshots. */
  strategicReserveLimit?: number
  /** Named for display, since an opponent's device may have no catalogue loaded. */
  detachment: string | null
  detachments?: { name: string; points: number | null; id?: string }[]
  /** The Enhancement a Combat Patrol plays, which belongs to the whole patrol; absent from every other list. */
  patrolEnhancement?: string
  detachmentPointBudget?: number | null
  /** The chosen force disposition; the pair decides the mission. */
  disposition: string | null
  /**
   * Every Force Disposition the list's detachments offered, for a side of allies to choose its one card from; absent from older
   * snapshots.
   */
  dispositions?: string[]
  detachmentIds?: string[]
  /** The format restrictions the list was built without, so it prices as it did in the builder. */
  waivedRules?: FormatRuleId[]
  picks?: RosterPick[]
  /** Fielded by code that starts a choice on its printed default; picks fielded before keep their cheapest. */
  printedDefaults?: true
  /** The 1 CP its Detachments' rules gain each time an event happens; absent from older logs. */
  eventCpGains?: FrozenEventCpGain[]
  /** The 1 CP its units' and Detachments' rules gain on a roll, an event or a choice; absent from older logs. */
  claimCpGains?: FrozenClaimCpGain[]
  exemptCpGains?: FrozenExemptCpGain[]
  /** How the army picks its rules' options (`withFrozenChoiceLimits`); absent from older logs and for a rule nothing limits. */
  choiceLimits?: FrozenChoiceLimit[]
  /**
   * The Detachment a King of the Colosseum borrow takes its Force Disposition from; only in sealed lists, and absent from ones sealed
   * before the field.
   */
  borrowedDetachment?: string
  /** Kept though derived, since the log's commands name these keys and must never come to mean another unit. */
  units: SubmittedUnit[]
}

export const builtDetachments = (built: Pick<BuiltRoster, 'detachment' | 'detachments'> | undefined) =>
  built?.detachments ?? (built?.detachment ? [{ name: built.detachment, points: null }] : [])

export type SubmittedUnit = {
  key: string
  name: string
  /** The note reaches only its owner's view. */
  nickname?: string
  note?: string
  /** A custom unit, as `isCustomPick` read its pick on fielding. */
  custom?: true
  points: number
  models: number
  /** Absent from older logs and where the unit's models differ in wounds. */
  wounds?: number
  /**
   * The unit's models split by what they are and carry; absent for a unit of one kind and from older logs, which count the unit whole.
   */
  modelLines?: ModelLine[]
  /** Absent, with the fields below, from battles logged before snapshots had a full roster view. */
  entryId?: string
  group?: UnitGroup
  warlord?: boolean
  warlordEligible?: boolean
  /** As pricing read it, null for a matched-play datasheet; absent on a list frozen before the field. */
  nonMatchedPlay?: NonMatchedPlayKind | null
  wargear?: HeldWargear[]
  enhancements?: string[]
  upgrades?: string[]
  joined?: { label: string; name: string }[]
  /** How it joins the unit `attachedTo` names; only in sealed lists, and older ones say it in `joined`. */
  joinRole?: JoinRole
  /** The key of the unit this character joined, since two squads can share the name `joined` gives; absent from older logs. */
  attachedTo?: string
  formationOptions?: UnitFormation[]
  prebattleRules?: ('infiltrators' | 'scouts')[]
  /** The rules that let the player pick this unit for a deployment ability it lacks, as Thunderhawk Insertion. */
  grantPicks?: GrantPick[]
  /** Its points don't count towards the starting reserve limit. */
  strategicReserveExempt?: boolean
  /** The core setup rule excludes its keywords. Absent on armies fielded before this was frozen. */
  startingReservesExcluded?: true
  /** A rule may bring it in from reserves in round 1; absent from older logs. */
  arrivesEarly?: boolean
  transport?: boolean
  /** The printed rule: its text in older logs, a token for it in newer ones. */
  transportRule?: string
  /**
   * The VS Data id of its Transport ability, whose summary replaces `transportRule`; absent from older logs and where VS Data links none.
   */
  transportAbility?: string
  scoutsTransport?: ScoutsTransport
  /** What the printed rule states, frozen since its text is published only as a token; absent from older logs. */
  transportCapacity?: PrintedTransport
  /** The units this transport's rule splits in two before the battle; absent from older logs. */
  splitsUnit?: SplitsUnit
  /** What a transport's rule names to say who may ride; absent from older logs. */
  keywords?: string[]
  /**
   * The book an allied unit is borrowed from, or null for the army's own; only in sealed lists, and older ones take it from the current
   * rules (`withAlliedBooks`).
   */
  alliedFaction?: string | null
  /**
   * A VS pick's sworn allegiance, which `wargear` also lists last; only in sealed lists, and absent from ones sealed before the field.
   */
  allegiance?: string
  /**
   * Its models by kind as a readable list writes them, never named for their wargear as `modelLines` are; only in sealed lists, and
   * absent from older ones.
   */
  kindLines?: KindLine[]
  /** Only in older logs and sealed lists: the key of the transport the list started this unit in by itself (`startingEmbarks`). */
  startsEmbarkedIn?: string
  /** Where its player plans to start it, which nothing acts on until they use the plan; only they may read it (`unitsWithoutPlan`). */
  plannedStart?: PlannedStart
  /** While joined to a unit, this one can embark within any transport that unit can. */
  embarksWithBodyguard?: boolean
  /** The space each model takes in a transport it rides by `embarksWithBodyguard`, when its ability fixes one. */
  embarkedSpace?: number
  /** Its own models of these VS Data IDs can embark wherever the rest of the unit can (`OwnUnitEmbarking`). */
  embarksWithOwnUnit?: OwnUnitEmbarking
  /** The keywords its models embark as within the transports these rules name. */
  embarksAs?: EmbarksAs[]
  /** The CP its abilities gain at a fixed moment, which its side is prompted to claim; absent from older logs. */
  cpGains?: FrozenCpGain[]
  /** Typed changes to core Stratagems belonging to this fielded unit. */
  stratagemRules?: FrozenStratagemRule[]
}

/**
 * A deployment ability a rule gives up to `count` picked units and every unit attached to them; `withinInches` and `limited` are for the
 * player to check.
 */
export type GrantPick = {
  rule: string
  ability: 'deep-strike' | 'infiltrators' | 'scouts'
  count?: number
  withinInches?: number
  limited?: true
}

/** `joins` is part of the unit without being its Leader or Support. */
export const JOIN_ROLES = ['leader', 'support', 'joins'] as const
export type JoinRole = (typeof JOIN_ROLES)[number]

/**
 * Models of a unit that ride a TRANSPORT wherever the rest of it can, as a Kill Team's Gravis Veterans: by VS Data model ID, on the
 * model lines that keep it; `keywords` are those the rest of the unit rides by, and `space` the places each takes where its rule sets
 * them.
 */
export type OwnUnitEmbarking = { models: string[]; keywords: string[]; space?: number }

export type EmbarksAs = { as: string[]; within: string[]; space?: number }

export type KindLine = { name: string; models: number; wargear: { name: string; count: number }[] }

export type ModelLine = {
  name: string
  models: number
  /** The VS Data model these are. Older lines kept it only where a transport sized the model by ID. */
  model?: string
  /** A fingerprint of the VS Data model, its stat lines and its equipment per model. */
  loadout?: string
  /** Each model's wounds, where they differ from the rest of the unit's. */
  wounds?: number
  wargear: HeldWargear[]
}

/** `either` marks, on half of a split unit, wargear the list doesn't tie to a model, so either half may hold it. */
export type HeldWargear = {
  name: string
  count: number
  either?: true
  /** The parts of this display row, by exact VS Data wargear record. */
  records?: { id: string; count: number; unitCount?: number; either?: true }[]
}

export type UnitState = SubmittedUnit & {
  destroyed: boolean
  /**
   * The seqs of the commands that destroyed or restored this unit, oldest first, which date records kept outside the log, as an in-battle
   * pick, among its losses.
   */
  destroyedSeqs?: number[]
  deployed: boolean
  formation: UnitFormation
  embarkedIn?: string
  /** Why setup could not start this unit where its list said. */
  startingEmbarkRefused?: string
  deployedAtRollOff?: boolean
  /** Ticked off as set up on the table before the battle. */
  placed?: true
  /** It entered reserves after deployment, which exempts it from the starting cap. */
  postDeploymentReserve?: boolean
  /** A rule moved it off the table into reserves during the battle, so round 3 ending never destroys it. */
  repositioned?: true
  /** The rules the player picked this unit for, and whether the pick added the ability it gives. */
  picked?: { rule: string; ability: GrantPick['ability']; added: boolean }[]
  /** A unit is destroyed when this reaches zero, so the two can never disagree. */
  alive: number
  /** Wounds on the one model currently taking them; always zero for a unit whose wounds the log doesn't know. */
  damage: number
  /** Each of `modelLines`' standing, in its order; `alive` and `damage` are their sums. */
  lines?: { alive: number; damage: number }[]
  /**
   * Set on both halves of a split unit: the fielded unit's key, which the first half keeps, and the abilities this half lost to the
   * other.
   */
  splitFrom?: { key: string; without?: string[] }
}

/** Bounds the number only; the sections themselves belong to the interface. */
export const SETUP_STEP_MAX = 9

/** What the table does with the models once the armies are in; the battle can't tell it is finished, so a player ticks it off. */
export const DEPLOY_STEPS = ['reserves', 'deploy', 'moves'] as const
export type DeployStep = (typeof DEPLOY_STEPS)[number]
export type SetupTick = { part: DeployStep; unit?: { playerId: PlayerId; key: string } }

export type Secondary = { key: string; name: string; awards?: MissionAward[]; selection?: MissionSelectionKind }

/** A card as `set-prep` carries it, without whatever else its reference holds. */
export const asSecondary = ({ key, name, awards }: Pick<Secondary, 'key' | 'name' | 'awards'>): Secondary => ({ key, name, awards })
export type SecondaryStatus = 'active' | 'achieved' | 'discarded' | 'returned'

/** The storage bound rather than the rule: older logs hold six, so lowering it would make them unreadable. */
export const SECONDARIES_MAX = 6
const SECONDARY_HISTORY_MAX = 30
export const SCORE_SETTLEMENT_MAX = SECONDARY_HISTORY_MAX + 1

/** A card's payouts differ between the two. */
export type SecondaryMode = 'fixed' | 'tactical'

export const SECONDARY_MODES: SecondaryMode[] = ['tactical', 'fixed']

export type BattleEndReason = 'completed' | 'finished-early' | 'conceded' | 'reported'

export type BattleSettings = {
  limit: number | null
  sizeFromRosters?: boolean
  /**
   * Each side's lists add up and the bigger side sets the size; without it, as in older logs, a duel's lists match the size and a team
   * battle takes its biggest list's.
   */
  sizeFromSides?: boolean
  missionPackId: string | null
  terrainLayoutId: string | null
  twistId: string | null
  /** The battle plays the primaries its twist gives; absent from older battles, whose players recorded their own. */
  twistPrimaries?: true
  /** The primary both sides play under a twist that gives them one shared primary, which they agreed on or rolled for. */
  twistPrimaryId?: string
  teamBattle: boolean
  playerCount: 2 | 3 | 4
  /** How many players each side seats while the table fills; absent where the seats were filled at creation. */
  places?: [number, number]
  /** What each army on a side may spend in a team battle; absent splits the battle size evenly. */
  armyPoints?: number[]
  /** Doubles allies spend their side's points in any split, as a 2v1 pair always does. */
  sharedArmyPoints?: boolean
  /** The table keeps its own score: no mission pack, cards, caps, automatic CP or battle ready bonus. */
  manual?: boolean
  /** Begun with `missions: 'later'`, so it is scored by hand (`manual`) until a `set-prep` with `deals` clears both (`dealMissions`). */
  missionsLater?: true
  /** The time each side has for the whole battle; absent means no limit. */
  clockLimitMinutes?: number
}

const DEFAULT_SETTINGS: BattleSettings = {
  limit: null,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: PLAYERS_PER_BATTLE,
}

/**
 * Matched-play ceilings shown as guidance, never enforced, where no pack states its own (`scoreGuides`), since a wrong cap would stop a
 * real game.
 */
export const PRIMARY_GUIDE = 50
export const SECONDARY_GUIDE = 40
export const PAINTED_ARMY_POINTS = 10

/** A side of allies claims the bonus once, and only when both armies are painted. */
export function sidePaintedPoints(state: BattleState, side: number): number {
  if (state.settings.manual) return 0
  const seated = sidePlayers(state, side)
  return seated.length && seated.every((player) => player.painted) ? PAINTED_ARMY_POINTS : 0
}

type OnBehalfOf = { playerId?: PlayerId }

export type BattleMoment = { round: number; phase: Phase; turn: PlayerId }
/** The earlier moment an action recorded late belongs to; absent means the moment being played. */
type Missed = { missed?: BattleMoment }

export type Command =
  | {
      kind: 'configure-battle'
      limit: number | null
      missionPackId: string | null
      terrainLayoutId: string | null
      twistId: string | null
      twistPrimaries?: boolean
      twistPrimaryId?: string | null
      teamBattle?: boolean
      playerCount?: 2 | 3 | 4
      places?: [number, number]
      armyPoints?: number[] | null
      sharedArmyPoints?: boolean
      sizeFromSides?: boolean
      clockLimitMinutes: number | null
      manual?: boolean
    }
  | { kind: 'reset-setup' }
  /** Only older logs carry it; setup progress is otherwise derived from the log. */
  | { kind: 'set-setup-step'; step: number }
  /**
   * Ticks off what the table does with the models (`tick`), whoever does it: a whole part, or with `unit` one unit set up. A reader from
   * before `tick` strips it and folds a mark nothing shows, and so it does `missions`, which ticks off the missions and would be refused
   * as a new `part`. Older logs mark a numbered setup section instead.
   */
  | { kind: 'set-setup-checked'; step: number; checked: boolean; tick?: SetupTick; missions?: true }
  | { kind: 'set-attacker'; attackerId: PlayerId }
  | { kind: 'set-first-turn'; firstPlayerId: PlayerId }
  | { kind: 'set-side-disposition'; side: number; disposition: string }
  | { kind: 'set-side-warlord'; side: number; playerId: PlayerId }
  | ({ kind: 'attach-roster'; roster: Roster; prep?: BattlePrep | null; painted?: boolean } & OnBehalfOf)
  | ({ kind: 'detach-roster' } & OnBehalfOf)
  /** By internal id, since every battle is public and a group's token is its invite. */
  /** `filled` when the table filling up chose it rather than a player, so nobody's choice is taken for made. */
  | { kind: 'set-battle-group'; groupId: string | null; filled?: true }
  /** A group organizer who keeps the whole game from their own device without a seat; only battle creation sends it. */
  | { kind: 'appoint-referee'; refereeId: PlayerId }
  | {
      kind: 'lock-sealed-event-rosters'
      sealedEventToken: string
      eventToken?: string
      /** Sealed with the event's rosters, so neither can be chosen after seeing the opponent's list. */
      dispositions?: { side: number; disposition: string }[]
      warlords?: { side: number; playerId: PlayerId }[]
    }
  | ({ kind: 'set-unit'; unitKey: string; destroyed: boolean } & OnBehalfOf)
  /** `line` names which of the unit's `modelLines`, and is required when it has them. */
  | ({ kind: 'wound-unit'; unitKey: string; delta: number; line?: number } & OnBehalfOf)
  /** `delta` is the change in wounds left, so damage is negative. */
  | ({ kind: 'damage-unit'; unitKey: string; delta: number; line?: number } & OnBehalfOf)
  | ({ kind: 'deploy-unit'; unitKey: string; deployed: boolean } & OnBehalfOf)
  | ({ kind: 'set-unit-formation'; unitKey: string; formation: UnitFormation; transportKey?: string } & OnBehalfOf)
  /**
   * Places the units of an army where its starting plan has them, sent by whoever reads that plan (`planReader`). It holds the accepted
   * placements themselves, so a reader never sent the plan folds the same battle; a planned unit that didn't fit is told to that player
   * alone, never here.
   */
  | ({ kind: 'use-starting-plan'; placements: Placement[] } & OnBehalfOf)
  /** Splits a unit by the rule of a transport, the first half starting in it; null rejoins the halves. */
  | ({ kind: 'split-unit'; unitKey: string; split: UnitSplit | null } & OnBehalfOf)
  /** Picks a unit, and every unit attached to it, for a rule's deployment ability. */
  | ({ kind: 'pick-unit-grant'; unitKey: string; rule: string; picked: boolean } & OnBehalfOf)
  | ({ kind: 'set-painted'; painted: boolean } & OnBehalfOf)
  /**
   * Records the option of an army-wide pick used this round, for the army or one unit; null takes the round's open uses back. `alongside`
   * names the uses that stay beside it; without `rolled` the player didn't say; `corrects` rewrites that round's use in place; `missed`
   * records or moves it to an earlier moment; `corrects.completes` ends the use, naming its own option and `rolled` so an older bundle
   * reads no change; `source` limits the press to that ability's or Stratagem's use.
   */
  | ({
      kind: 'use-army-choice'
      rule: string
      ruleRecord?: string
      option: string | null
      /** A typed unit menu records the option for the current phase. Null clears that phase's pick. */
      unitOptionId?: string | null
      alongside?: string[]
      rolled?: boolean
      corrects?: { round: number; option: string; completes?: true }
      missed?: BattleMoment
      unitKey?: string
      source?: string
    } & OnBehalfOf)
  | { kind: 'set-deployment'; patternId: string | null }
  | { kind: 'set-battlefield'; patternId: string; terrainLayoutId: string }
  /** The organizer's choice, which the table's players can't change. */
  | { kind: 'fix-battlefield'; patternId: string; terrainLayoutId: string }
  /** The organizer's choice, which the table's players can't change. */
  | { kind: 'fix-clock'; minutes: number | null }
  /**
   * With `deals`, the other side's cards, it deals the missions of a battle scored by hand (`missionsLater`) for both sides in one
   * command that one undo takes back.
   */
  | ({
      kind: 'set-prep'
      stratagems: Stratagem[]
      secondaries: Secondary[]
      secondaryDeck?: Secondary[]
      primary: Secondary | null
      secondaryMode: SecondaryMode
      deals?: DealtPrep
    } & OnBehalfOf)
  /** `cp` overrides the printed cost, where the price depends on the board. */
  | ({
      kind: 'use-stratagem'
      key: string
      cp?: number
      ruleUse?: StratagemRuleUse
      targetPicks?: StratagemTargetPick[]
    } & OnBehalfOf &
      Missed)
  /** `stratagemKey` names the New Orders card, only in commands from before the rule replaced it. */
  | ({ kind: 'use-new-orders'; stratagemKey?: string; secondaryKey: string; secondary: Secondary; cp?: number } & OnBehalfOf)
  | ({ kind: 'score-secondary'; key: string; delta: number } & OnBehalfOf)
  | ({
      kind: 'score-settlement'
      scores: (
        | { category: 'primary'; delta: number; final?: { claims: number[]; delta: number } }
        | { category: 'secondary'; key: string; delta: number; status?: 'achieved' }
      )[]
      /** The round these points belong to, when a turn that already ended owed them; absent means the round being played. */
      round?: number
    } & OnBehalfOf &
      Missed)
  | ({ kind: 'set-secondary-status'; key: string; status: SecondaryStatus } & OnBehalfOf)
  | ({ kind: 'draw-secondary'; secondary: Secondary } & OnBehalfOf)
  | ({ kind: 'draw-secondaries'; secondaries: Secondary[]; selected?: true } & OnBehalfOf)
  | ({ kind: 'select-mission'; cardKey: string; occurrence: number; selection: MissionSelection } & OnBehalfOf)
  | ({ kind: 'acknowledge-draw' } & OnBehalfOf)
  | ({ kind: 'acknowledge-scoring' } & OnBehalfOf)
  /** Only in older logs: the card folds as an ordinary draw, and its reveal as nothing. */
  | ({ kind: 'select-secret'; secondary: Secondary } & OnBehalfOf)
  | ({ kind: 'reveal-secret' } & OnBehalfOf)
  /**
   * `missions` lets the battle begin without a battlefield or an Attacker; without it, as in older logs, the whole table must be set and
   * an Attacker left out is named.
   */
  | { kind: 'begin-battle'; firstPlayerId: PlayerId; attackerId?: PlayerId; missions?: 'dealt' | 'later' }
  /**
   * `ability` and `claim` name the rule a gain came from, and `rule` its VS Data record where the client knew it; `exempt` marks a gain
   * outside the 1 CP a battle round beyond Core CP, with optional attribution in `exemptClaim`.
   */
  | ({
      kind: 'adjust-cp'
      delta: number
      ability?: string
      claim?: string
      rule?: string
      exempt?: true
      exemptClaim?: ExemptCpClaim
    } & OnBehalfOf &
      Missed)
  | ({ kind: 'resolve-tactical-hand'; keys?: string[]; gainCp?: boolean } & OnBehalfOf)
  | ({ kind: 'score'; category: 'primary' | 'secondary'; delta: number } & OnBehalfOf)
  | { kind: 'correct-player'; playerId: PlayerId; resource: 'cp' | 'primary' | 'secondary'; delta: number }
  | { kind: 'settle-opponent-turn' }
  | ({ kind: 'request-advance' } & OnBehalfOf)
  | ({ kind: 'cancel-advance' } & OnBehalfOf)
  | ({ kind: 'advance' } & OnBehalfOf)
  | { kind: 'pause-clock' }
  | { kind: 'resume-clock' }
  /** For a reaction in the other side's turn, until the phase ends. */
  | { kind: 'switch-clock'; side: number }
  | { kind: 'end-battle'; reason?: BattleEndReason; concededBy?: PlayerId }
  | { kind: 'reopen-battle' }
  /** For a game not tracked here; `vp` is each seat's total. */
  | { kind: 'report-result'; vp: Record<PlayerId, number> }
  | { kind: 'add-note'; text: string }
  | { kind: 'undo'; target: number }

/** It joins the report every reader of the battle sees. */
export const NOTE_MAX_LENGTH = 500

/** What a manually tracked battle does not play. */
const GUIDED_COMMANDS: ReadonlySet<Command['kind']> = new Set([
  'select-mission',
  'set-attacker',
  'set-side-disposition',
  'set-deployment',
  'set-battlefield',
  'fix-battlefield',
  'report-result',
  'set-prep',
  'use-stratagem',
  'use-new-orders',
  'score-secondary',
  'score-settlement',
  'set-secondary-status',
  'draw-secondary',
  'draw-secondaries',
  'acknowledge-draw',
  'acknowledge-scoring',
  'resolve-tactical-hand',
  'settle-opponent-turn',
  'request-advance',
  'cancel-advance',
])

/** What a battle scored by hand until its missions are in still takes during play. */
const OPEN_SETUP_COMMANDS: ReadonlySet<Command['kind']> = new Set([
  'set-attacker',
  'set-side-disposition',
  'set-deployment',
  'set-battlefield',
  'set-prep',
])

/**
 * Stable names that carry no player text, for telemetry and agents; `unclassified` is a product database refusal these rules don't
 * reproduce.
 */
export type RefusalCode =
  | 'ability-not-due'
  | 'advance-not-requested'
  | 'advance-requested'
  | 'battle-not-over'
  | 'battle-not-running'
  | 'battle-not-started'
  | 'battle-over'
  | 'battle-started'
  | 'below-zero'
  | 'card-already-drawn'
  | 'card-not-in-deck'
  | 'cards-owed'
  | 'cards-settled'
  | 'choice-uses-full'
  | 'clock-unchanged'
  | 'group-ineligible'
  | 'group-members-only'
  | 'league-group-locked'
  | 'concession-required'
  | 'cp-gain-limit'
  | 'deployment-mismatch'
  | 'disposition-not-brought'
  | 'warlord-not-brought'
  | 'draw-limit'
  | 'draw-unreviewed'
  | 'formation-unsupported'
  | 'starting-reserves-excluded'
  | 'grant-unavailable'
  | 'grant-limit'
  | 'mission-selection-invalid'
  | 'mission-selection-timing'
  | 'mission-selection-owner'
  | 'mission-selection-recorded'
  | 'mission-selection-unit'
  | 'mission-selection-count'
  | 'mission-selection-facts'
  | 'mission-selection-objective'
  | 'missed-moment'
  | 'missed-unsupported'
  | 'hand-acknowledged'
  | 'invalid-amount'
  | 'invalid-correction'
  | 'invalid-detachments'
  | 'invalid-draw'
  | 'invalid-note'
  | 'invalid-prep'
  | 'invalid-roster'
  | 'invalid-settlement'
  | 'invalid-sides'
  | 'invalid-transport'
  | 'sealed-event-sealed'
  | 'battlefield-fixed'
  | 'clock-fixed'
  | 'organizer-only'
  | 'manual-tracking'
  | 'matchup-not-in-pack'
  | 'missing-deployment'
  | 'missing-disposition'
  | 'missing-warlord'
  | 'missing-player'
  | 'missing-roster'
  | 'faction-only-army'
  | 'missing-terrain'
  | 'mission-cards-mismatch'
  | 'mission-cards-unprepared'
  | 'twist-primary-unchosen'
  | 'pack-format'
  | 'no-active-secondaries'
  | 'deck-empty'
  | 'new-orders-own-action'
  | 'no-roster'
  | 'not-end-of-turn'
  | 'not-enough-cp'
  | 'not-seated'
  | 'not-tactical'
  | 'not-your-plan'
  | 'not-your-turn'
  | 'nothing-discarded'
  | 'nothing-to-acknowledge'
  | 'nothing-to-correct'
  | 'nothing-to-settle'
  | 'nothing-to-undo'
  | 'out-of-range'
  | 'pick-limit'
  | 'practice-concession'
  | 'referee-appointed'
  | 'referee-group-locked'
  | 'referee-seated'
  | 'reserves-over-limit'
  | 'roster-format-mismatch'
  | 'invalid-army-points'
  | 'over-army-points'
  | 'allies-mismatch'
  | 'roster-size-mismatch'
  | 'score-by-name'
  | 'score-cap-battle'
  | 'score-cap-card'
  | 'score-cap-round'
  | 'scoring-reviewed'
  | 'scoring-unreviewed'
  | 'seat-count-mismatch'
  | 'secondary-history-full'
  | 'secondary-not-active'
  | 'secret-missions-unsupported'
  | 'split-embarked'
  | 'split-unavailable'
  | 'split-uneven'
  | 'settlement-owed'
  | 'stratagem-limit'
  | 'stratagem-target-ineligible'
  | 'stratagem-wrong-phase'
  | 'stratagem-wrong-round'
  | 'stratagem-wrong-turn'
  | 'tactical-hand-unreviewed'
  | 'terrain-geometry-missing'
  | 'terrain-mismatch'
  | 'too-few-seats'
  | 'too-many-players'
  | 'transport-capacity-unknown'
  | 'transport-full'
  | 'transport-ineligible'
  | 'undo-not-latest'
  | 'unit-unchanged'
  | 'use-unchanged'
  | 'unknown-command'
  | 'unknown-deployment'
  | 'unknown-model'
  | 'unknown-player'
  | 'unknown-secondary'
  | 'unknown-setup-step'
  | 'unknown-side'
  | 'unknown-stratagem'
  | 'unknown-terrain'
  | 'unknown-unit'
  | 'unnamed-card'
  | 'unnamed-model'
  | 'unsupported-battle-size'
  | 'unsupported-player-count'
  | 'wounds-unknown'
  | 'wrong-settlement-turn'
  | 'unclassified'

export type Refusal = { code: RefusalCode; message: string }

/** `stale` carries the sequence the caller should have had. */
export type SubmitResult =
  | { outcome: 'appended'; seq: number }
  | { outcome: 'stale'; seq: number }
  | { outcome: 'refused'; code: RefusalCode; reason: string }

export type LoggedCommand = { operationId?: string; seq: number; by: PlayerId; at: number; command: Command }

export type PlayerState = {
  id: PlayerId
  side: number
  automated: boolean
  cp: number
  cpGained: number
  cpSpent: number
  cpByRound: number[]
  /** Rules-limited gains, excluding Core CP and corrections. */
  bonusCpByRound: number[]
  /**
   * The fewest CP held during each moment and the CP it closed with, keyed by `momentOrder`, so a missed spend can't overdraw any moment
   * since.
   */
  cpByMoment: Record<number, { fewest: number; last: number }>
  primary: number
  secondary: number
  roster: Roster | null
  rosterSeq: number | null
  /** Empty for a pasted list: nothing there names the units. */
  units: UnitState[]
  /** The units the starting plan placed, once it is used. */
  planPlaced?: string[]
  /** Who reads the fielded list's starting plan (`planReader`). */
  planReader?: PlayerId
  stratagems: Stratagem[]
  uses: StratagemUse[]
  secondaries: Secondary[]
  /** In the order dealt, as keys rather than a count, since only a card drawn this turn may be put back, freeing its slot. */
  secondariesDrawnThisTurn: string[]
  additionalSecondaryDrawsThisTurn: number
  secondariesToReview: string[]
  secondaryDrawSeq: Record<string, number>
  /** The seq each card was drawn at, so a missed score cannot predate it. */
  secondaryDrawnAt: Record<string, number>
  missionSelections: SavedMissionSelection[]
  primaryCard: Secondary | null
  secondaryMode: SecondaryMode
  secondaryDeck: Secondary[] | null
  scored: Record<string, number>
  primaryByRound: number[]
  finalPrimary: number
  secondaryByRound: number[]
  scoredByRound: Record<string, number[]>
  secondaryStatus: Record<string, SecondaryStatus>
  painted: boolean
  choiceUses: ArmyChoiceUse[]
  /** What the side scored by hand before its battle dealt missions, corrections aside. */
  handScored?: { primary: number; secondary: number }
  corrections: { cp: number; primary: number; secondary: number }
  correctionByRound: { primary: number[]; secondary: number[] }
}

/**
 * One round's use of an army-wide pick's option. `phase` and `turn` are absent from uses an older server folded and `rolled` where the
 * player didn't say; from `completed` on it is out of its round; `overLimit` says why it is past the frozen limits (`overLimitUses`);
 * `carried` marks one kept from an earlier round (`carriedOver`), so no new pick; `source` is the ability or Stratagem giving a unit's
 * pick.
 */
export type ArmyChoiceUse = {
  rule: string
  ruleRecord?: string
  option: string
  unitOptionId?: string
  round: number
  phase?: Phase
  turn?: PlayerId | null
  rolled?: boolean
  completed?: number
  unitKey?: string
  source?: string
  overLimit?: ChoiceBlock
  carried?: true
}

/** `name` and `cp` as they were at the time, so a later pool or price change cannot rewrite them. */
type StratagemUse = {
  seq: number
  key: string
  name: string
  cp: number
  round: number
  phase: Phase
  turn: PlayerId | null
  fromRule?: {
    armyId: PlayerId
    record: string
    otherUses?: FrozenStratagemRule['otherUses']
    sharedLimit?: true
    unitKey?: string
    friendly?: true
  }
}

export const BATTLE_STATUSES = ['setup', 'playing', 'finished'] as const
export type BattleStatus = (typeof BATTLE_STATUSES)[number]

export type BattleState = {
  status: BattleStatus
  setupStep: number
  setupChecked: number[]
  /** Kept until a list changes. */
  deployTicks: Partial<Record<DeployStep, true>>
  /** Kept until a list or the mission pack changes. */
  missionsTicked: boolean
  /** 0 during setup. */
  round: number
  phase: Phase
  activePlayerId: PlayerId | null
  turnSeq: number
  /** The seq that brought the battle to its current moment, so a phase undone and played again is a new moment. */
  momentSeq: number
  firstPlayerId: PlayerId | null
  attackerId: PlayerId | null
  /** Only for a side whose armies offered more than one: allies play one card between them. */
  sideDispositions: Record<number, string>
  /** Set when a sealed event's lock sealed every side's card, which setup can then no longer change. */
  dispositionsSealed: boolean
  /** The army whose Warlord leads each side of allies, by player. */
  sideWarlords: Record<number, PlayerId>
  /** Set when a sealed event's lock sealed every side's Warlord, which setup can then no longer change. */
  warlordsSealed: boolean
  resumePlayerId: PlayerId | null
  pendingSettlement: { playerId: PlayerId; round: number } | null
  completionPending: boolean
  advanceRequested: boolean
  scoringAcknowledged: boolean
  drawAcknowledged: boolean
  /** Shared, so either player may set it. */
  deploymentId: string | null
  sealedEventToken: string | null
  battlefieldFixed: boolean
  clockFixed: boolean
  /** What a reported score replaced, which reopening restores. */
  beforeReport: ReportedFrom | null
  eventToken: string | null
  groupId: string | null
  /** Acts from the opener's seat (`refereeSeat`). */
  refereeId: PlayerId | null
  settings: BattleSettings
  result: { reason: BattleEndReason; concededBy: PlayerId | null } | null
  players: PlayerState[]
  clockPaused: boolean
  /** The side a switch handed the clock to in this phase; null gives it to the side taking the turn. */
  clockSide: number | null
  /** The newest standing command, the only one undo reaches, so the log never gets a hole in the middle. */
  undoable: { seq: number; by: PlayerId; kind: Command['kind'] } | null
  /** The highest seq in the log, undone commands included: the concurrency token. */
  seq: number
  /** The typed CP gains reached this battle round while their holder qualified (`reachMoment`). */
  cpGainsReached: ReachedCpGain[]
  /** Begun with `missions`, so a missing battlefield or Attacker may still be recorded once in play. */
  begunOpen?: true
  /** Absent where the battle never changed over from hand scoring. */
  dealtFrom?: BattleMoment
}

export type ReachedCpGain = CpRule & { side: number; playerId: PlayerId; unitKey: string; condition?: CpGainCondition }

/** A list fielded before choices started on their printed default keeps the cheapest of each it never made. */
export const fieldedPicks = (built: Pick<BuiltRoster, 'picks' | 'printedDefaults'>) =>
  built.picks && !built.printedDefaults ? flooredPicks(built.picks) : built.picks

export function reduceBattle(
  playerIds: readonly PlayerId[],
  log: readonly LoggedCommand[],
  playerSides?: readonly number[],
  automatedPlayerIds: readonly PlayerId[] = [],
): BattleState {
  const state = emptyBattle(playerIds, playerSides, automatedPlayerIds)
  for (const _step of replay(state, log)) {
    // The fold is the point; every step is already applied to `state`.
  }
  markOverLimit(state)
  return state
}

export type BattleStep = {
  entry: LoggedCommand
  before: { round: number; phase: Phase; active: PlayerId | null; byHand: boolean }
  /** Not always the army that sent the command. */
  army: PlayerState | undefined
}

/**
 * Replays the log into `state`, skipping commands an undo names; each step yields the live fold, so read it during its own step and never
 * keep it.
 */
export function* replay(state: BattleState, log: readonly LoggedCommand[]): Generator<BattleStep> {
  const undone = new Set<number>()
  for (const entry of log) {
    if (entry.command.kind === 'undo') undone.add(entry.command.target)
    state.seq = Math.max(state.seq, entry.seq)
  }

  for (const entry of log) {
    if (entry.command.kind === 'undo' || undone.has(entry.seq)) continue
    yield stepOnto(state, entry)
  }
}

export function stepOnto(state: BattleState, entry: LoggedCommand): BattleStep {
  const before = { round: state.round, phase: state.phase, active: state.activePlayerId, byHand: missionsOpen(state) }
  applyEntry(state, entry)
  const actor = state.players.find((candidate) => candidate.id === entry.by)
  const targetId = commandTarget(entry.command, entry.by)
  return {
    entry,
    before,
    army: actor ? targetArmy(state, actor, entry.command) : state.players.find((candidate) => candidate.id === targetId),
  }
}

/** Shares everything below the seats' own fields with the live fold, so read it before the next command and replace only those fields. */
export function standingBattle(live: BattleState): BattleState {
  const state = { ...live, players: live.players.map((player) => ({ ...player })) }
  markOverLimit(state)
  return state
}

const turnMoment = (state: BattleState) =>
  JSON.stringify([state.round, state.activePlayerId, state.phase, state.pendingSettlement?.round, state.pendingSettlement?.playerId])

/** Corrected through their own counters, so tapping one never takes Undo away from the last action. */
const CASUALTY_COMMANDS: readonly Command['kind'][] = ['set-unit', 'wound-unit', 'damage-unit']

export function applyEntry(state: BattleState, entry: LoggedCommand) {
  const moment = turnMoment(state)
  apply(state, entry.by, entry.command, entry.seq, entry.at)
  if (turnMoment(state) !== moment) state.momentSeq = entry.seq
  recordBeaconDestruction(state)
  const now = playedMoment(state)
  if (now) {
    const order = momentOrder(state, now)
    for (const player of state.players) {
      const fewest = Math.min(player.cpByMoment[order]?.fewest ?? player.cp, player.cp)
      player.cpByMoment[order] = { fewest, last: player.cp }
    }
  }
  if (
    entry.command.kind === 'begin-battle' ||
    entry.command.kind === 'lock-sealed-event-rosters' ||
    entry.command.kind === 'appoint-referee' ||
    entry.command.kind === 'fix-battlefield' ||
    entry.command.kind === 'fix-clock'
  )
    state.undoable = null
  else if (
    ![
      'settle-opponent-turn',
      'request-advance',
      'cancel-advance',
      'acknowledge-draw',
      'acknowledge-scoring',
      'pause-clock',
      'resume-clock',
      'switch-clock',
      ...CASUALTY_COMMANDS,
    ].includes(entry.command.kind)
  ) {
    state.undoable = { seq: entry.seq, by: entry.by, kind: entry.command.kind }
  }
}

function freshPlayer(id: PlayerId, side: number, automated: boolean): PlayerState {
  return {
    id,
    side,
    automated,
    cp: 0,
    cpGained: 0,
    cpSpent: 0,
    cpByRound: Array(BATTLE_ROUNDS).fill(0),
    bonusCpByRound: Array(BATTLE_ROUNDS).fill(0),
    cpByMoment: {},
    primary: 0,
    secondary: 0,
    roster: null,
    rosterSeq: null,
    units: [],
    stratagems: [],
    uses: [],
    secondaries: [],
    secondariesDrawnThisTurn: [],
    additionalSecondaryDrawsThisTurn: 0,
    secondariesToReview: [],
    secondaryDrawSeq: {},
    secondaryDrawnAt: {},
    missionSelections: [],
    primaryCard: null,
    secondaryMode: 'tactical',
    secondaryDeck: null,
    scored: {},
    primaryByRound: Array(BATTLE_ROUNDS).fill(0),
    finalPrimary: 0,
    secondaryByRound: Array(BATTLE_ROUNDS).fill(0),
    scoredByRound: {},
    secondaryStatus: {},
    painted: false,
    choiceUses: [],
    corrections: { cp: 0, primary: 0, secondary: 0 },
    correctionByRound: { primary: Array(BATTLE_ROUNDS).fill(0), secondary: Array(BATTLE_ROUNDS).fill(0) },
  }
}

export function emptyBattle(
  playerIds: readonly PlayerId[],
  playerSides?: readonly number[],
  automatedPlayerIds: readonly PlayerId[] = [],
): BattleState {
  return {
    status: 'setup',
    setupStep: 0,
    setupChecked: [],
    deployTicks: {},
    missionsTicked: false,
    round: 0,
    phase: 'command',
    activePlayerId: null,
    turnSeq: 0,
    momentSeq: 0,
    firstPlayerId: null,
    attackerId: null,
    sideDispositions: {},
    dispositionsSealed: false,
    sideWarlords: {},
    warlordsSealed: false,
    resumePlayerId: null,
    pendingSettlement: null,
    completionPending: false,
    advanceRequested: false,
    scoringAcknowledged: false,
    drawAcknowledged: false,
    deploymentId: null,
    sealedEventToken: null,
    battlefieldFixed: false,
    clockFixed: false,
    beforeReport: null,
    eventToken: null,
    groupId: null,
    refereeId: null,
    settings: { ...DEFAULT_SETTINGS },
    result: null,
    players: playerIds.map((id, index) => freshPlayer(id, playerSides?.[index] ?? index, automatedPlayerIds.includes(id))),
    undoable: null,
    seq: 0,
    cpGainsReached: [],
    clockPaused: false,
    clockSide: null,
  }
}

/**
 * Why `by` may not run `command`, or null; `queued` is a command from an offline queue, where older clients can have
 * recorded actions beyond limits the current tracker now checks.
 */
export function validate(state: BattleState, by: PlayerId, command: Command, organizer = false, queued = false): string | null {
  return commandRefusal(state, by, command, organizer, queued)?.message ?? null
}

/** Setup and scoring gates another tracker may have recorded the game without. */
const IMPORTED_GATES: ReadonlySet<RefusalCode> = new Set([
  'settlement-owed',
  'cards-owed',
  'draw-unreviewed',
  'scoring-unreviewed',
  'tactical-hand-unreviewed',
  'draw-limit',
  'cp-gain-limit',
  'faction-only-army',
  'starting-reserves-excluded',
])

/**
 * `validate` for a battle copied from another tracker, which may also have ended early without a concession or have its own players report
 * its score.
 */
export function importedCommandRefusal(state: BattleState, by: PlayerId, command: Command): string | null {
  if (command.kind === 'end-battle' && command.reason === 'finished-early' && state.status === 'playing') return null
  const refusal = command.kind === 'report-result' ? reportRefusal(state, by, command.vp, false) : commandRefusal(state, by, command)
  return refusal && !IMPORTED_GATES.has(refusal.code) ? refusal.message : null
}

function reportRefusal(state: BattleState, by: PlayerId, vp: Record<PlayerId, number>, organizer: boolean): Refusal | null {
  if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
  if (!organizer && !state.players.some((candidate) => candidate.id === by)) return refuse('not-seated', 'you are not in this battle')
  const seats = state.players.map((candidate) => candidate.id)
  if (seats.length !== Object.keys(vp).length || seats.some((id) => vp[id] === undefined))
    return refuse('unknown-player', 'give a score for each player')
  return null
}

/**
 * Why the signed-in `sender` may not send `command`, asked before a referee's command takes the opener's seat (`actingSeat`), as the log
 * then can't tell them apart. A referee is told of nobody's plan, so uses none.
 */
export function senderRefusal(state: BattleState, sender: PlayerId, command: Command): Refusal | null {
  return command.kind === 'use-starting-plan' && !state.players.some((player) => player.id === sender)
    ? refuse('not-your-plan', 'only the player who brought that army uses its starting plan')
    : null
}

/**
 * The one place for turn order, ownership and legality. `organizer`, which only the caller can know, says `by` runs the event or fixture,
 * and without a seat allows only reporting its score or reopening it.
 */
export function commandRefusal(state: BattleState, by: PlayerId, command: Command, organizer = false, queued = false): Refusal | null {
  if (command.kind === 'report-result') {
    if (!organizer) return refuse('organizer-only', 'only someone running this game can report a score')
    return reportRefusal(state, by, command.vp, organizer)
  }
  if (command.kind === 'fix-battlefield') {
    if (!organizer) return refuse('organizer-only', 'only someone running this game can set its battlefield')
    return state.status === 'setup' ? null : refuse('battle-started', 'the battle has started')
  }
  if (command.kind === 'fix-clock') {
    if (!organizer) return refuse('organizer-only', 'only someone running this game can set its chess clock')
    return state.status === 'setup' ? null : refuse('battle-started', 'the battle has started')
  }
  const actor = state.players.find((candidate) => candidate.id === by)
  if (!actor)
    return organizer && command.kind === 'reopen-battle' ? reopenRefusal(state) : refuse('not-seated', 'you are not in this battle')
  if ('playerId' in command && command.playerId && !state.players.some((candidate) => candidate.id === command.playerId)) {
    return refuse('unknown-player', 'that player is not in this battle')
  }
  const player = targetArmy(state, actor, command)
  if (state.settings.manual && GUIDED_COMMANDS.has(command.kind) && !(missionsOpen(state) && OPEN_SETUP_COMMANDS.has(command.kind)))
    return refuse(
      'manual-tracking',
      state.settings.missionsLater
        ? 'this battle is scored by hand until both armies and their missions are in'
        : 'this battle is tracked manually, without missions or stratagems',
    )

  switch (command.kind) {
    case 'select-mission':
      return missionSelectionRefusal(state, by, player, command)
    case 'configure-battle': {
      if (!setupOpen(state)) return refuse('battle-started', 'the battle has started')
      if (state.status === 'playing') {
        const refusal = playingSettingsRefusal(state, command)
        if (refusal) return refusal
      }
      if (
        state.battlefieldFixed &&
        (command.terrainLayoutId !== state.settings.terrainLayoutId || command.missionPackId !== state.settings.missionPackId)
      )
        return refuse('battlefield-fixed', 'this game’s battlefield is already set')
      if (state.clockFixed && command.clockLimitMinutes !== (state.settings.clockLimitMinutes ?? null))
        return refuse('clock-fixed', 'this game’s chess clock is already set')
      if (command.manual && state.sealedEventToken) return refuse('sealed-event-sealed', 'this battle plays its event’s mission pack')
      if (command.manual && state.groupId) return refuse('group-ineligible', 'a battle counting for a group keeps its missions and scoring')
      if (command.manual && (command.missionPackId || command.twistId || command.terrainLayoutId))
        return refuse('manual-tracking', 'a manually tracked battle has no mission pack')
      if (state.sealedEventToken && command.limit !== state.settings.limit)
        return refuse('sealed-event-sealed', 'this battle’s size is sealed')
      if (state.sealedEventToken && (command.teamBattle ?? false) !== state.settings.teamBattle)
        return refuse('sealed-event-sealed', 'this battle’s sides are sealed')
      if (state.sealedEventToken && battleCapacity(command) !== battleCapacity(state.settings))
        return refuse('sealed-event-sealed', 'this battle’s seats are sealed')
      if (command.playerCount !== undefined && command.playerCount !== 2 && command.playerCount !== 3 && command.playerCount !== 4)
        return refuse('unsupported-player-count', 'choose a supported player count')
      // A setup change that leaves the places out keeps the ones the table already has.
      const places = command.places ?? state.settings.places
      if (places) {
        if (state.sealedEventToken) return refuse('sealed-event-sealed', 'this battle’s seats are sealed')
        if (!places.every((count) => count === 1 || count === 2))
          return refuse('unsupported-player-count', 'choose a supported player count')
        if (command.playerCount !== undefined && command.playerCount !== battleCapacity({ places }))
          return refuse('seat-count-mismatch', 'choose matching battle sides and seats')
        if (state.players.some((candidate) => sidePlayers(state, candidate.side).length > places[candidate.side]!))
          return refuse('too-few-seats', 'remove a player before removing their place')
      }
      if (battleCapacity({ ...command, places }) > PLAYERS_PER_BATTLE !== Boolean(command.teamBattle))
        return refuse('seat-count-mismatch', 'choose matching battle sides and seats')
      if (battleCapacity({ ...command, places }) < state.players.length)
        return refuse('too-few-seats', 'choose enough seats for every player')
      if (command.limit !== null && !isGameSize(command.limit)) return refuse('unsupported-battle-size', 'choose a supported battle size')
      if (command.teamBattle && isKotcLimit(command.limit)) return refuse('unsupported-battle-size', 'choose a supported battle size')
      if (state.sealedEventToken && JSON.stringify(command.armyPoints ?? null) !== JSON.stringify(state.settings.armyPoints ?? null))
        return refuse('sealed-event-sealed', 'this battle’s points are sealed')
      if (state.sealedEventToken && (command.sharedArmyPoints ?? false) !== (state.settings.sharedArmyPoints ?? false))
        return refuse('sealed-event-sealed', 'this battle’s points are sealed')
      if (command.sharedArmyPoints && !command.teamBattle)
        return refuse('invalid-army-points', 'only a team battle shares points between allies')
      if (command.armyPoints) {
        if (!command.teamBattle) return refuse('invalid-army-points', 'only a team battle sets points per army')
        if (command.armyPoints.length !== 2 || !command.armyPoints.every(validArmyPoints))
          return refuse('invalid-army-points', ARMY_POINTS_ERROR)
      }
      return null
    }
    case 'reset-setup':
      if (state.sealedEventToken) return refuse('sealed-event-sealed', 'these rosters are sealed')
      return state.status === 'setup' ? null : refuse('battle-started', 'the battle has started')
    case 'set-setup-step':
    case 'set-setup-checked':
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      if (command.kind === 'set-setup-checked' && command.tick?.unit && !tickedUnit(state, command.tick.unit).length)
        return refuse('unknown-unit', 'that unit is not in this battle')
      return Number.isInteger(command.step) && command.step >= 0 && command.step <= SETUP_STEP_MAX
        ? null
        : refuse('unknown-setup-step', 'choose a setup section')
    case 'set-attacker':
      if (!setupOpen(state) && !(state.status === 'playing' && state.begunOpen && state.attackerId === null))
        return refuse('battle-started', 'the battle has started')
      return state.players.some((candidate) => candidate.id === command.attackerId)
        ? null
        : refuse('unknown-player', 'that attacker is not in this battle')
    case 'set-first-turn':
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      return state.players.some((candidate) => candidate.id === command.firstPlayerId)
        ? null
        : refuse('unknown-player', 'that player is not in this battle')
    case 'set-side-disposition': {
      if (!setupOpen(state)) return refuse('battle-started', 'the battle has started')
      if (state.dispositionsSealed) return refuse('sealed-event-sealed', 'each side’s force disposition is sealed')
      if (state.battlefieldFixed) return refuse('battlefield-fixed', 'this battlefield was set for these Force Dispositions')
      return sideDispositionChoices(state, command.side).includes(command.disposition)
        ? null
        : refuse('disposition-not-brought', 'that force disposition is not one this side brought')
    }
    case 'set-side-warlord': {
      if (!setupOpen(state)) return refuse('battle-started', 'the battle has started')
      if (state.warlordsSealed) return refuse('sealed-event-sealed', 'each side’s Warlord is sealed')
      return sideWarlordChoices(state, command.side).includes(command.playerId)
        ? null
        : refuse('warlord-not-brought', 'that army is not on this side or names no Warlord')
    }
    case 'attach-roster': {
      if (state.sealedEventToken) return refuse('sealed-event-sealed', 'these rosters are sealed')
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      // Correcting a list mid-battle stays allowed; bringing a different set of cards with it does not.
      if (state.status === 'playing' && command.prep) return refuse('cards-settled', 'cards are settled before the battle begins')
      const name = command.roster.name.trim()
      if (!name) return refuse('invalid-roster', 'name your army')
      if (name.length > ROSTER_NAME_MAX_LENGTH) return refuse('invalid-roster', 'that name is too long')
      if (!command.roster.text.trim()) return refuse('invalid-roster', 'paste your list')
      if (command.roster.frozenRules) return refuse('invalid-roster', 'only a retiring rules version freezes an army')
      if (command.roster.frozenCombat && !command.roster.built) return refuse('invalid-roster', 'only a built list freezes its units')
      if (command.roster.text.length > ROSTER_MAX_LENGTH) return refuse('invalid-roster', 'that list is too long')
      const built = command.roster.built
      if ((!setupOpen(state) || !state.settings.sizeFromRosters) && built && !fitsBattleSize(state.settings, built))
        return refuse('roster-size-mismatch', 'that roster does not match the battle size')
      if (built?.detachmentPointBudget !== undefined) {
        const detachmentError = detachmentPointsError(built.detachments ?? [], built.detachmentPointBudget, built.waivedRules)
        if (detachmentError) return refuse('invalid-detachments', 'invalid detachment combination')
      }
      // Checked again against the live seats, since the place may have gone back to the link in another tab.
      if (isFactionOnlyArmy({ roster: command.roster, units: command.roster.built?.units ?? [] }) && !allowsFactionOnly(state))
        return refuse(
          'faction-only-army',
          state.settings.teamBattle ? 'every army in a team battle needs a list' : 'choose a saved list for this battle',
        )
      if (command.prep) {
        const prepError = validatePrep(command.prep)
        if (prepError) return prepError
      }
      return null
    }
    case 'detach-roster': {
      if (state.sealedEventToken) return refuse('sealed-event-sealed', 'these rosters are sealed')
      // A corrected list is still an army, but taking one away mid-battle would leave its units with nothing behind them.
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      if (!player.roster) return refuse('no-roster', 'that seat has no army')
      return null
    }
    case 'set-battle-group':
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      // A referee was appointed for that group's game, so it keeps counting for it.
      if (state.refereeId && command.groupId !== state.groupId)
        return refuse('referee-group-locked', 'a refereed game keeps the group it was set up for')
      if (command.groupId === null) return null
      if (state.sealedEventToken) return refuse('group-ineligible', 'this battle already counts for its event')
      if (state.settings.manual) return refuse('group-ineligible', 'a manually tracked battle cannot count for a group')
      if (state.players.some((candidate) => isGuestSeat(candidate.id) || isPracticeSeat(candidate)))
        return refuse('group-ineligible', 'only members playing each other can count for a group')
      return null
    case 'appoint-referee':
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      if (state.refereeId) return refuse('referee-appointed', 'this battle already has a referee')
      if (!state.groupId) return refuse('group-ineligible', 'only a group game has a referee')
      return state.players.some((candidate) => candidate.id === command.refereeId)
        ? refuse('referee-seated', 'a referee does not play in the battle')
        : null
    case 'lock-sealed-event-rosters':
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      if (state.sealedEventToken) return refuse('sealed-event-sealed', 'the rosters are already sealed')
      if (!state.players.every((candidate) => candidate.roster)) return refuse('missing-roster', 'every player needs a sealed roster')
      if (command.dispositions?.every(({ side, disposition }) => sideDispositionChoices(state, side).includes(disposition)) === false)
        return refuse('disposition-not-brought', 'that force disposition is not one this side brought')
      return command.warlords?.every(({ side, playerId }) => sideWarlordChoices(state, side).includes(playerId)) === false
        ? refuse('warlord-not-brought', 'that army is not on this side or names no Warlord')
        : null
    case 'begin-battle': {
      if (state.status !== 'setup') return refuse('battle-started', 'the battle has started')
      const requiredPlayers = battleCapacity(state.settings)
      if (state.players.length < requiredPlayers) return refuse('missing-player', 'waiting for an opponent')
      if (state.players.length > requiredPlayers) return refuse('too-many-players', 'too many players are seated')
      const sideSizes = [...new Set(state.players.map((candidate) => candidate.side))].map((side) => sidePlayers(state, side).length)
      if (
        sideSizes.length !== 2 ||
        (requiredPlayers === 2 && sideSizes.some((size) => size !== 1)) ||
        (requiredPlayers === 3 && sideSizes.toSorted((left, right) => left - right).join(',') !== '1,2') ||
        (requiredPlayers === 4 && sideSizes.some((size) => size !== 2))
      )
        return refuse('invalid-sides', 'players must be seated on two valid sides')
      if (command.missions !== 'later') {
        const unlisted = missingRosterRefusal(state)
        if (unlisted) return unlisted
      }
      if (!state.players.some((candidate) => candidate.id === command.firstPlayerId))
        return refuse('unknown-player', 'that player is not in this battle')
      if (command.attackerId && !state.players.some((candidate) => candidate.id === command.attackerId))
        return refuse('unknown-player', 'that attacker is not in this battle')
      if (command.missions === 'later') return null
      if (command.missions === 'dealt' && !missionsIn(state))
        return refuse('mission-cards-unprepared', 'every side must prepare its mission cards')
      return armiesRefusal(state) ?? startingReserveRefusal(state)
    }
    case 'adjust-cp': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!Number.isInteger(command.delta) || command.delta === 0) return refuse('invalid-amount', 'command points move in whole steps')
      const { exemptClaim } = command
      const named = command.ability ?? command.claim
      if ((named !== undefined || command.exempt || exemptClaim || command.missed) && state.settings.manual)
        return refuse('manual-tracking', 'a manually tracked battle records command points as they change')
      if (exemptClaim) {
        if (!command.exempt || named !== undefined || command.rule !== undefined)
          return refuse('invalid-amount', 'an exempt command point is claimed from one exempt ability')
        if (command.missed) return refuse('missed-unsupported', 'an ability’s command point is claimed in the battle round it comes')
        const held = exemptAbilityCpGains(state, player.side).filter(
          (gain) => gain.rule === exemptClaim.rule && gain.ability === exemptClaim.ability,
        )
        if (!held.length) return refuse('ability-not-due', 'that ability gains no command point now')
        if (!held.some(({ amounts }) => amounts.includes(command.delta)))
          return refuse('invalid-amount', 'that ability does not gain that many command points')
        return null
      }
      if (command.exempt) {
        if (named !== undefined) return refuse('invalid-amount', 'an ability’s command point counts towards the battle round’s limit')
        if (command.delta < 1 || command.delta > MAX_EXEMPT_CP)
          return refuse('invalid-amount', `exempt command point gains are 1 to ${MAX_EXEMPT_CP} CP`)
      }
      // A record says which of the named rules, never a rule on its own.
      if (command.rule !== undefined && named === undefined)
        return refuse('invalid-amount', 'a command point is claimed from a named ability')
      // An `ability` must still be due; a `claim` holds while the side's lists hold the rule.
      if (named !== undefined) {
        if (command.ability !== undefined && command.claim !== undefined)
          return refuse('invalid-amount', 'a command point is claimed from one ability')
        if (command.missed) return refuse('missed-unsupported', 'an ability’s command point is claimed in the battle round it comes')
        if (command.delta !== 1) return refuse('invalid-amount', 'an ability gains 1 command point')
        const capped = bonusCpRefusal(player, state.round, 1)
        if (capped) return capped
        // The name too, as the report credits the name the command gives.
        const held = (gain: CpRule) =>
          gain.ability === named && sameCpRule(gain, { ability: named, ...(command.rule ? { rule: command.rule } : {}) })
        const due =
          command.claim !== undefined
            ? heldClaimCpGains(state, player.side).some(held)
            : dueAbilityCpGains(state, player.side).some(held) || eventAbilityCpGains(state, player.side).some(held)
        if (!due) return refuse('ability-not-due', 'that ability gains no command point now')
      }
      if (command.missed) {
        const refusal = missedMomentRefusal(state, command.missed)
        if (refusal) return refusal
        if (command.delta < 0) return refuse('missed-unsupported', 'only a missed command point gain can be recorded late')
      }
      if (player.cp + command.delta < 0) return refuse('not-enough-cp', 'not enough command points')
      if (state.settings.manual || command.exempt || command.delta < 0) return null
      return bonusCpRefusal(player, command.missed?.round ?? state.round, command.delta)
    }
    case 'resolve-tactical-hand': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (state.phase !== 'end' || !sameSide(state, state.activePlayerId, player.id))
        return refuse('not-end-of-turn', 'resolve tactical missions at the end of your turn')
      if (player.secondaryMode !== 'tactical') return refuse('not-tactical', 'only tactical secondaries are resolved each turn')
      const active = activeTacticalSecondaries(player)
      if (!active.length) return refuse('no-active-secondaries', 'there are no active tactical secondaries to resolve')
      const keys = command.keys ?? []
      if (keys.some((key) => !active.some((secondary) => secondary.key === key)))
        return refuse('secondary-not-active', 'that secondary is not active')
      if (command.gainCp && !keys.length) return refuse('nothing-discarded', 'discard a secondary to gain a command point')
      return command.gainCp ? bonusCpRefusal(player, state.round, 1) : null
    }
    case 'score': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!Number.isInteger(command.delta) || command.delta === 0) return refuse('invalid-amount', 'victory points move in whole steps')
      if (player[command.category] + command.delta < 0) return refuse('below-zero', 'that would go below zero')
      // Once secondaries are named, points must go to a card, or the breakdown stops adding up; a battle dealt its missions mid-game may
      // hold a deck and no card yet.
      const named = player.secondaries.length > 0 || (state.dealtFrom !== undefined && Boolean(player.secondaryDeck?.length))
      if (command.category === 'secondary' && named && !state.settings.missionsLater)
        return refuse('score-by-name', 'score the secondary by name')
      return null
    }
    case 'correct-player': {
      if (state.status === 'setup') return refuse('battle-not-started', 'the battle has not started')
      const namedTarget = state.players.find((candidate) => candidate.id === command.playerId)
      if (!namedTarget) return refuse('unknown-player', 'that player is not in this battle')
      const target = sideCaptain(state, namedTarget.side)
      if (!Number.isInteger(command.delta) || command.delta === 0) return refuse('invalid-amount', 'corrections move in whole steps')
      if (target[command.resource] + command.delta < 0) return refuse('below-zero', 'that would go below zero')
      return null
    }
    case 'settle-opponent-turn': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!state.pendingSettlement) return refuse('nothing-to-settle', 'there is no previous turn to settle')
      return null
    }
    case 'request-advance': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!sameSide(state, state.activePlayerId, player.id)) return refuse('not-your-turn', 'it is not your turn')
      if (state.completionPending) return refuse('settlement-owed', 'settle the final turn before completing the battle')
      const owed = sideOwes(state, player)
      if (owed === 'settlement') return refuse('settlement-owed', 'settle the previous turn before ending the command phase')
      if (owed === 'cards') return refuse('cards-owed', 'draw every card owed before ending the command phase')
      if (state.phase === 'command' && player.secondariesToReview.length && !state.drawAcknowledged) {
        return refuse('draw-unreviewed', 'review the new secondary missions before ending the command phase')
      }
      if (state.advanceRequested) return refuse('advance-requested', 'the phase is already waiting to advance')
      return null
    }
    case 'cancel-advance': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!sameSide(state, state.activePlayerId, player.id)) return refuse('not-your-turn', 'it is not your turn')
      if (!state.advanceRequested) return refuse('advance-not-requested', 'the phase is not waiting to advance')
      return null
    }
    case 'acknowledge-scoring': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!sameSide(state, state.activePlayerId, player.id)) return refuse('not-your-turn', 'it is not your turn')
      if (!state.advanceRequested) return refuse('advance-not-requested', 'the phase is not waiting for scoring')
      if (state.scoringAcknowledged) return refuse('scoring-reviewed', 'scoring has already been reviewed')
      return null
    }
    case 'advance': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!sameSide(state, state.activePlayerId, player.id)) return refuse('not-your-turn', 'it is not your turn')
      const owed = sideOwes(state, player)
      if (owed === 'settlement') return refuse('settlement-owed', 'settle the previous turn before ending the command phase')
      if (owed === 'cards') return refuse('cards-owed', 'draw every card owed before ending the command phase')
      if (state.phase === 'command' && player.secondariesToReview.length && !state.drawAcknowledged) {
        return refuse('draw-unreviewed', 'review the new secondary missions before ending the command phase')
      }
      const due = scoringDue(state, player)
      if (due.length && !state.advanceRequested) return refuse('scoring-unreviewed', 'review mission scoring before ending the phase')
      if (due.length && !state.scoringAcknowledged) return refuse('scoring-unreviewed', 'finish mission scoring before ending the phase')
      if (state.phase === 'end' && tacticalHandToReview(state, player) && !state.advanceRequested)
        return refuse('tactical-hand-unreviewed', 'review the tactical hand before ending the turn')
      return null
    }
    case 'end-battle': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      // A practice battle has no opponent whose result counts, so its player may stop it at any point.
      if (command.reason === 'finished-early' && !command.concededBy && state.players.some(isPracticeSeat)) return null
      if (command.reason !== 'conceded') return refuse('concession-required', 'a battle ends after its last turn or by concession')
      if (!command.concededBy) return refuse('concession-required', 'choose who conceded')
      const concedingPlayer = state.players.find((candidate) => candidate.id === command.concededBy)
      if (!concedingPlayer) return refuse('unknown-player', 'that player is not in this battle')
      if (isPracticeSeat(concedingPlayer)) return refuse('practice-concession', 'a practice opponent cannot concede')
      return null
    }
    case 'reopen-battle':
      return reopenRefusal(state)
    case 'add-note': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!command.text.trim()) return refuse('invalid-note', 'write the note first')
      return command.text.length > NOTE_MAX_LENGTH ? refuse('invalid-note', 'that note is too long') : null
    }
    case 'set-unit': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      const unit = player.units.find((candidate) => candidate.key === command.unitKey)
      if (!unit) return refuse('unknown-unit', 'that is not one of your units')
      if (unit.destroyed === command.destroyed)
        return command.destroyed
          ? refuse('unit-unchanged', 'the unit is already lost')
          : refuse('unit-unchanged', 'the unit is already standing')
      return command.destroyed ? null : embarkedCapacityError(player.units, unit, casualtyOutcome(unit, command))
    }
    case 'deploy-unit': {
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      const attached = attachedUnits(player.units, command.unitKey)
      if (!attached.length) return refuse('unknown-unit', 'that is not one of your units')
      if (state.status !== 'setup') return null
      return (
        splitMoveRefusal(player.units, attached, command.deployed ? 'battlefield' : 'strategic-reserves') ??
        (command.deployed ? null : movedReserveError(state, player, attached, 'strategic-reserves'))
      )
    }
    case 'set-unit-formation': {
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      if (!attachedUnits(player.units, command.unitKey).length)
        return namesAnotherArmy(command, actor)
          ? refuse('unknown-unit', 'that is not one of their units')
          : refuse('unknown-unit', 'that is not one of your units')
      return unitFormationRefusal(state, player, command)
    }
    case 'use-starting-plan': {
      if (state.status !== 'setup' || state.firstPlayerId)
        return refuse('battle-started', 'the starting plan is used before the first-turn roll')
      if ((player.planReader ?? player.id) !== by)
        return refuse('not-your-plan', 'only the player who brought that army uses its starting plan')
      return startingPlanRefusal(state, player, command.placements)
    }
    case 'split-unit': {
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      const original = fieldedOriginal(player, command.unitKey)
      if (!original)
        return player.units.some((unit) => unit.key === command.unitKey)
          ? refuse('split-unavailable', 'a half cannot be split again; change the split on the half in the transport')
          : refuse('unknown-unit', namesAnotherArmy(command, actor) ? 'that is not one of their units' : 'that is not one of your units')
      return unitSplitRefusal(state, player, original, command.split)
    }
    case 'pick-unit-grant': {
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      const attached = attachedUnits(player.units, command.unitKey)
      if (!attached.length) return refuse('unknown-unit', 'that is not one of your units')
      if (state.status !== 'setup') return refuse('battle-started', 'units are picked for a rule as the battle begins')
      return grantPickRefusal(player, attached, command)
    }
    case 'use-army-choice': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (command.unitKey !== undefined && !player.units.some((unit) => unit.key === command.unitKey))
        return namesAnotherArmy(command, actor)
          ? refuse('unknown-unit', 'that is not one of their units')
          : refuse('unknown-unit', 'that is not one of your units')
      if (command.unitOptionId !== undefined) return unitOptionRefusal(state, player, command)
      if (command.corrects?.completes) return choiceCompletionRefusal(state, player, command, command.corrects)
      if (command.missed)
        return (
          missedChoiceRefusal(state, player, command, command.missed) ??
          choiceUsesFullRefusal(state, player, command) ??
          pickLimitRefusal(state, player, command, queued)
        )
      if (command.corrects)
        return choiceCorrectionRefusal(state, player, command, command.corrects) ?? pickLimitRefusal(state, player, command, queued)
      const now = roundChoiceUses(state, player, command).map((use) => use.option)
      const next = roundChoiceOptions(command)
      if (now.length === next.length && next.every((option) => now.includes(option)))
        return next.length
          ? refuse('use-unchanged', 'that option is already used this round')
          : refuse('use-unchanged', 'nothing was used this round to take back')
      return choiceUsesFullRefusal(state, player, command) ?? pickLimitRefusal(state, player, command, queued)
    }
    case 'set-painted':
      return setupOpen(state) ? null : refuse('battle-started', 'the battle ready bonus is set before the battle begins')
    case 'wound-unit':
    case 'damage-unit':
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      return casualtyRefusal(player.units, command)
    case 'set-deployment':
    case 'set-battlefield': {
      // After the battle begins deployment zones can't move, so only a battlefield never recorded may still be set.
      const unrecorded =
        state.deploymentId === null ||
        (command.kind === 'set-battlefield' && state.settings.terrainLayoutId === null && command.patternId === state.deploymentId)
      if (!setupOpen(state) && !(state.status === 'playing' && state.begunOpen && unrecorded))
        return refuse('battle-started', 'the battle has started')
      if (state.battlefieldFixed) return refuse('battlefield-fixed', 'this game’s battlefield is already set')
      return null
    }
    case 'set-prep': {
      if (state.status === 'finished') return refuse('battle-over', 'the battle is over')
      if (command.deals) return dealsRefusal(state, player, command, command.deals)
      if (state.status === 'playing' && !missionsOpen(state) && !canRepairPlayingPrep(player, command))
        return refuse('cards-settled', 'cards are settled before the battle begins')
      // Its primary comes with the cards that deal the missions, so no automatic write can deal them.
      if (missionsOpen(state) && command.primary)
        return refuse('cards-settled', 'a battle scored by hand takes its primaries as its missions are dealt')
      return prepRefusal(state, command)
    }
    case 'use-stratagem': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      const stratagem = player.stratagems.find((candidate) => candidate.key === command.key)
      if (!stratagem) return refuse('unknown-stratagem', 'that is not one of your stratagems')
      // Spending New Orders' CP without its replacement draw would record half the rule.
      if (isNewOrders(stratagem)) return refuse('new-orders-own-action', 'New Orders is used on a tactical secondary mission')
      if (command.missed) {
        const refusal = missedMomentRefusal(state, command.missed)
        if (refusal) return refusal
      }
      const using = command.ruleUse && stratagemRuleOf(state, player.side, stratagem, commandTarget(command, by), command.ruleUse)
      // When recording a missed use, the player confirms whether the unit was still alive then.
      if (command.ruleUse && (!using || (using.destroyed && !command.missed)))
        return refuse('unknown-stratagem', 'that unit has no available rule for this Stratagem')
      if (command.targetPicks) {
        const army = state.players.find(({ id }) => id === commandTarget(command, by))
        const targets = stratagemPicksRefusal(stratagem, army?.units ?? [], command.targetPicks, Boolean(command.missed))
        if (targets) return targets
      }
      return stratagemRefusal(state, player, stratagem, command.cp, command.missed, using, queued)
    }
    case 'use-new-orders': {
      if (command.stratagemKey !== undefined) {
        const stratagem = player.stratagems.find((candidate) => candidate.key === command.stratagemKey)
        if (!stratagem || !isNewOrders(stratagem)) return refuse('unknown-stratagem', 'New Orders is not in your stratagems')
      } else if (command.cp !== undefined && command.cp !== NEW_ORDERS.cp) {
        // The rule costs 1 CP; only the old card took a cost the board changed.
        return refuse('invalid-amount', `New Orders costs ${NEW_ORDERS.cp} CP`)
      }
      const refusal = newOrdersRefusal(state, player, command.cp)
      if (refusal) return refusal
      if (
        !player.secondaries.some(
          (secondary) => secondary.key === command.secondaryKey && player.secondaryStatus[secondary.key] === 'active',
        )
      ) {
        return refuse('secondary-not-active', 'choose an active secondary mission')
      }
      if (!command.secondary.name.trim()) return refuse('unnamed-card', 'name the replacement secondary')
      if (!player.secondaryDeck?.some((secondary) => secondary.key === command.secondary.key))
        return refuse('card-not-in-deck', 'that secondary is not in your deck')
      if (player.secondaries.some((secondary) => secondary.key === command.secondary.key))
        return refuse('card-already-drawn', 'that secondary has already been drawn')
      if (player.secondaries.length >= SECONDARY_HISTORY_MAX) return refuse('secondary-history-full', 'the secondary history is full')
      return null
    }
    case 'score-secondary': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!holdsSecondary(player, command.key)) return refuse('unknown-secondary', 'that is not one of your secondaries')
      if (!Number.isInteger(command.delta) || command.delta === 0) return refuse('invalid-amount', 'victory points move in whole steps')
      if ((player.scored[command.key] ?? 0) + command.delta < 0) return refuse('below-zero', 'that would go below zero')
      return null
    }
    case 'score-settlement': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!command.scores.length) return refuse('invalid-settlement', 'record at least one score')
      if (command.missed) {
        const refusal = missedScoreRefusal(state, by, player, command, command.missed)
        if (refusal) return refusal
      } else if (command.round !== undefined && command.round !== state.round) {
        // Naming a round only ever answers the turn waiting to be settled.
        const pending = state.pendingSettlement
        if (!pending || pending.playerId !== player.id || pending.round !== command.round) {
          return refuse('wrong-settlement-turn', 'that is not the turn waiting to be settled')
        }
      }
      const keys = new Set<string>()
      for (const score of command.scores) {
        if (!Number.isInteger(score.delta) || score.delta <= 0)
          return refuse('invalid-amount', 'victory points move in positive whole steps')
        if (score.category === 'primary') {
          if (score.final) {
            const claimed = finalAwardTotal(
              player.primaryCard?.awards ?? [],
              score.final.claims,
              { phase: state.phase, round: state.round, rounds: BATTLE_ROUNDS, endOfBattle: atBattleEnd(state) },
              sameSide(state, player.id, state.activePlayerId ?? ''),
              player.secondaryMode,
            )
            const finalSide = state.completionPending ? state.pendingSettlement?.playerId : state.activePlayerId
            if (
              !atBattleEnd(state) ||
              !sameSide(state, player.id, finalSide ?? '') ||
              player.finalPrimary > 0 ||
              claimed === null ||
              !Number.isInteger(score.final.delta) ||
              score.final.delta <= 0 ||
              score.final.delta > score.delta ||
              score.final.delta > claimed
            )
              return refuse('invalid-settlement', 'those are not available end-of-battle points')
          }
          if (keys.has('primary')) return refuse('invalid-settlement', 'record primary scoring once per settlement')
          keys.add('primary')
          continue
        }
        if (keys.has(score.key)) return refuse('invalid-settlement', 'record each secondary once per settlement')
        keys.add(score.key)
        if (!holdsSecondary(player, score.key)) return refuse('unknown-secondary', 'that is not one of your secondaries')
      }
      return null
    }
    case 'set-secondary-status': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!holdsSecondary(player, command.key)) return refuse('unknown-secondary', 'that is not one of your secondaries')
      return null
    }
    case 'draw-secondary': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (player.secondaryMode !== 'tactical') return refuse('not-tactical', 'only tactical missions are drawn')
      if (player.secondariesDrawnThisTurn.length >= secondaryDrawTarget(player)) {
        return refuse('draw-limit', 'you have already drawn your secondaries this turn')
      }
      if (!command.secondary.name.trim()) return refuse('unnamed-card', 'name the secondary')
      if (player.secondaryDeck && !player.secondaryDeck.some((secondary) => secondary.key === command.secondary.key)) {
        return refuse('card-not-in-deck', 'that secondary is not in your deck')
      }
      if (player.secondaries.some((secondary) => secondary.key === command.secondary.key))
        return refuse('card-already-drawn', 'that secondary has already been drawn')
      if (player.secondaries.length >= SECONDARY_HISTORY_MAX) return refuse('secondary-history-full', 'the secondary history is full')
      return null
    }
    case 'draw-secondaries': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (player.secondaryMode !== 'tactical') return refuse('not-tactical', 'only tactical missions are drawn')
      const refill = Math.min(
        secondaryDrawTarget(player) - player.secondariesDrawnThisTurn.length,
        undrawnSecondaries(player).length,
        SECONDARY_HISTORY_MAX - player.secondaries.length,
      )
      if (!command.secondaries.length || command.secondaries.length !== refill)
        return refuse('invalid-draw', 'draw every card owed for this turn together')
      const keys = new Set<string>()
      for (const secondary of command.secondaries) {
        if (!secondary.name.trim()) return refuse('unnamed-card', 'name the secondary')
        if (keys.has(secondary.key)) return refuse('invalid-draw', 'draw each secondary once')
        keys.add(secondary.key)
        if (player.secondaryDeck && !player.secondaryDeck.some((candidate) => candidate.key === secondary.key)) {
          return refuse('card-not-in-deck', 'that secondary is not in your deck')
        }
        if (player.secondaries.some((candidate) => candidate.key === secondary.key))
          return refuse('card-already-drawn', 'that secondary has already been drawn')
      }
      if (player.secondaries.length + command.secondaries.length > SECONDARY_HISTORY_MAX)
        return refuse('secondary-history-full', 'the secondary history is full')
      return null
    }
    case 'acknowledge-draw': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!sameSide(state, state.activePlayerId, player.id)) return refuse('not-your-turn', 'it is not your turn')
      if (sideOwes(state, player) === 'cards') return refuse('cards-owed', 'draw every card owed before taking the turn')
      if (!player.secondariesToReview.length) return refuse('nothing-to-acknowledge', 'there is no new hand to acknowledge')
      if (state.drawAcknowledged) return refuse('hand-acknowledged', 'the hand has already been acknowledged')
      return null
    }
    case 'select-secret':
    case 'reveal-secret':
      return refuse('secret-missions-unsupported', 'secret missions are not part of any supported mission pack')
    case 'pause-clock': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (state.clockPaused) return refuse('clock-unchanged', 'the timer is already paused')
      return null
    }
    case 'resume-clock': {
      if (state.status !== 'playing') return refuse('battle-not-running', 'the battle is not running')
      if (!state.clockPaused) return refuse('clock-unchanged', 'the timer is already running')
      return null
    }
    case 'switch-clock': {
      if (state.status !== 'playing' || state.completionPending) return refuse('battle-not-running', 'the battle is not running')
      if (!sidePlayers(state, command.side).length) return refuse('unknown-side', 'that side is not in this battle')
      if (command.side === clockSide(state)) return refuse('clock-unchanged', 'that side already has the clock')
      return null
    }
    case 'undo': {
      if (!state.undoable) return refuse('nothing-to-undo', 'there is nothing to undo')
      if (state.undoable.seq !== command.target) return refuse('undo-not-latest', 'only the last action can be undone')
      return null
    }
    // A new command kind fails to compile here until it is handled.
    default: {
      const unhandled: never = command
      return refuse('unknown-command', `unknown command ${JSON.stringify(unhandled)}`)
    }
  }
}

const reopenRefusal = (state: BattleState) => (state.status === 'finished' ? null : refuse('battle-not-over', 'the battle is not over'))

/** Counts what starts off the table, so a battle already under way is never held to it. */
function startingReserveRefusal(state: BattleState): Refusal | null {
  for (const candidate of state.players) {
    const refusal = strategicReserveSideError(state, candidate)
    if (refusal) return refusal
  }
  return null
}

function playingSettingsRefusal(state: BattleState, command: Extract<Command, { kind: 'configure-battle' }>): Refusal | null {
  const { settings } = state
  const kept = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
  // A size the lists could not settle may still be named, or pasted lists would keep the battle scored by hand for good.
  const sized = command.limit === (settings.sizeFromRosters ? null : settings.limit) || settings.limit === null
  if (
    !sized ||
    !kept(command.places ?? settings.places, settings.places) ||
    battleCapacity({ ...command, places: command.places ?? settings.places }) !== battleCapacity(settings) ||
    (command.teamBattle ?? false) !== settings.teamBattle ||
    !kept(command.armyPoints, settings.armyPoints) ||
    (command.sharedArmyPoints ?? false) !== (settings.sharedArmyPoints ?? false) ||
    (command.sizeFromSides ?? false) !== (settings.sizeFromSides ?? false) ||
    !kept(command.clockLimitMinutes, settings.clockLimitMinutes)
  )
    return refuse('battle-started', 'only the mission pack and twist can change once the battle has started')
  const resized = { ...settings, limit: command.limit }
  return state.players.some((player) => player.roster?.built && !fitsBattleSize(resized, player.roster.built))
    ? refuse('roster-size-mismatch', 'every roster must match the battle size')
    : null
}

function apply(state: BattleState, by: PlayerId, command: Command, seq: number, at: number) {
  // An event's organizer may reopen a battle without a seat in it, so this one needs no actor.
  if (command.kind === 'reopen-battle') return reopenBattle(state)
  if (command.kind === 'report-result') return reportResult(state, command.vp)
  if (command.kind === 'fix-battlefield') {
    state.deploymentId = command.patternId
    state.settings.terrainLayoutId = command.terrainLayoutId
    state.battlefieldFixed = true
    return
  }
  if (command.kind === 'fix-clock') {
    if (command.minutes) state.settings.clockLimitMinutes = command.minutes
    else delete state.settings.clockLimitMinutes
    state.clockFixed = command.minutes !== null
    return
  }
  const actor = state.players.find((candidate) => candidate.id === by)
  if (!actor) return
  if (
    state.settings.places &&
    'playerId' in command &&
    command.playerId &&
    !state.players.some((candidate) => candidate.id === command.playerId)
  )
    return
  const player = targetArmy(state, actor, command)

  switch (command.kind) {
    case 'select-mission':
      applyMissionSelection(state, player, command, seq)
      return
    case 'configure-battle': {
      if (missionsOpen(state)) return changeMissions(state, command)
      const missionPackChanged = state.settings.missionPackId !== command.missionPackId
      const places = command.places ?? state.settings.places
      state.settings = {
        limit: command.limit,
        ...(command.limit === null ? { sizeFromRosters: true } : {}),
        missionPackId: command.missionPackId,
        terrainLayoutId: command.terrainLayoutId,
        twistId: command.twistId,
        ...(command.twistId && command.twistPrimaries ? { twistPrimaries: true as const } : {}),
        ...(command.twistId && command.twistPrimaryId ? { twistPrimaryId: command.twistPrimaryId } : {}),
        teamBattle: command.teamBattle ?? false,
        playerCount: battleCapacity({ ...command, places }),
        ...(places ? { places } : {}),
        ...(command.armyPoints ? { armyPoints: command.armyPoints } : {}),
        ...(command.sharedArmyPoints ? { sharedArmyPoints: true } : {}),
        ...(command.sizeFromSides ? { sizeFromSides: true } : {}),
        ...(command.manual ? { manual: true } : {}),
        ...(command.clockLimitMinutes ? { clockLimitMinutes: command.clockLimitMinutes } : {}),
      }
      if (missionPackChanged) {
        state.deploymentId = null
        state.settings.terrainLayoutId = null
      }
      if (command.manual) {
        state.deploymentId = null
        state.attackerId = null
        state.sideDispositions = {}
        for (const candidate of state.players) applyPrep(candidate, null)
      }
      for (const candidate of state.players) {
        if (!state.settings.sizeFromRosters && candidate.roster?.built && !fitsBattleSize(state.settings, candidate.roster.built))
          detachRoster(state, candidate)
      }
      inferBattleSize(state)
      return
    }
    case 'reset-setup': {
      state.setupStep = 0
      state.setupChecked = []
      state.deployTicks = {}
      state.missionsTicked = false
      state.attackerId = null
      state.firstPlayerId = null
      state.sideDispositions = {}
      state.sideWarlords = {}
      if (!state.battlefieldFixed) {
        state.deploymentId = null
        state.settings.terrainLayoutId = null
      }
      state.settings.twistId = null
      delete state.settings.twistPrimaries
      delete state.settings.twistPrimaryId
      for (const seat of state.players) Object.assign(seat, freshPlayer(seat.id, seat.side, seat.automated))
      inferBattleSize(state)
      return
    }
    case 'set-setup-step': {
      state.setupStep = command.step
      return
    }
    case 'set-setup-checked': {
      if (command.tick) {
        tickOff(state, command.tick, command.checked)
        return
      }
      if (command.missions) {
        state.missionsTicked = command.checked
        return
      }
      const others = state.setupChecked.filter((step) => step !== command.step)
      state.setupChecked = command.checked ? [...others, command.step].toSorted((left, right) => left - right) : others
      return
    }
    case 'set-attacker': {
      state.attackerId = command.attackerId
      return
    }
    /** Logged rather than kept on the device that saw it, so every device shows the same roll-off. */
    case 'set-first-turn': {
      if (!state.firstPlayerId) {
        for (const candidate of state.players) {
          for (const unit of candidate.units) unit.deployedAtRollOff = unit.formation === 'battlefield'
        }
      }
      state.firstPlayerId = command.firstPlayerId
      return
    }
    case 'set-side-disposition': {
      state.sideDispositions[command.side] = command.disposition
      return
    }
    case 'set-side-warlord': {
      state.sideWarlords[command.side] = command.playerId
      return
    }
    case 'attach-roster': {
      if (state.status === 'setup') state.firstPlayerId = null
      const { built } = command.roster
      const picks = built && fieldedPicks(built)
      const fieldedBuilt = built && picks ? { ...built, picks } : built
      player.roster = {
        ...command.roster,
        ...(fieldedBuilt ? { built: fieldedBuilt } : {}),
        name: command.roster.name.trim(),
        fieldedAt: at,
      }
      player.rosterSeq = seq
      state.deployTicks = {}
      state.missionsTicked = false
      player.planReader = planReader(state, player.id, by, command.roster)
      // A replaced list is a different army, so nothing about the old one survives.
      const fielded = fieldedUnits(command.roster.built?.units ?? [])
      // A list corrected mid-battle has already deployed, so where it starts no longer applies.
      player.units = state.status === 'setup' ? startingEmbarks(fielded) : fielded
      delete player.planPlaced
      // A unit's own uses name it by its place in the list, which a corrected list can give another unit.
      player.choiceUses = player.choiceUses.filter((use) => use.unitKey === undefined)
      if (command.prep !== undefined && !state.settings.manual) applyPrep(player, command.prep)
      // Absent from older logs, which must not fold into a bonus nobody claimed.
      if (command.painted !== undefined) player.painted = command.painted
      if (state.status === 'setup') {
        state.deploymentId = null
        state.settings.terrainLayoutId = null
      }
      inferBattleSize(state)
      return
    }
    case 'detach-roster': {
      detachRoster(state, player)
      inferBattleSize(state)
      return
    }
    case 'set-battle-group':
      state.groupId = command.groupId
      return
    case 'appoint-referee':
      state.refereeId = command.refereeId
      return
    case 'lock-sealed-event-rosters': {
      state.sealedEventToken = command.sealedEventToken
      state.eventToken = command.eventToken ?? null
      if (command.dispositions) {
        for (const { side, disposition } of command.dispositions) state.sideDispositions[side] = disposition
        state.dispositionsSealed = true
      }
      if (command.warlords) {
        for (const { side, playerId } of command.warlords) state.sideWarlords[side] = playerId
        state.warlordsSealed = true
      }
      return
    }
    case 'set-unit':
    case 'wound-unit':
    case 'damage-unit': {
      const unit = player.units.find((candidate) => candidate.key === command.unitKey)
      if (!unit) return
      const fallen = unit.destroyed
      Object.assign(unit, casualtyOutcome(unit, command))
      if (unit.destroyed !== fallen) unit.destroyedSeqs = [...(unit.destroyedSeqs ?? []), seq]
      disembarkPassengers(player.units, unit)
      return
    }
    case 'deploy-unit': {
      for (const unit of attachedUnits(player.units, command.unitKey)) {
        Object.assign(unit, changedFormation(unit, command.deployed ? 'battlefield' : 'strategic-reserves'))
      }
      return
    }
    case 'set-unit-formation': {
      const attached = attachedUnits(player.units, command.unitKey)
      const redeployed = redeploysToReserves(state, attached, command.formation)
      for (const unit of attached) {
        const repositioned = state.status === 'playing' && command.formation === 'strategic-reserves' && onTheTable(unit)
        Object.assign(unit, changedFormation(unit, command.formation, redeployed, command.transportKey))
        if (repositioned) unit.repositioned = true
        else if (command.formation === 'battlefield') delete unit.repositioned
      }
      return
    }
    case 'use-starting-plan': {
      for (const { unitKey, formation, transportKey } of command.placements)
        for (const unit of attachedUnits(player.units, unitKey)) Object.assign(unit, changedFormation(unit, formation, false, transportKey))
      player.planPlaced = command.placements.map((placement) => placement.unitKey)
      return
    }
    case 'split-unit': {
      const original = fieldedOriginal(player, command.unitKey)
      if (original) player.units = unitsAfterSplit(state, player, original, command.split)
      return
    }
    case 'pick-unit-grant': {
      const attached = attachedUnits(player.units, command.unitKey)
      const ability = attached.flatMap((unit) => unit.grantPicks ?? []).find((pick) => pick.rule === command.rule)?.ability
      if (!ability) return
      for (const unit of attached) {
        const held = unit.picked?.find((pick) => pick.rule === command.rule)
        if (command.picked && !held) {
          grantDeployment(unit, command.rule, ability)
        } else if (!command.picked && held) {
          // Another pick for the same ability keeps it, and now stands for having added it.
          const other = unit.picked!.find((pick) => pick !== held && pick.ability === ability)
          unit.picked = unit.picked!.flatMap((pick) =>
            pick === held ? [] : pick === other && held.added ? [{ ...pick, added: true }] : [pick],
          )
          if (held.added && !other) giveDeployment(unit, ability, false)
        }
      }
      return
    }
    case 'set-painted': {
      player.painted = command.painted
      return
    }
    case 'use-army-choice': {
      applyArmyChoice(state, player, command)
      return
    }
    case 'set-deployment': {
      if (state.deploymentId !== command.patternId) state.settings.terrainLayoutId = null
      state.deploymentId = command.patternId
      return
    }
    case 'set-battlefield': {
      state.deploymentId = command.patternId
      state.settings.terrainLayoutId = command.terrainLayoutId
      return
    }
    case 'set-prep': {
      if (state.status === 'playing' && canRepairPlayingPrep(player, command)) repairPrep(player, command)
      else applyPrep(player, command)
      if (command.deals && missionsOpen(state)) dealMissions(state, command.deals)
      if (state.status === 'playing' && sameSide(state, state.activePlayerId, player.id)) state.drawAcknowledged = false
      return
    }
    case 'use-stratagem': {
      const stratagem = player.stratagems.find((candidate) => candidate.key === command.key)
      if (!stratagem) return
      const using = command.ruleUse && stratagemRuleOf(state, player.side, stratagem, commandTarget(command, by), command.ruleUse)
      applyStratagemUse(state, player, stratagem, seq, command.cp, command.missed, using)
      return
    }
    case 'use-new-orders': {
      // A command from before the rule replaced the card spends that card.
      const stratagem =
        command.stratagemKey === undefined ? NEW_ORDERS : player.stratagems.find((candidate) => candidate.key === command.stratagemKey)
      if (!stratagem) return
      applyStratagemUse(state, player, stratagem, seq, command.cp)
      if (!player.secondariesDrawnThisTurn.includes(command.secondaryKey)) player.additionalSecondaryDrawsThisTurn += 1
      player.secondaryStatus = { ...player.secondaryStatus, [command.secondaryKey]: 'discarded' }
      player.secondariesDrawnThisTurn = player.secondariesDrawnThisTurn.filter((key) => key !== command.secondaryKey)
      player.secondariesToReview = player.secondariesToReview.filter((key) => key !== command.secondaryKey)
      const key = drawCard(state, player, command.secondary, seq)
      player.secondariesDrawnThisTurn.push(key)
      player.secondariesToReview.push(key)
      state.drawAcknowledged = false
      return
    }
    case 'score-secondary': {
      applySecondaryScore(player, command.key, command.delta, state.round)
      return
    }
    case 'score-settlement': {
      // The second player passing the turn has already moved the battle out of the round this payout belongs to.
      const round = pointsRound(state, command)
      for (const score of command.scores) {
        if (score.category === 'primary') {
          player.primary += score.delta
          player.finalPrimary += score.final?.delta ?? 0
          player.primaryByRound[round - 1] = (player.primaryByRound[round - 1] ?? 0) + score.delta
          continue
        }
        applySecondaryScore(player, score.key, score.delta, round)
        if (score.status) {
          player.secondaryStatus = { ...player.secondaryStatus, [score.key]: score.status }
        }
      }
      if (state.advanceRequested && !command.missed) state.scoringAcknowledged = true
      return
    }
    case 'set-secondary-status': {
      // A card put back the moment it is drawn never occupied one of this turn's two draws.
      const wasActive = (player.secondaryStatus[command.key] ?? 'active') === 'active'
      player.secondaryStatus = { ...player.secondaryStatus, [command.key]: command.status }
      if (wasActive && command.status !== 'active') {
        player.secondariesDrawnThisTurn = player.secondariesDrawnThisTurn.filter((key) => key !== command.key)
        player.secondariesToReview = player.secondariesToReview.filter((key) => key !== command.key)
      }
      return
    }
    case 'draw-secondary': {
      const key = drawCard(state, player, command.secondary, seq)
      player.secondariesDrawnThisTurn = [...player.secondariesDrawnThisTurn, key]
      player.secondariesToReview = [...player.secondariesToReview, key]
      state.drawAcknowledged = false
      return
    }
    case 'draw-secondaries': {
      for (const drawn of command.secondaries) drawCard(state, player, drawn, seq)
      player.secondariesDrawnThisTurn = [...player.secondariesDrawnThisTurn, ...command.secondaries.map((drawn) => drawn.key)]
      player.secondariesToReview = [...player.secondariesToReview, ...command.secondaries.map((drawn) => drawn.key)]
      state.drawAcknowledged = false
      return
    }
    case 'acknowledge-draw': {
      state.drawAcknowledged = true
      player.secondariesToReview = []
      return
    }
    case 'acknowledge-scoring': {
      if (state.settings.missionsLater) return
      state.scoringAcknowledged = true
      return
    }
    case 'select-secret':
      drawCard(state, player, command.secondary, seq)
      return
    case 'reveal-secret':
      return
    case 'begin-battle': {
      state.status = 'playing'
      state.round = 1
      state.firstPlayerId = command.firstPlayerId
      // A duel of faction-only armies may start without a Defender, so it has no Attacker; every other battle folds one from the first
      // turn.
      state.attackerId =
        command.attackerId ?? state.attackerId ?? (command.missions || rosterlessDuel(state) ? null : command.firstPlayerId)
      if (command.missions) state.begunOpen = true
      // A battle its table chose to track by hand stays so, whichever way it begins.
      if (command.missions === 'later' && !state.settings.manual) {
        state.settings = { ...state.settings, manual: true, missionsLater: true }
        // Primaries are recorded only as they are dealt, against the armies and pack the battle then has.
        for (const seated of state.players) seated.primaryCard = null
      }
      state.result = null
      enterTurn(state, command.firstPlayerId, null, seq)
      state.cpGainsReached = []
      startMoments(state, 'round')
      return
    }
    case 'adjust-cp': {
      adjustCp(state, player, command)
      return
    }
    case 'resolve-tactical-hand': {
      const keys = command.keys ?? []
      player.secondaryStatus = {
        ...player.secondaryStatus,
        ...Object.fromEntries(keys.map((key) => [key, 'discarded' as const])),
      }
      if (command.gainCp) adjustCp(state, player, { delta: 1 })
      return
    }
    case 'score': {
      player[command.category] += command.delta
      const ledger = command.category === 'primary' ? player.primaryByRound : player.secondaryByRound
      ledger[state.round - 1] = (ledger[state.round - 1] ?? 0) + command.delta
      return
    }
    case 'correct-player': {
      const namedTarget = state.players.find((candidate) => candidate.id === command.playerId)
      if (!namedTarget) return
      const target = sideCaptain(state, namedTarget.side)
      target[command.resource] += command.delta
      target.corrections[command.resource] += command.delta
      if (command.resource === 'cp') {
        if (state.round) target.cpByRound[state.round - 1] = target.cp
      } else {
        const ledger = command.resource === 'primary' ? target.primaryByRound : target.secondaryByRound
        const round = Math.max(0, state.round - 1)
        ledger[round] = (ledger[round] ?? 0) + command.delta
        const corrections = command.resource === 'primary' ? target.correctionByRound.primary : target.correctionByRound.secondary
        corrections[round] = (corrections[round] ?? 0) + command.delta
      }
      return
    }
    case 'settle-opponent-turn': {
      state.pendingSettlement = null
      if (state.completionPending) {
        state.completionPending = false
        finishBattle(state, { reason: 'completed', concededBy: null })
      }
      return
    }
    case 'request-advance': {
      // Undo passes over a request, so taking back the dealt cards can leave one with nothing to review.
      if (state.settings.missionsLater) return
      state.advanceRequested = true
      state.scoringAcknowledged = false
      return
    }
    case 'cancel-advance': {
      state.advanceRequested = false
      state.scoringAcknowledged = false
      return
    }
    case 'advance': {
      state.advanceRequested = false
      state.scoringAcknowledged = false
      // A reaction's clock never carries into the next phase.
      state.clockSide = null
      const next = PHASES.indexOf(state.phase) + 1
      if (next < PHASES.length) {
        if (state.phase === 'command' && state.pendingSettlement?.playerId === player.id) state.pendingSettlement = null
        reachMoment(state, 'phase-end', state.phase, sideInTurn(state))
        state.phase = PHASES[next]!
        startMoments(state, 'phase')
        return
      }
      const advancingPlayer = command.playerId ? player.id : by
      const opponent = state.players.find((candidate) => !sameSide(state, candidate.id, advancingPlayer))
      const endsFirstTurn = command.playerId
        ? sameSide(state, advancingPlayer, state.firstPlayerId ?? '')
        : advancingPlayer === state.firstPlayerId
      if (endsFirstTurn && opponent) {
        enterTurn(state, opponent.id, state.round, seq)
        startMoments(state, 'turn')
        return
      }
      if (state.round === BATTLE_ROUNDS) {
        if ((endsFirstTurn && !opponent) || state.settings.manual) {
          finishBattle(state, { reason: 'completed', concededBy: null })
          return
        }
        const firstPlayer = state.players.find((candidate) => sameSide(state, candidate.id, state.firstPlayerId ?? ''))
        if (firstPlayer) state.pendingSettlement = { playerId: sideCaptain(state, firstPlayer.side).id, round: state.round }
        state.completionPending = true
        return
      }
      const endedRound = state.round
      state.round++
      state.cpGainsReached = []
      if (state.firstPlayerId) {
        enterTurn(state, state.firstPlayerId, endedRound, seq)
        startMoments(state, 'round')
      }
      return
    }
    case 'end-battle': {
      state.advanceRequested = false
      state.scoringAcknowledged = false
      state.completionPending = false
      finishBattle(state, { reason: command.reason ?? 'finished-early', concededBy: command.concededBy ?? null })
      return
    }
    case 'add-note':
      return
    case 'pause-clock': {
      state.clockPaused = true
      return
    }
    case 'resume-clock': {
      state.clockPaused = false
      return
    }
    case 'switch-clock': {
      state.clockSide = command.side
      return
    }
    case 'undo': {
      // Never applied: the fold skips what an undo names.
      return
    }
    default: {
      const unhandled: never = command
      throw new Error(`unknown command ${JSON.stringify(unhandled)}`)
    }
  }
}

function applySecondaryScore(player: PlayerState, key: string, delta: number, round: number) {
  player.scored = { ...player.scored, [key]: (player.scored[key] ?? 0) + delta }
  player.secondary = Object.values(player.scored).reduce(
    (total, points) => total + points,
    player.corrections.secondary + (player.handScored?.secondary ?? 0),
  )
  const rounds = [...(player.scoredByRound[key] ?? Array(BATTLE_ROUNDS).fill(0))]
  rounds[round - 1] = (rounds[round - 1] ?? 0) + delta
  player.scoredByRound = { ...player.scoredByRound, [key]: rounds }
  player.secondaryByRound[round - 1] = (player.secondaryByRound[round - 1] ?? 0) + delta
}

const tickedUnit = (state: BattleState, { playerId, key }: NonNullable<SetupTick['unit']>) =>
  attachedUnits(state.players.find((player) => player.id === playerId)?.units ?? [], key)

export function deployStepsTicked({ deployTicks }: BattleState): Record<DeployStep, boolean> {
  const { reserves = false, deploy = false, moves = false } = deployTicks
  return { reserves, deploy, moves }
}

function tickOff(state: BattleState, { part, unit }: SetupTick, checked: boolean) {
  const ticks = state.deployTicks
  if (!unit) {
    if (checked) ticks[part] = true
    else delete ticks[part]
    return
  }
  for (const member of tickedUnit(state, unit)) {
    if (checked) member.placed = true
    else delete member.placed
  }
  // Deployment ticked off with this unit down no longer holds once it comes up.
  if (!checked) delete ticks.deploy
}

function detachRoster(state: BattleState, player: PlayerState) {
  state.firstPlayerId = null
  state.deploymentId = null
  state.settings.terrainLayoutId = null
  delete state.sideDispositions[player.side]
  delete state.sideWarlords[player.side]
  player.roster = null
  player.units = []
  state.deployTicks = {}
  state.missionsTicked = false
  delete player.planPlaced
  player.painted = false
  applyPrep(player, null)
}

function changeMissions(state: BattleState, command: Extract<Command, { kind: 'configure-battle' }>) {
  const { twistPrimaries: _primaries, twistPrimaryId: _primary, ...kept } = state.settings
  const packChanged = kept.missionPackId !== command.missionPackId
  const named = kept.limit === null && command.limit !== null
  if (named) delete kept.sizeFromRosters
  state.settings = {
    ...kept,
    ...(named ? { limit: command.limit } : {}),
    missionPackId: command.missionPackId,
    twistId: command.twistId,
    ...(command.twistId && command.twistPrimaries ? { twistPrimaries: true as const } : {}),
    ...(command.twistId && command.twistPrimaryId ? { twistPrimaryId: command.twistPrimaryId } : {}),
  }
  if (packChanged) {
    state.missionsTicked = false
    state.deploymentId = null
    state.settings.terrainLayoutId = null
  }
}

/** Worth reviewing only while discarding can still gain the round's CP, or a card must go for its lost beacon. */
function tacticalHandToReview(state: BattleState, player: PlayerState) {
  if (player.secondaryMode !== 'tactical') return false
  const active = activeTacticalSecondaries(player)
  if (!active.length) return false
  return state.settings.manual === true || !bonusCpRefusal(player, state.round, 1) || active.some((card) => beaconLost(player, card.key))
}

export function pointsRound(state: BattleState, command: Extract<Command, { kind: 'score-settlement' }>): number {
  return command.missed?.round ?? command.round ?? state.round
}

type ReportedFrom = {
  status: BattleState['status']
  activePlayerId: PlayerId | null
  seats: Pick<PlayerState, 'primary' | 'secondary' | 'painted'>[]
}

/** It replaces what was tracked and earns no battle-ready bonus on top. */
function reportResult(state: BattleState, vp: Record<PlayerId, number>) {
  state.beforeReport = {
    status: state.status,
    activePlayerId: state.activePlayerId,
    seats: state.players.map(({ primary, secondary, painted }) => ({ primary, secondary, painted })),
  }
  for (const player of state.players) Object.assign(player, { primary: vp[player.id]!, secondary: 0, painted: false })
  finishBattle(state, { reason: 'reported', concededBy: null })
}

function reopenBattle(state: BattleState) {
  if (state.beforeReport) {
    const { status, activePlayerId, seats } = state.beforeReport
    for (const [at, player] of state.players.entries()) Object.assign(player, seats[at])
    state.status = status
    state.activePlayerId = activePlayerId
    state.result = null
    state.beforeReport = null
    return
  }
  state.advanceRequested = false
  state.scoringAcknowledged = false
  state.completionPending = false
  state.status = 'playing'
  state.result = null
  state.activePlayerId = state.resumePlayerId ?? state.firstPlayerId
  state.clockPaused = false
}

/** Remembers whose turn it was, so reopening resumes there. */
function finishBattle(state: BattleState, result: NonNullable<BattleState['result']>) {
  state.status = 'finished'
  state.result = result
  state.resumePlayerId = state.activePlayerId
  state.activePlayerId = null
  state.clockSide = null
}

/** Null outside play. */
export function clockSide(state: BattleState): number | null {
  if (state.status !== 'playing' || state.completionPending) return null
  return state.clockSide ?? state.players.find((candidate) => candidate.id === state.activePlayerId)?.side ?? null
}

function drawCard(state: BattleState, player: PlayerState, card: Secondary, seq: number): string {
  const secondary = { ...(player.secondaryDeck?.find((candidate) => candidate.key === card.key) ?? card) }
  player.secondaries.push(secondary)
  player.secondaryDrawSeq[secondary.key] = seq
  const now = playedMoment(state)
  if (now) player.secondaryDrawnAt[secondary.key] = momentOrder(state, now)
  player.secondaryStatus = { ...player.secondaryStatus, [secondary.key]: 'active' }
  return secondary.key
}

function enterTurn(state: BattleState, playerId: PlayerId, settlementRound: number | null, seq: number) {
  state.activePlayerId = playerId
  state.turnSeq = seq
  state.phase = 'command'
  const activeSide = state.players.find((candidate) => candidate.id === playerId)?.side
  const player = activeSide === undefined ? undefined : sideCaptain(state, activeSide)
  if (player) {
    for (const saved of player.missionSelections) {
      if (saved.selection.kind === 'punishment' || saved.selection.kind === 'guards') saved.expired = true
    }
    state.pendingSettlement = settlementRound === null || state.settings.manual ? null : { playerId: player.id, round: settlementRound }
    state.drawAcknowledged = false
    for (const side of state.settings.manual ? [] : new Set(state.players.map((candidate) => candidate.side))) {
      const resources = sideCaptain(state, side)
      resources.cp += COMMAND_PHASE_CP
      resources.cpGained += COMMAND_PHASE_CP
      resources.cpByRound[state.round - 1] = resources.cp
    }
    player.secondariesDrawnThisTurn = []
    player.additionalSecondaryDrawsThisTurn = 0
    player.secondariesToReview = []
  }
}

function inferBattleSize(state: BattleState) {
  if (!state.settings.sizeFromRosters || !setupOpen(state)) return
  state.settings.limit = rosterBattleFormat(state).limit
}

/** Each placement is judged with those before it made, as the player's screen worked them out. */
function startingPlanRefusal(state: BattleState, player: PlayerState, placements: readonly Placement[]): Refusal | null {
  let now: Parameters<typeof withPlacement>[0] = state
  let army: Parameters<typeof withPlacement>[1] = player
  for (const placement of placements) {
    if (attachedUnits(army.units, placement.unitKey)[0]?.key !== placement.unitKey)
      return refuse('unknown-unit', 'that is not one of your units')
    const refusal = unitFormationRefusal(now, army, placement)
    if (refusal) return refusal
    ;({ state: now, player: army } = withPlacement(now, army, placement))
  }
  return null
}

/** Why a rule cannot pick this attached unit, or why taking the pick back would leave a formation only the pick allowed. */
export function grantPickRefusal(
  player: Pick<PlayerState, 'units'>,
  attached: readonly UnitState[],
  command: Extract<Command, { kind: 'pick-unit-grant' }>,
) {
  const offered = attached.flatMap((unit) => unit.grantPicks ?? []).find((pick) => pick.rule === command.rule)
  if (!offered) return refuse('grant-unavailable', `${command.rule} cannot pick that unit`)
  const pickedHere = attached.some((unit) => unit.picked?.some((pick) => pick.rule === command.rule))
  if (command.picked) {
    if (pickedHere || offered.count === undefined) return null
    const hosts = new Set(
      player.units
        .filter((unit) => unit.picked?.some((pick) => pick.rule === command.rule))
        .map((unit) => attachedHost(player.units, unit).key),
    )
    return hosts.size >= offered.count ? refuse('grant-limit', `${command.rule} picks at most ${offered.count}`) : null
  }
  if (
    offered.ability === 'deep-strike' &&
    attached.some(
      (unit) =>
        unit.formation === 'deep-strike' &&
        unit.picked?.some((pick) => pick.rule === command.rule && pick.added) &&
        !unit.picked.some((pick) => pick.rule !== command.rule && pick.ability === 'deep-strike'),
    )
  )
    return refuse('formation-unsupported', 'set the unit up elsewhere before taking back the Deep Strike it was picked for')
  return null
}

/** The unit both halves of a split one were fielded as. */
const fieldedOriginal = (player: Pick<PlayerState, 'roster'>, unitKey: string) =>
  player.roster?.built?.units.find((unit) => unit.key === unitKey)

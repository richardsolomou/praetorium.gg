import { DETACHMENTS_MAX, ROSTER_NAME_MAX_LENGTH } from './battleFormat'

/** Sized for every detachment an army fields joined together, since a pool over the limit is refused outright. */
export const STRATAGEM_SOURCE_MAX_LENGTH = DETACHMENTS_MAX * (ROSTER_NAME_MAX_LENGTH + 3)

export const ROSTER_MAX_LENGTH = 20_000

export const JOIN_ROLES = ['leader', 'support', 'joins'] as const
export type JoinRole = (typeof JOIN_ROLES)[number]

/** Bounds the number only; the sections themselves belong to the interface. */
export const SETUP_STEP_MAX = 9

/** What the table does with the models once the armies are in; the battle can't tell it is finished, so a player ticks it off. */
export const DEPLOY_STEPS = ['reserves', 'deploy', 'moves'] as const
export type DeployStep = (typeof DEPLOY_STEPS)[number]

/** The storage bound rather than the rule: older logs hold six, so lowering it would make them unreadable. */
export const SECONDARIES_MAX = 6
export const SECONDARY_HISTORY_MAX = 30
export const SCORE_SETTLEMENT_MAX = SECONDARY_HISTORY_MAX + 1

/** A card's payouts differ between the two. */
export type SecondaryMode = 'fixed' | 'tactical'

export const SECONDARY_MODES: SecondaryMode[] = ['tactical', 'fixed']

/** It joins the report every reader of the battle sees. */
export const NOTE_MAX_LENGTH = 500

export const BATTLE_STATUSES = ['setup', 'playing', 'finished'] as const
export type BattleStatus = (typeof BATTLE_STATUSES)[number]

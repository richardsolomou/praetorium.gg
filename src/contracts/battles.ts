export type BattlesCursor = { at: number; id: string }

export const REPLAY_BATCH_SIZE = 20

/** Never a stored battle's, which are random, so anything keyed by it stays the sample's own. */
export const SAMPLE_BATTLE_TOKEN = 'sample'

/** More than a whole game takes. */
export const SAMPLE_COMMAND_LIMIT = 300

/** They belong to no account: the visitor plays the first and answers for the second. */
export const SAMPLE_SEATS = ['00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002'] as const

/** So nothing about it leads to a profile or is kept against an account. */
export const isSampleSeat = (playerId: string) => (SAMPLE_SEATS as readonly string[]).includes(playerId)

/** Undefined for the sample battle, which has no stored parts. */
export const storedBattleToken = (token: string) => (token === SAMPLE_BATTLE_TOKEN ? undefined : token)

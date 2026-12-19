export type BattlesCursor = { at: number; id: string }

export const REPLAY_BATCH_SIZE = 20

/** The sample battle's token: never a stored battle's, which are random, so anything keyed by it stays the sample's own. */
export const SAMPLE_BATTLE_TOKEN = 'sample'

/** How many commands a visitor can play on the sample battle before starting it over: more than a whole game takes. */
export const SAMPLE_COMMAND_LIMIT = 300

/** The sample battle's seats, which belong to no account: the visitor plays the first and answers for the second. */
export const SAMPLE_SEATS = ['00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002'] as const

/** Whether a seat is the sample battle's, so nothing about it leads to a profile or is kept against an account. */
export const isSampleSeat = (playerId: string) => (SAMPLE_SEATS as readonly string[]).includes(playerId)

/** The token to read a battle's stored parts by, such as its frozen armies, or undefined for the sample battle, which has none. */
export const storedBattleToken = (token: string) => (token === SAMPLE_BATTLE_TOKEN ? undefined : token)

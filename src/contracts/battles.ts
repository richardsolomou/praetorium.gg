export type BattlesCursor = { at: number; id: string }

export const REPLAY_BATCH_SIZE = 20

/** The sample battle's token: never a stored battle's, which are random, so anything keyed by it stays the sample's own. */
export const SAMPLE_BATTLE_TOKEN = 'sample'

/** How many commands a visitor can play on the sample battle before starting it over: more than a whole game takes. */
export const SAMPLE_COMMAND_LIMIT = 300

/** The token to read a battle's stored parts by, such as its frozen armies, or undefined for the sample battle, which has none. */
export const storedBattleToken = (token: string) => (token === SAMPLE_BATTLE_TOKEN ? undefined : token)

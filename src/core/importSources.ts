/**
 * Each tracker names players by its own account id. Nothing imports from BattleBase any more, but the battles and accounts
 * stored from it keep its key.
 */
export const IMPORT_SOURCES = ['battlebase', 'bcp'] as const
export type ImportSource = (typeof IMPORT_SOURCES)[number]

/** Keys both the battles a player sat in and the Praetorium account they proved is theirs. */
export const externalPlayerKey = (source: ImportSource, playerId: string) => JSON.stringify([source, playerId])

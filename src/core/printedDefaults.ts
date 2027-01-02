import type { BuiltRoster } from './battle'
import type { RosterPick } from './roster'

/** Marks units saved before a printed default won, so each choice never made keeps its cheapest option. */
export const flooredPicks = <T extends RosterPick>(picks: readonly T[]): T[] =>
  picks.map((pick) => (pick.floor ? pick : { ...pick, floor: true }))

/** A list fielded before choices started on their printed default keeps the cheapest of each it never made. */
export const fieldedPicks = (built: Pick<BuiltRoster, 'picks' | 'printedDefaults'>) =>
  built.picks && !built.printedDefaults ? flooredPicks(built.picks) : built.picks

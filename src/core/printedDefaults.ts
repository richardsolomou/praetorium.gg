import type { RosterPick } from './roster'

/** Marks units saved before a printed default won, so each choice never made keeps its cheapest option. */
export const flooredPicks = <T extends RosterPick>(picks: readonly T[]): T[] =>
  picks.map((pick) => (pick.floor ? pick : { ...pick, floor: true }))

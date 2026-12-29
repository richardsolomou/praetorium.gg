import { ABANDONED_AFTER, beingPlayed, underWay, type Battle } from '../battles/battle'

/** Home shows a couple of each, and the Battles page has the rest. */
const SHOWN = 2

/** What Home makes of a player's battles, newest first: the game being played leads, and the others under way wait below it. */
export function homeBattles(battles: readonly Battle[], now: number) {
  const live = battles.find((battle) => beingPlayed(battle, now))
  return {
    live,
    going: battles.filter((battle) => battle !== live && underWay(battle, now - ABANDONED_AFTER)).slice(0, SHOWN),
    finished: battles.filter((battle) => battle.status === 'finished').slice(0, SHOWN),
  }
}

import { isPracticeSeat } from '../../../core/newBattle'
import type { battlesFrom } from '../../queries'

export type Battle = ReturnType<typeof battlesFrom>[number]

/** An unfinished game untouched this long is over in all but name, so nothing leads with it. */
export const ABANDONED_AFTER = 14 * 24 * 60 * 60 * 1_000

export const underWay = (battle: Battle, since: number) => battle.status !== 'finished' && battle.lastActivity > since

/** How long a game in progress goes untouched before it reads as unfinished rather than live. */
const UNFINISHED_AFTER = 2 * 60 * 60 * 1_000

export const beingPlayed = (battle: Pick<Battle, 'status' | 'lastActivity'>, now: number) =>
  battle.status === 'playing' && now - battle.lastActivity < UNFINISHED_AFTER

/** Only a practice battle ends at the score it has; any other ends after its last turn or by a concession. */
export const mayEndPractice = (battle: Battle, viewerId?: string) =>
  battle.status === 'playing' && Boolean(viewerId && battle.playerIds.includes(viewerId)) && battle.playerDetails.some(isPracticeSeat)

import type { battlesFrom } from '../../queries'

export type Battle = ReturnType<typeof battlesFrom>[number]

/** An unfinished game untouched this long is over in all but name, so nothing leads with it. */
export const ABANDONED_AFTER = 14 * 24 * 60 * 60 * 1_000

export const underWay = (battle: Battle, since: number) => battle.status !== 'finished' && battle.lastActivity > since

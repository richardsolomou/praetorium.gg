import { ROSTER_FIGURES, type RosterFigure } from './rosterStats'

/** One list's figures. */
export type ListFigures = Record<RosterFigure, number>
/** Where the lists sit in one figure: `low` to `high` holds at least the middle half of them, each a value some list has. */
export type ListSpread = { min: number; low: number; high: number; max: number }

/** Below this many lists, one list more or less moves the middle half too far for it to say anything. */
export const COMPARED_LISTS_MIN = 10

/** Each figure's spread over the lists, null where there are too few of them to compare with. */
export function listSpreads(lists: readonly ListFigures[]): Record<RosterFigure, ListSpread> | null {
  if (lists.length < COMPARED_LISTS_MIN) return null
  const quarter = Math.ceil(lists.length / 4)
  const spread = (figure: RosterFigure): ListSpread => {
    const values = lists.map((list) => list[figure]).toSorted((left, right) => left - right)
    return { min: values[0]!, low: values[quarter - 1]!, high: values.at(-quarter)!, max: values.at(-1)! }
  }
  return Object.fromEntries(ROSTER_FIGURES.map((figure) => [figure, spread(figure)])) as Record<RosterFigure, ListSpread>
}

/** Where a value sits among the lists. Outside the middle half, at least three in four of them are strictly the other side of it. */
export type Placing = 'below-all' | 'below-most' | 'middle' | 'above-most' | 'above-all'

export function placingAmong(value: number, { min, low, high, max }: ListSpread): Placing {
  if (value < min) return 'below-all'
  if (value > max) return 'above-all'
  if (value < low) return 'below-most'
  return value > high ? 'above-most' : 'middle'
}

import type { RosterPick } from '../../../core/roster'
import { pricedCustom } from '../../../core/customUnits'
import { withHeldVs } from '../../../core/savedPicks'
import { savedCustom } from './customUnitPicks'

/** `key` is this session's own numbering, which tells two copies of a datasheet apart and never leaves the browser. */
export type KeyedPick = RosterPick & { key: number }

/**
 * Written out field by field because the shape is also the pricing cache key, shared by a route prefetch and the
 * builder; nicknames, notes, where units start and custom ability text are left out as they change no price.
 */
const construction = ({
  entryId,
  catalogueId,
  models,
  choices,
  spreads,
  toggles,
  attachedTo,
  floor,
  vs,
  rulesVersion,
  frozen,
  custom,
}: RosterPick): RosterPick => ({
  entryId,
  catalogueId,
  models,
  choices,
  spreads,
  toggles,
  attachedTo,
  floor,
  vs,
  rulesVersion,
  // The unit as last built: pricing reads it once the catalogue can't build the pick, and every save must keep it.
  frozen,
  custom: pricedCustom(custom),
})

/** Each pick as it is priced and shown: a translation it was served stands in for the `vs` it lacks. */
export const normalisePicks = (picks: readonly RosterPick[]): RosterPick[] => picks.map((pick) => construction(withHeldVs(pick)))

/**
 * A saved row keeps annotations and the whole customisation, and a pick's served translation as its own `vs`, so the
 * list reads the same once the save dates it past the copy the translations read.
 */
export const annotatedPicks = (picks: readonly RosterPick[]): RosterPick[] =>
  normalisePicks(picks).map((pick, at) => ({
    ...pick,
    embarkedIn: picks[at]?.embarkedIn,
    startsIn: picks[at]?.startsIn,
    redeploys: picks[at]?.redeploys,
    nickname: picks[at]?.nickname,
    note: picks[at]?.note,
    custom: savedCustom(picks[at]?.custom),
  }))

/** Session keys resolved to the positions a saved list counts in. */
const withPositions = (picks: readonly KeyedPick[]): RosterPick[] => {
  const position = (key: number | undefined) => {
    const at = key === undefined ? -1 : picks.findIndex((candidate) => candidate.key === key)
    return at < 0 ? undefined : at
  }
  return picks.map((pick) =>
    pick.attachedTo === undefined && pick.embarkedIn === undefined
      ? pick
      : { ...pick, attachedTo: position(pick.attachedTo), embarkedIn: position(pick.embarkedIn) },
  )
}

export const positionedPicks = (picks: readonly KeyedPick[]): RosterPick[] => normalisePicks(withPositions(picks))
export const positionedAnnotatedPicks = (picks: readonly KeyedPick[]): RosterPick[] => annotatedPicks(withPositions(picks))

/** The priced units at their picks' places, leaving a gap at a pick the price could not build. */
export function unitsByPick<T extends { key: number }>(units: readonly T[], picks: number) {
  const placed: (T | undefined)[] = Array.from({ length: picks })
  for (const unit of units) if (unit.key < picks) placed[unit.key] = unit
  return placed
}

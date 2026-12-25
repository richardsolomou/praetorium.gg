import type { RosterPick } from '../../../core/roster'
import { changedDraftSpreadCounts, changedDraftVsCounts, withDraftSpreadCounts } from './builder/loadoutModel'
import { draftModelKinds } from './builder/usePicks'
import type { useRosterPrice } from './useRosterPrice'

type PricedUnit = ReturnType<typeof useRosterPrice>['units'][number]

/** A priced unit with the choices its pick has since been given, so a press shows before the list is priced again. */
export const draftedUnit = (
  unit: PricedUnit,
  pick: RosterPick,
  { models, evaluated, repricing }: { models: number | undefined; evaluated: RosterPick | null; repricing: boolean },
) => ({
  ...unit,
  size: { ...unit.size, models: models ?? unit.size.models },
  // A VS pick's model cards are drawn from its draft too, so wargear a press replaces leaves them at once.
  models: (repricing && draftModelKinds(pick, unit)) || unit.models,
  // Pending counts build on the draft; the evaluated allocation wins once it arrives because changing one group can rebalance another.
  choices: withDraftSpreadCounts(
    unit.choices.map((choice) => ({
      ...choice,
      chosen: Object.hasOwn(pick.choices ?? {}, choice.key) ? (pick.choices?.[choice.key] ?? '') : choice.chosen,
    })),
    !repricing
      ? undefined
      : pick.vs && unit.vs
        ? changedDraftVsCounts(pick.vs, evaluated?.vs)
        : changedDraftSpreadCounts(pick.spreads, evaluated?.spreads),
  ),
  toggles: unit.toggles.map((toggle) => ({
    ...toggle,
    selected: Object.hasOwn(pick.toggles ?? {}, toggle.key) ? Boolean(pick.toggles?.[toggle.key]) : toggle.selected,
  })),
})

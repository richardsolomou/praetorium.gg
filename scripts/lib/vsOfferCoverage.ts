import { vsFirstPick, vsUnitChoices } from '../../src/core/unitChoices'
import type { VsDataDefinitions } from '../../src/core/vsDataConstruction'
import { optionRequirements, type VsRosterUnit } from '../../src/core/vsDataRoster'
import { vsResized, vsUnitOptions, vsUnitProblems, vsWithChoice } from '../../src/core/vsDataUnit'

/**
 * How much of a release's option choices a VS pick can take and the builder offers, for the loadout gate to report on
 * each pin. It proves that a choice is takeable on some pick VS Data's checker accepts, and offered by `vsUnitChoices`
 * (which the builder and `get_unit_options` read) on that pick: not that a player can reach that pick through the
 * builder's edits, which refuse some steps the search takes, nor that `get_unit_options` shows it, which reads only the
 * first pick.
 *
 * The search starts from the unit's first fielding at each size, opens each requirement of the option by one of its
 * choices (a choice the pick already holds keeps it open), then adds the choice or moves one selection of the option to
 * it. A uniform option's choice goes to every carrier that keeps no substitute, with its `uniformOptions` partners; a
 * substitute takes one carrier's place. Model counts stay as first fielded, so a choice only another model mix carries,
 * as a Paladin Ancient's banner, reads as not takeable. Each option's search tries at most `maxPicks` picks; one cut
 * short before it finds a pick is `unknown`, never not takeable.
 */
export type VsOfferCoverage = {
  units: number
  choices: number
  takeable: number
  offered: number
  untakeable: string[]
  unoffered: string[]
  /** Choices whose search was cut short at `maxPicks` before it found a pick: neither takeable nor shown not to be. */
  unknown: string[]
}

/** The most picks an option's search tries, opened requirements included. */
const MAX_PICKS = 200

export function vsOfferCoverage(definitions: VsDataDefinitions, search: { maxPicks?: number } = {}): VsOfferCoverage {
  const maxPicks = search.maxPicks ?? MAX_PICKS
  const clean = (pick: VsRosterUnit) => vsUnitProblems(definitions, pick).length === 0
  const held = (pick: VsRosterUnit, optionId: string, choice: string) => (pick.options?.[optionId]?.[choice] ?? 0) > 0

  /** The uniform option's `choice` on every carrier that keeps no substitute, with the substitutes it holds kept. */
  const whole = (pick: VsRosterUnit, optionId: string, choice: string) => {
    const option = vsUnitOptions(definitions, pick).find((candidate) => candidate.id === optionId)
    if (!option?.choices.some((candidate) => candidate.id === choice)) return pick
    const kept = Object.fromEntries(
      option.substitutes.flatMap((id) => (held(pick, optionId, id) ? [[id, pick.options![optionId]![id]!]] : [])),
    )
    const rest = option.bounds.max - Object.values(kept).reduce((total, n) => total + n, 0)
    return vsWithChoice(definitions, pick, optionId, { ...kept, [choice]: rest })
  }

  /** Every pick one more of `choice` in `optionId` makes. */
  const takes = (pick: VsRosterUnit, optionId: string, choice: string): VsRosterUnit[] => {
    const option = vsUnitOptions(definitions, pick).find((candidate) => candidate.id === optionId)
    if (!option?.open) return []
    if (option.uniform && !option.substitutes.includes(choice)) {
      let taken = whole(pick, optionId, choice)
      for (const entry of definitions.get('unit', pick.unit)?.data.uniformOptions ?? [])
        if (entry.includes(optionId)) for (const partner of entry.filter((id) => id !== optionId)) taken = whole(taken, partner, choice)
      return [taken]
    }
    const counts = { ...pick.options?.[optionId] }
    const moved = Object.entries(counts).flatMap(([other, n]) =>
      other !== choice && n > 0
        ? [vsWithChoice(definitions, pick, optionId, { ...counts, [other]: n - 1, [choice]: (counts[choice] ?? 0) + 1 })]
        : [],
    )
    return [vsWithChoice(definitions, pick, optionId, { ...counts, [choice]: (counts[choice] ?? 0) + 1 }), ...moved]
  }

  /**
   * The picks that open `optionId`: one choice of each requirement, through the requirements' own, at most `maxPicks`,
   * and whether any were left untried.
   */
  const opened = (pick: VsRosterUnit, optionId: string): { picks: VsRosterUnit[]; cut: boolean } => {
    let picks = [pick]
    let cut = false
    const data = definitions.get('roster-option', optionId)?.data
    // An army gate opens nothing a pick can take; it is read against the army the unit is built in.
    for (const requirement of data ? optionRequirements(data) : []) {
      const next: VsRosterUnit[] = []
      expanding: for (const current of picks) {
        const inner = opened(current, requirement.option)
        cut ||= inner.cut
        for (const choice of requirement.choices)
          for (const open of inner.picks)
            for (const taken of held(open, requirement.option, choice) ? [open] : takes(open, requirement.option, choice)) {
              if (next.length >= maxPicks) {
                cut = true
                break expanding
              }
              next.push(taken)
            }
      }
      picks = next
    }
    return { picks, cut }
  }

  const offered = (pick: VsRosterUnit, optionId: string, choice: string) => {
    const row = vsUnitChoices(definitions, pick)
      .find((candidate) => candidate.key === optionId)
      ?.options.find((candidate) => candidate.id === choice)
    return Boolean(row && (row.count > 0 || (row.max ?? 0) > row.count))
  }

  const coverage: VsOfferCoverage = { units: 0, choices: 0, takeable: 0, offered: 0, untakeable: [], unoffered: [], unknown: [] }
  const units = definitions
    .all('unit')
    .filter((unit) => !definitions.unavailable.has(unit.id) && definitions.modelsOf(unit.id).length)
    .toSorted((left, right) => (left.id < right.id ? -1 : 1))
  for (const unit of units) {
    coverage.units++
    const first = vsFirstPick(definitions, unit.id)
    const sizes = unit.data.sizes.toSorted((left, right) => left - right)
    for (const option of definitions.optionsOf(unit.id).toSorted((left, right) => (left.id < right.id ? -1 : 1)))
      for (const choice of option.data.choices) {
        coverage.choices++
        let cut = false
        let from: VsRosterUnit | undefined
        for (const size of sizes) {
          const open = opened(vsResized(definitions, first, size), option.id)
          cut ||= open.cut
          from = open.picks.find(
            (pick) =>
              (held(pick, option.id, choice) && clean(pick)) ||
              takes(pick, option.id, choice).some((taken) => held(taken, option.id, choice) && clean(taken)),
          )
          if (from) break
        }
        const key = `${option.id} ${choice}`
        if (!from) {
          ;(cut ? coverage.unknown : coverage.untakeable).push(key)
          continue
        }
        coverage.takeable++
        if (offered(from, option.id, choice)) coverage.offered++
        else coverage.unoffered.push(key)
      }
  }
  return coverage
}

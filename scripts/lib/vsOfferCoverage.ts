import { vsFirstPick, vsUnitChoices } from '../../src/core/unitChoices'
import type { VsDataDefinitions } from '../../src/core/vsDataConstruction'
import type { VsRosterUnit } from '../../src/core/vsDataRoster'
import { vsResized, vsUnitOptions, vsUnitProblems, vsWithChoice } from '../../src/core/vsDataUnit'

/**
 * How much of a release's option choices a VS pick can take and the builder offers, for the loadout gate to report on
 * each pin. A choice is takeable where some pick the checker accepts holds it: the unit first fielded at one of its sizes,
 * each requirement of the option opened by one of its choices, then the choice added, or one selection of the option
 * moved to it, with its `uniformOptions` partners for a uniform option, and a substitute taking one carrier's place. It is
 * offered where `vsUnitChoices`, which the builder and `get_unit_options` read, lists it on that pick with room to take
 * it or already holds it. Model counts stay as first fielded, so a choice only another model mix carries, as a Paladin
 * Ancient's banner, reads as not takeable.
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

/** At most this many picks are tried per option once its requirements are opened. */
const OPENED_PICKS = 200

export function vsOfferCoverage(definitions: VsDataDefinitions, _search: { maxPicks?: number } = {}): VsOfferCoverage {
  const clean = (pick: VsRosterUnit) => vsUnitProblems(definitions, pick).length === 0
  const held = (pick: VsRosterUnit, optionId: string, choice: string) => (pick.options?.[optionId]?.[choice] ?? 0) > 0

  /** Every pick one more of `choice` in `optionId` makes. */
  const takes = (pick: VsRosterUnit, optionId: string, choice: string): VsRosterUnit[] => {
    const option = vsUnitOptions(definitions, pick).find((candidate) => candidate.id === optionId)
    if (!option?.open) return []
    const counts = { ...pick.options?.[optionId] }
    const moved = Object.entries(counts).flatMap(([other, n]) =>
      other !== choice && n > 0
        ? [vsWithChoice(definitions, pick, optionId, { ...counts, [other]: n - 1, [choice]: (counts[choice] ?? 0) + 1 })]
        : [],
    )
    if (option.uniform && !option.substitutes.includes(choice)) {
      let whole = vsWithChoice(definitions, pick, optionId, { [choice]: option.bounds.max })
      for (const entry of definitions.get('unit', pick.unit)?.data.uniformOptions ?? [])
        if (entry.includes(optionId))
          for (const partner of entry.filter((id) => id !== optionId)) {
            const other = vsUnitOptions(definitions, whole).find((candidate) => candidate.id === partner)
            if (other?.choices.some((candidate) => candidate.id === choice))
              whole = vsWithChoice(definitions, whole, partner, { [choice]: other.bounds.max })
          }
      return [whole]
    }
    return [vsWithChoice(definitions, pick, optionId, { ...counts, [choice]: (counts[choice] ?? 0) + 1 }), ...moved]
  }

  /** The picks that open `optionId`: one choice of each requirement, through the requirements' own. */
  const opened = (pick: VsRosterUnit, optionId: string): VsRosterUnit[] => {
    let picks = [pick]
    for (const requirement of [definitions.get('roster-option', optionId)?.data.requires ?? []].flat()) {
      picks = picks
        .flatMap((current) =>
          requirement.choices.flatMap((choice) =>
            opened(current, requirement.option).flatMap((open) => takes(open, requirement.option, choice)),
          ),
        )
        .slice(0, OPENED_PICKS)
    }
    return picks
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
        const from = sizes
          .flatMap((size) => opened(vsResized(definitions, first, size), option.id))
          .find(
            (pick) =>
              (held(pick, option.id, choice) && clean(pick)) ||
              takes(pick, option.id, choice).some((taken) => held(taken, option.id, choice) && clean(taken)),
          )
        const key = `${option.id} ${choice}`
        if (!from) {
          coverage.untakeable.push(key)
          continue
        }
        coverage.takeable++
        if (offered(from, option.id, choice)) coverage.offered++
        else coverage.unoffered.push(key)
      }
  }
  return coverage
}

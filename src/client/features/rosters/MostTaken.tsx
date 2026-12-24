import { type Facet, facetActive } from '../../../core/listFilter'
import type { FilterDimension } from '../../components/FilterBar'
import { FactionMark } from '../../components/FactionMark'
import { countLabel, shareLabel } from '../../text'

const KINDS = [
  { key: 'faction', title: 'Most taken factions' },
  { key: 'detachment', title: 'Most taken Detachments' },
  { key: 'unit', title: 'Most taken units' },
] as const
const NAMED = 6

/**
 * What most of the tournament lists shown take, a line for each kind under the filters it presses: a kind already filtered
 * on leaves, so what stays is always a way to narrow further. With no faction chosen, a Detachment or a unit says how many
 * lists take it, since a share of every army's lists would mostly say how many play its faction.
 */
export function MostTaken({
  dimensions,
  value,
  onChange,
}: {
  dimensions: readonly FilterDimension[]
  value: Readonly<Record<string, Facet | undefined>>
  onChange: (key: string, facet: Facet) => void
}) {
  const across = !value.faction?.in.length
  const optionsOf = (key: string) => {
    const dimension = dimensions.find((candidate) => candidate.key === key)
    return (dimension?.groups ?? [])
      .flatMap((group) => group.items)
      .map((option) => {
        const count = Number(option.detail)
        return { option, count, share: dimension?.shares?.of(count, option.value) ?? null }
      })
  }
  // Too few lists for a share are too few to call anything most taken.
  const enough = optionsOf('faction').some(({ share }) => share)
  const named = KINDS.flatMap(({ key, title }) => {
    if (facetActive(value[key])) return []
    const counted = across && key !== 'faction'
    const options = optionsOf(key)
      .filter(({ count, share }) => (counted ? enough && count > 0 : share))
      .toSorted((left, right) => right.count - left.count || left.option.label.localeCompare(right.option.label))
      .slice(0, NAMED)
      .map(({ option, count, share }) => ({ option, taken: counted ? countLabel(count, 'list') : `${shareLabel(share!)}` }))
    return options.length ? [{ key, title, options }] : []
  })
  if (!named.length) return null
  return (
    <div data-most-taken className="text-xs">
      {named.map(({ key, title, options }) => (
        <fieldset
          key={key}
          aria-label={title}
          className="no-scrollbar phone-bleed flex min-w-0 items-center gap-x-4 overflow-x-auto bleed-px-0 whitespace-nowrap text-dim"
        >
          <span aria-hidden className="shrink-0 sm:w-40">
            {title}
          </span>
          {options.map(({ option, taken }) => (
            <button
              key={option.value}
              type="button"
              aria-label={`${option.label}, taken by ${taken}${taken.endsWith('%') ? ' of lists' : ''}`}
              onClick={() => onChange(key, { in: [option.value], out: [] })}
              className="group flex h-10 shrink-0 items-center gap-1.5 sm:h-8"
            >
              {option.faction ? <FactionMark faction={option.faction} size="sm" /> : null}
              <span className="text-bone underline decoration-runner-hi underline-offset-4 group-hover:text-info">{option.label}</span>
              <span className="readout">{taken}</span>
            </button>
          ))}
        </fieldset>
      ))}
    </div>
  )
}

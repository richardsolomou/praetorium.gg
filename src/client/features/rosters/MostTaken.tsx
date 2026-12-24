import { type Facet, facetActive } from '../../../core/listFilter'
import type { FilterDimension } from '../../components/FilterBar'
import { FactionMark } from '../../components/FactionMark'
import { shareLabel } from '../../text'

/** How many of each kind the line names; with no faction chosen the factions alone lead to the rest. */
const NAMED: Readonly<Record<string, number>> = { faction: 6, detachment: 3, unit: 6 }

/**
 * What most of the tournament lists shown take, on one line under the filters it presses: a kind already filtered on
 * leaves it, so what stays is always a way to narrow further.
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
  const open = dimensions.filter((dimension) => dimension.shares && !facetActive(value[dimension.key]))
  const kinds = facetActive(value.faction) ? open : open.filter(({ key }) => key === 'faction')
  const named = kinds.flatMap(({ key, label, groups, shares }) => {
    const options = groups
      .flatMap((group) => group.items)
      .flatMap((option) => {
        const share = shares!.of(Number(option.detail), option.value)
        return share ? [{ option, share }] : []
      })
      .toSorted((left, right) => right.share - left.share || left.option.label.localeCompare(right.option.label))
      .slice(0, NAMED[key])
    return options.length ? [{ key, label, options }] : []
  })
  if (!named.length) return null
  // Detachments and units have no emblem of their own, so the one faction they belong to leads them.
  const chosen = value.faction?.in ?? []
  const army =
    chosen.length === 1
      ? dimensions
          .find(({ key }) => key === 'faction')
          ?.groups.flatMap((group) => group.items)
          .find((option) => option.value === chosen[0])?.faction
      : undefined
  return (
    <fieldset
      aria-label="Most taken in these lists"
      data-most-taken
      className="no-scrollbar phone-bleed flex min-w-0 items-center gap-x-6 overflow-x-auto bleed-px-0 text-xs whitespace-nowrap max-sm:-my-1"
    >
      {named.map(({ key, label, options }, at) => (
        <span key={key} className="flex shrink-0 items-center gap-x-4 text-dim">
          <span aria-hidden className="flex items-center gap-1.5">
            {army && !at ? <FactionMark faction={army} size="sm" /> : null}
            {at ? `${label}s` : `Most taken ${key === 'faction' ? 'factions' : `${label}s`}`}
          </span>
          {options.map(({ option, share }) => (
            <button
              key={option.value}
              type="button"
              aria-label={`${label}: ${option.label}, taken by ${shareLabel(share)} of lists`}
              onClick={() => onChange(key, { in: [option.value], out: [] })}
              className="group flex h-11 shrink-0 items-center gap-1.5 sm:h-8"
            >
              {option.faction ? <FactionMark faction={option.faction} size="sm" /> : null}
              <span className="text-bone underline decoration-runner-hi underline-offset-4 group-hover:text-info">{option.label}</span>
              <span className="readout">{shareLabel(share)}</span>
            </button>
          ))}
        </span>
      ))}
    </fieldset>
  )
}

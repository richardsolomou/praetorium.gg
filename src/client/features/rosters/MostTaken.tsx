import { X } from 'lucide-react'
import { useState } from 'react'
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

/** A line's facet once a name is pressed: each narrows to the lists that also take it, and a second press lets it go. */
export function pressedFacet(facet: Facet | undefined, pressed: string): Facet {
  const { in: chosen = [], out = [] } = facet ?? {}
  if (chosen.includes(pressed)) {
    const left = chosen.filter((value) => value !== pressed)
    return { ...(facet?.all && left.length ? { all: true } : {}), in: left, out }
  }
  // Several already chosen in the filter as any of them stay so; the lines themselves always ask for all.
  const all = facet?.all || chosen.length < 2
  return { ...(all ? { all: true } : {}), in: [...chosen, pressed], out: out.filter((value) => value !== pressed) }
}

/**
 * The filters as the lines count under them. One choice finds the same lists whether the filter asks for any or all of its
 * choices, but pressing a name beside it asks for both, so the others are counted among the lists that take it.
 */
export function narrowing<Filters extends { detachment?: Facet | undefined; unit?: Facet | undefined }>(filters: Filters): Filters {
  const alone = (facet: Facet | undefined) => facet?.in.length === 1 && !facet.all
  if (!alone(filters.detachment) && !alone(filters.unit)) return filters
  const together = (facet: Facet | undefined) => (facet && alone(facet) ? { ...facet, all: true } : facet)
  return { ...filters, detachment: together(filters.detachment), unit: together(filters.unit) }
}

/**
 * What most of the lists shown take, a line for each kind under the filters it presses. A list has one faction, so that
 * line leaves once one is chosen; it can take several Detachments and units, so those stay to be added to, each then
 * counted among the lists that take what is chosen. Too few lists for a share say how many take each name instead. So does
 * a Detachment or a unit with no faction chosen, since a share of every army's lists would mostly say how many play its
 * faction.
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
  // What a line showed as a name in it was pressed, so none moves out from under the pointer. It holds for the choices that
  // press made; any made elsewhere start the line afresh.
  const [held, setHeld] = useState<Readonly<Record<string, { chosen: string; names: readonly string[] }>>>({})
  if (!dimensions.some(({ shares }) => shares)) return null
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
  const named = KINDS.flatMap(({ key, title }) => {
    const chosen = value[key]?.in ?? []
    if (key === 'faction' && facetActive(value.faction)) return []
    const counted = across && key !== 'faction'
    const all = optionsOf(key).filter(({ option }) => !value[key]?.out.includes(option.value))
    const ranked = all
      .filter(({ option, count }) => !chosen.includes(option.value) && count > 0)
      .toSorted((left, right) => right.count - left.count || left.option.label.localeCompare(right.option.label))
    const pressed = held[key]
    const names = pressed && pressed.chosen === chosen.join() ? pressed.names : []
    const kept = (chosen.length ? [...new Set([...names, ...chosen])] : []).flatMap(
      (id) => all.find(({ option, count }) => option.value === id && (count > 0 || chosen.includes(id))) ?? [],
    )
    const beside = kept.filter(({ option }) => !chosen.includes(option.value)).length
    const shown = [...kept, ...ranked.filter((entry) => !kept.includes(entry)).slice(0, Math.max(0, NAMED - beside))]
    const options = shown.map(({ option, count, share }) => ({
      option,
      pressed: chosen.includes(option.value),
      taken: counted || share === null ? countLabel(count, 'list') : shareLabel(share),
    }))
    // A share says nothing without how many lists it is of; a count already says it.
    const lists = dimensions.find((dimension) => dimension.key === key)?.shares?.lists
    const shared = !counted && lists !== undefined && shown.some(({ share }) => share !== null)
    return options.length ? [{ key, title: shared ? `${title} of ${countLabel(lists, 'list')}` : title, options }] : []
  })
  if (!named.length) return null
  return (
    <div data-most-taken className="text-xs">
      {named.map(({ key, title, options }) => (
        <fieldset
          key={key}
          aria-label={title}
          className="no-scrollbar phone-bleed flex min-w-0 items-center gap-x-3 overflow-x-auto bleed-px-0 whitespace-nowrap text-dim"
        >
          <span aria-hidden className="shrink-0">
            {title}
          </span>
          {options.map(({ option, taken, pressed }) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={key === 'faction' ? undefined : pressed}
              aria-label={pressed ? option.label : `${option.label}, taken by ${taken}${taken.endsWith('%') ? ' of lists' : ''}`}
              onClick={() => {
                const next = key === 'faction' ? { in: [option.value], out: [] } : pressedFacet(value[key], option.value)
                setHeld((current) => ({ ...current, [key]: { chosen: next.in.join(), names: options.map((shown) => shown.option.value) } }))
                onChange(key, next)
              }}
              className="group flex h-9 shrink-0 items-center gap-1 sm:h-6"
            >
              {option.faction ? <FactionMark faction={option.faction} size="sm" /> : null}
              <span
                className={
                  pressed
                    ? 'font-semibold text-parchment'
                    : 'text-bone underline decoration-runner-hi underline-offset-4 group-hover:text-info'
                }
              >
                {option.label}
              </span>
              {pressed ? <X className="size-3.5 text-parchment" aria-hidden /> : <span className="readout">{taken}</span>}
            </button>
          ))}
        </fieldset>
      ))}
    </div>
  )
}

import type { FactionDatasheet } from '../../../../contracts/catalogue'
import { countBy } from '../../../../core/collections'
import type { DatasheetSource } from '../../../datasheetSources'

export const DATASHEET_SOURCES: { id: DatasheetSource; label: string; hint: string }[] = [
  { id: 'matched', label: 'Matched play', hint: 'Show matched play datasheets' },
  { id: 'legends', label: 'Legends', hint: 'Show Legends datasheets' },
  { id: 'crucible', label: 'Crucible', hint: 'Show Crucible datasheets' },
]

export const sourceOf = (unit: Pick<FactionDatasheet, 'nonMatchedPlay'>): DatasheetSource => unit.nonMatchedPlay ?? 'matched'

/**
 * The keywords worth narrowing a faction's list by, with how many datasheets carry each.
 *
 * A keyword every datasheet carries narrows nothing, and one only a single datasheet
 * carries is almost always that datasheet's own name, which search already finds.
 */
export function keywordOptions(units: readonly FactionDatasheet[]) {
  return [
    ...countBy(
      units.flatMap((unit) => [...new Set(unit.keywords)]),
      (keyword) => keyword,
    ),
  ]
    .filter(([, count]) => count > 1 && count < units.length)
    .map(([keyword, count]) => ({ keyword, count }))
    .toSorted((left, right) => left.keyword.localeCompare(right.keyword))
}

/** A datasheet must carry every chosen keyword, so each one narrows the list further. */
export function filterDatasheets<T extends FactionDatasheet>(
  units: readonly T[],
  { hidden, keywords, only }: { hidden: ReadonlySet<DatasheetSource>; keywords: ReadonlySet<string>; only: readonly ReadonlySet<string>[] },
) {
  return units.filter(
    (unit) =>
      !hidden.has(sourceOf(unit)) &&
      [...keywords].every((keyword) => unit.keywords.includes(keyword)) &&
      only.every((ids) => ids.has(unit.id)),
  )
}

/** Why a datasheet filter that is off cannot be turned on. */
export const NO_DATASHEETS_BESIDE_FILTERS = 'No datasheets match this beside your search and other filters.'

/**
 * What each filter would leave of the searched datasheets beside the others, as `filterDatasheets` reads them: a source
 * counts its own datasheets, and a keyword or an account set counts what is left once it narrows the list too.
 */
export function datasheetChoiceCounts<K extends string>(
  units: readonly FactionDatasheet[],
  filters: Parameters<typeof filterDatasheets>[1],
  sets: Readonly<Record<K, ReadonlySet<string>>>,
) {
  const anySource = filterDatasheets(units, { ...filters, hidden: new Set() })
  const left = anySource.filter((unit) => !filters.hidden.has(sourceOf(unit)))
  const bySource = countBy(anySource, sourceOf)
  return {
    sources: Object.fromEntries(DATASHEET_SOURCES.map(({ id }) => [id, bySource.get(id) ?? 0])) as Record<DatasheetSource, number>,
    keywords: countBy(
      left.flatMap((unit) => [...new Set(unit.keywords)]),
      (keyword) => keyword,
    ) as ReadonlyMap<string, number>,
    account: Object.fromEntries(
      Object.entries<ReadonlySet<string>>(sets).map(([key, ids]) => [key, left.filter((unit) => ids.has(unit.id)).length]),
    ) as Record<K, number>,
  }
}

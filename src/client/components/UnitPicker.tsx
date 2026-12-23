import { useQuery } from '@tanstack/react-query'
import { type ComponentProps, type ReactNode, useMemo } from 'react'
import { factionIndexQuery } from '../queries'
import { FactionMark } from './FactionMark'
import { SearchableSelect } from './SearchableSelect'
import { showsOptionalDatasheet, type SourceTaggedDatasheet, useHiddenDatasheetSources } from '../datasheetSources'

type UnitBook = {
  catalogueId: string
  name: string
  units: (SourceTaggedDatasheet & { id: string; points: number | null; listedAs?: string })[]
}

const noBooks: (UnitBook & { icon?: ReactNode })[] = []

const unitValue = (catalogueId: string, entryId: string) => JSON.stringify([catalogueId, entryId])

/** Datasheets grouped by army, each marked with its faction. A unit held under several entry IDs has one row (`listedAs`), which any of them selects. */
export function UnitPicker({
  index,
  extraBooks = noBooks,
  selected,
  onUnitChange,
  ...props
}: Omit<ComponentProps<typeof SearchableSelect>, 'groups' | 'virtualized' | 'value' | 'onValueChange'> & {
  index: UnitBook[]
  /** Listed before the index, each with its own icon. */
  extraBooks?: (UnitBook & { icon?: ReactNode })[]
  selected?: { catalogueId: string; entryId: string }
  onUnitChange: (catalogueId: string, entryId: string) => void
}) {
  const factions = useQuery(factionIndexQuery())
  const hidden = useHiddenDatasheetSources()
  // Every datasheet of every army: rebuilt only when the books change, not on each redraw of the page holding the picker.
  const groups = useMemo(
    () =>
      [
        ...extraBooks,
        ...index.map((book) => {
          const faction = factions.data?.factions.find((entry) => entry.id === book.catalogueId)
          return { ...book, icon: faction ? <FactionMark faction={faction} size="sm" /> : undefined }
        }),
      ]
        .map((book) => ({
          label: book.name,
          items: book.units
            .filter((unit) => !unit.listedAs && showsOptionalDatasheet(unit, hidden))
            .map((unit) => ({
              value: unitValue(book.catalogueId, unit.id),
              label: unit.name,
              detail: unit.points === null ? undefined : `${unit.points} pts`,
              icon: book.icon,
            })),
        }))
        .filter((book) => book.items.length),
    [extraBooks, index, factions.data, hidden],
  )
  const listed =
    selected &&
    index.find((book) => book.catalogueId === selected.catalogueId)?.units.find((unit) => unit.id === selected.entryId)?.listedAs
  return (
    <SearchableSelect
      {...props}
      virtualized
      value={selected ? unitValue(selected.catalogueId, listed ?? selected.entryId) : ''}
      onValueChange={(value) => {
        const [catalogueId, entryId] = JSON.parse(value) as [string, string]
        onUnitChange(catalogueId, entryId)
      }}
      groups={groups}
    />
  )
}

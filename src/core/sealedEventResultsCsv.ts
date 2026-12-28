import { csv } from './csv'

type ResultsCsvRow = { place: number; player: string; figures: readonly number[] }

/**
 * A spreadsheet splits a cell at a tab or line break, which would start a cell past the formula guard; trimmed so a name
 * that led with one still reaches it.
 */
const plain = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim()

export function sealedEventResultsCsv({
  event,
  capturedAt,
  columns,
  rows,
}: {
  event: string
  capturedAt: Date
  columns: readonly string[]
  rows: readonly ResultsCsvRow[]
}) {
  return csv([
    ['Event', plain(event)],
    ['Captured', capturedAt.toISOString()],
    [],
    ['Place', 'Player', ...columns],
    ...rows.map((row) => [row.place, row.player, ...row.figures]),
  ])
}

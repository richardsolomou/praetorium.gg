import { posthog } from 'posthog-js'
import { sealedEventResultsCsv } from '../../../core/sealedEventResultsCsv'
import { safeFileName } from '../../downloadFile'
import { useExportText } from '../../useCopyText'

type ResultRow = { userId: string; won: number; drawn: number; lost: number; points: number; vp: number }
type Entrant = { userId: string; name: string }

/** Results as a file, or copied in the apps, which save none. */
export function useExportResults<Entry extends Entrant>({
  event,
  rows,
  entries,
  label,
}: {
  event: string
  rows: readonly ResultRow[]
  entries: readonly Entry[]
  label: (entry: Entry) => string
}) {
  const people = new Map(entries.map((entry) => [entry.userId, entry]))
  const { exportText, native, copied, problem } = useExportText()
  const exportFile = async () => {
    const csv = sealedEventResultsCsv({
      event,
      capturedAt: new Date(),
      columns: COLUMNS.map((column) => column.title),
      rows: rows.flatMap((row, place) => {
        const entry = people.get(row.userId)
        return entry ? [{ place: place + 1, player: label(entry), figures: COLUMNS.map((column) => column.figure(row)) }] : []
      }),
    })
    posthog.capture('sealed_event_results_exported', { players: rows.length })
    await exportText(csv, {
      name: `${safeFileName(event, 'event')}-results.csv`,
      type: 'text/csv;charset=utf-8',
      operation: 'sealed_event_results_export_copy',
    })
  }
  return { exportFile, native, copied, problem }
}

const COLUMNS: { title: string; figure: (row: ResultRow) => number }[] = [
  // Games are played in any order, so each player's results are counted.
  { title: 'Played', figure: (row) => row.won + row.drawn + row.lost },
  { title: 'Match points: 3 for a win, 1 for a draw', figure: (row) => row.points },
  { title: 'Won', figure: (row) => row.won },
  { title: 'Drawn', figure: (row) => row.drawn },
  { title: 'Lost', figure: (row) => row.lost },
  { title: 'Victory points', figure: (row) => row.vp },
]

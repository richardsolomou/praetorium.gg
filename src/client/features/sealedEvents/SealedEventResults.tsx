import { Link } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { sealedEventResultsCsv } from '../../../core/sealedEventResultsCsv'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { RankFigure } from '../../components/RankFigure'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
import { safeFileName } from '../../downloadFile'
import { useExportText } from '../../useCopyText'
import { nameColour } from '../../playerName'

type Entrant = { userId: string; name: string; image: string | null; colour?: string | null }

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

/** Ordered by match points, then victory points. */
export function SealedEventResults<Entry extends Entrant>({
  event,
  rows,
  entries,
  label,
  title,
  detail,
  actions,
}: {
  event: string
  rows: readonly ResultRow[]
  entries: readonly Entry[]
  label: (entry: Entry) => string
  title: string
  detail?: (userId: string) => ReactNode
  actions?: (userId: string) => ReactNode
}) {
  const people = new Map(entries.map((entry) => [entry.userId, entry]))
  const { exportFile, native, copied, problem } = useExportResults({ event, rows, entries, label })
  return (
    <section data-sealed-event-results>
      <SectionHeading
        title={title}
        action={
          <Button variant="outline" size="sm" onClick={() => void exportFile()}>
            <Download /> {native ? (copied ? 'Copied CSV' : 'Copy CSV') : 'Export CSV'}
          </Button>
        }
      />
      {problem ? <Problem className="mb-2">{problem}</Problem> : null}
      {/* On a phone the table runs to the screen's edges, its first and last columns widened by the gutter they take as padding.
          Beside the friends list it can be as narrow on a wide screen, so its own width sets how much it shows. */}
      <div className="@container phone-bleed overflow-x-auto border-y border-edge">
        <table className="w-full min-w-76 table-fixed border-collapse text-sm">
          <thead>
            <tr className="eyebrow border-b border-edge text-left text-dim">
              <th
                scope="col"
                className="w-10 px-1 py-2.5 font-bold max-sm:w-[calc(--spacing(10)+var(--phone-bleed))] max-sm:pl-(--phone-bleed) @lg:w-14 @lg:px-3"
              >
                #
              </th>
              <th scope="col" className="px-2 py-2.5 font-bold @lg:px-3">
                Player
              </th>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className="w-8 px-1 py-2.5 text-right font-bold max-sm:last:w-[calc(--spacing(8)+var(--phone-bleed))] max-sm:last:pr-(--phone-bleed) @lg:w-12 @lg:px-3"
                >
                  <abbr title={column.title} className="no-underline">
                    {column.short}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, place) => {
              const entry = people.get(row.userId)
              if (!entry) return null
              const player = (
                <>
                  <PlayerAvatar name={entry.name} image={entry.image} className="size-7 text-3xs @max-lg:hidden" />
                  {/* A narrow table leaves the name too narrow to cut short, so it wraps there instead. */}
                  <span
                    className="min-w-0 text-[0.9375rem] font-bold break-words @lg:truncate"
                    style={nameColour({ id: entry.userId, colour: entry.colour })}
                  >
                    {label(entry)}
                  </span>
                </>
              )
              const line = detail?.(row.userId)
              const tools = actions?.(row.userId)
              // A player's list reads on its own row under their name, as wide as the table, so a phone never squeezes it.
              const extra = Boolean(line || tools)
              const pad = extra ? 'pt-2.5 pb-1' : 'py-2.5'
              return (
                <Fragment key={row.userId}>
                  <tr data-result={entry.name} className={extra ? '' : 'border-b border-edge last:border-0'}>
                    <td rowSpan={extra ? 2 : 1} className="px-1 py-2.5 align-middle max-sm:pl-(--phone-bleed) @lg:px-3">
                      <RankFigure place={place + 1} placed={row.played > 0} />
                    </td>
                    <td className={`overflow-hidden px-2 @lg:px-3 ${pad}`}>
                      <Link
                        to="/users/$userId"
                        params={{ userId: row.userId }}
                        className="group flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 hover:underline @lg:flex-nowrap"
                      >
                        {player}
                      </Link>
                    </td>
                    {COLUMNS.map((column) => {
                      const figure = column.figure(row)
                      return (
                        <td
                          key={column.key}
                          className={`px-1 text-right max-sm:last:pr-(--phone-bleed) @lg:px-3 ${pad} ${column.key === 'points' ? 'figure text-xl leading-none' : 'readout'} ${figure ? column.tint : 'text-faint'}`}
                        >
                          {figure}
                        </td>
                      )
                    })}
                  </tr>
                  {extra ? (
                    <tr data-result-detail={entry.name} className="border-b border-edge last:border-0">
                      <td colSpan={COLUMNS.length + 1} className="bleed-px-2 pb-1.5 @lg:px-3">
                        {/* Starts under the name, past the avatar a narrow table leaves out. */}
                        <div className="flex min-w-0 items-center gap-2 @lg:pl-9">
                          <div className="min-w-0 flex-1">{line}</div>
                          {tools ? <span className="flex shrink-0 items-center">{tools}</span> : null}
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

type ResultRow = { userId: string; played: number; won: number; drawn: number; lost: number; points: number; vp: number }

const COLUMNS: { key: string; short: string; title: string; tint: string; figure: (row: ResultRow) => number }[] = [
  // Games are played in any order, so each player's results are counted, byes included.
  {
    key: 'results',
    short: 'P',
    title: 'Played, a bye included',
    tint: 'text-dim',
    figure: (row) => row.won + row.drawn + row.lost,
  },
  {
    key: 'points',
    short: 'Pts',
    title: 'Match points: 3 for a win or bye, 1 for a draw',
    tint: 'text-bone',
    figure: (row) => row.points,
  },
  { key: 'won', short: 'W', title: 'Won', tint: 'text-achieved', figure: (row) => row.won },
  { key: 'drawn', short: 'D', title: 'Drawn', tint: 'text-dim', figure: (row) => row.drawn },
  { key: 'lost', short: 'L', title: 'Lost', tint: 'text-rust', figure: (row) => row.lost },
  { key: 'vp', short: 'VP', title: 'Victory points', tint: 'text-info', figure: (row) => row.vp },
]

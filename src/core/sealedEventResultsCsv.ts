import { csv } from './csv'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT } from './sealedEventResults'
import { swissForfeit, type SwissTable } from './swiss'

type ResultsCsvRow = { place: number; player: string; figures: readonly number[] }

/** The lines that head every export of an event: its name, when it was captured and whether it is complete. */
const heading = (event: string, capturedAt: Date, partial: boolean) => [
  ['Event', event],
  ['Captured', capturedAt.toISOString()],
  ...(partial ? [['Completeness', `Only the latest ${SEALED_EVENT_RESULTS_BATTLE_LIMIT} battles are included.`]] : []),
  [],
]

/** An event's results table as the reader sees it, headed by the event, when it was captured and whether it is complete. */
export function sealedEventResultsCsv({
  event,
  capturedAt,
  partial,
  columns,
  rows,
}: {
  event: string
  capturedAt: Date
  partial: boolean
  columns: readonly string[]
  rows: readonly ResultsCsvRow[]
}) {
  return csv([
    ...heading(event, capturedAt, partial),
    ['Place', 'Player', ...columns],
    ...rows.map((row) => [row.place, row.player, ...row.figures]),
  ])
}

/**
 * Every Swiss table of every round, in order, with each player's victory points and how the table ended, in the seats
 * the round paired. Only a finished table has scores. At a team tournament each player's team is named and a team's
 * bye is a row of its own after its round's tables; picks still pending and meeting totals are left out.
 */
export function sealedEventRoundsCsv({
  event,
  capturedAt,
  partial,
  tables,
  dropped,
  name,
  teams,
}: {
  event: string
  capturedAt: Date
  partial: boolean
  tables: readonly SwissTable[]
  dropped: ReadonlySet<string>
  name: (userId: string) => string
  teams?: { of: (userId: string) => string; byes: readonly { round: number; team: string }[] }
}) {
  const rows = [
    ...tables.map((table) => {
      const result = tableResult(table, dropped, name)
      const scored = result.scored ? table.vp : (['', ''] as const)
      const a = [name(table.a), scored[0]]
      const b = table.b === null ? ['', ''] : [name(table.b), scored[1]]
      const cells = teams ? [teams.of(table.a), ...a, table.b === null ? '' : teams.of(table.b), ...b] : [...a, ...b]
      return { round: table.round, table: table.table, bye: false, cells: [table.round, table.table, ...cells, result.label] }
    }),
    // A team's bye sits at no table: its meeting's number would collide with a player table of that round.
    ...(teams?.byes ?? []).map((bye) => ({
      round: bye.round,
      table: 0,
      bye: true,
      cells: [bye.round, '', bye.team, '', '', '', '', '', 'Bye'],
    })),
  ].toSorted((one, other) => one.round - other.round || Number(one.bye) - Number(other.bye) || one.table - other.table)
  const columns = teams
    ? ['Team 1', 'Player 1', 'Player 1 VP', 'Team 2', 'Player 2', 'Player 2 VP']
    : ['Player 1', 'Player 1 VP', 'Player 2', 'Player 2 VP']
  return csv([...heading(event, capturedAt, partial), ['Round', 'Table', ...columns, 'Result'], ...rows.map((row) => row.cells)])
}

/**
 * How a table ended, or how far it has got; a drop settles only a table without a result. A win names its winner after
 * `Win —`, so a player called "Draw" never reads as a tie, and a table the read left out stays `Unavailable` even when a
 * player dropped later, since its battle may have finished.
 */
function tableResult(table: SwissTable, dropped: ReadonlySet<string>, name: (userId: string) => string) {
  if (table.b === null) return { scored: false, label: 'Bye' }
  if (table.status === 'finished' && table.outcome !== null)
    return { scored: true, label: table.outcome === 'draw' ? 'Draw' : `Win — ${name(table.outcome === 'a' ? table.a : table.b)}` }
  if (table.status === 'unavailable') return { scored: false, label: 'Unavailable' }
  const forfeit = swissForfeit(table, dropped)
  if (forfeit) return { scored: false, label: forfeit.to === null ? 'Both dropped' : `Forfeit — bye to ${name(forfeit.to)}` }
  return { scored: false, label: table.status === 'playing' || table.status === 'setup' ? 'In progress' : 'Not started' }
}

import { csv } from './csv'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT } from './sealedEventResults'
import { swissForfeit, type SwissTable } from './swiss'

type ResultsCsvRow = { place: number; player: string; figures: readonly number[] }

/**
 * A name on one line: a copy pastes as plain text, and a spreadsheet splits a cell at a tab or line break inside it, which
 * would start a cell past the formula guard. Trimmed, so a name that led with one still reaches that guard.
 */
const plain = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim()

/** The lines that head every export of an event: its name, when it was captured and whether it is complete. */
const heading = (event: string, capturedAt: Date, partial: boolean) => [
  ['Event', plain(event)],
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

/** Who sits at a table, as the rounds export names them: a stand-in covers anyone the event no longer lists. */
export type RoundsEntrant = { name: string; dropped: boolean; team?: string | null }

/**
 * Every Swiss table of every round, in order, with each player's victory points and how the table ended, in the seats
 * the round paired. Only a finished table has scores. At a team tournament, which `teamByes` marks even when no team had
 * a bye, each player's team is named and a team's bye is a row of its own after its round's tables; picks still pending
 * and meeting totals are left out.
 */
export function sealedEventRoundsCsv({
  event,
  capturedAt,
  partial,
  tables,
  entrants,
  teamByes,
}: {
  event: string
  capturedAt: Date
  partial: boolean
  tables: readonly SwissTable[]
  entrants: ReadonlyMap<string, RoundsEntrant>
  teamByes?: readonly { round: number; team: string | null }[]
}) {
  const name = (userId: string) => plain(entrants.get(userId)?.name ?? '') || 'A player'
  const team = (userId: string) => plain(entrants.get(userId)?.team ?? '') || 'A team'
  const dropped = new Set([...entrants].filter(([, entrant]) => entrant.dropped).map(([userId]) => userId))
  const teams = teamByes !== undefined
  const rows: { round: number; table: number | null; cells: readonly (string | number)[] }[] = [
    ...tables.map((table) => {
      const result = tableResult(table, dropped, name)
      const scored = result.scored ? table.vp : (['', ''] as const)
      const a = [name(table.a), scored[0]]
      const b = table.b === null ? ['', ''] : [name(table.b), scored[1]]
      const cells = teams ? [team(table.a), ...a, table.b === null ? '' : team(table.b), ...b] : [...a, ...b]
      return { round: table.round, table: table.table, cells: [...cells, result.label] }
    }),
    // A team's bye sits at no table: its meeting's number would collide with a player table of that round.
    ...(teamByes ?? []).map((bye) => ({
      round: bye.round,
      table: null,
      cells: [plain(bye.team ?? '') || 'A team', '', '', '', '', '', 'Bye'],
    })),
  ]
  const columns = teams
    ? ['Team 1', 'Player 1', 'Player 1 VP', 'Team 2', 'Player 2', 'Player 2 VP']
    : ['Player 1', 'Player 1 VP', 'Player 2', 'Player 2 VP']
  return csv([
    ...heading(event, capturedAt, partial),
    ['Round', 'Table', ...columns, 'Result'],
    ...rows
      .toSorted((one, other) => one.round - other.round || (one.table ?? Infinity) - (other.table ?? Infinity))
      .map((row) => [row.round, row.table ?? '', ...row.cells]),
  ])
}

/**
 * How a table ended, or how far it has got; a drop settles only a table without a result. A win names its winner after
 * `Win —`, so a player called "Draw" never reads as a tie, and a table the read left out stays `Unavailable` even when a
 * player dropped later, since its battle may have finished.
 */
function tableResult(table: SwissTable, dropped: ReadonlySet<string>, name: (userId: string) => string) {
  if (table.b === null) return { scored: false, label: 'Bye' }
  if (table.status === 'finished')
    return { scored: true, label: table.outcome === 'draw' ? 'Draw' : `Win — ${name(table.outcome === 'a' ? table.a : table.b)}` }
  if (table.status === 'unavailable') return { scored: false, label: 'Unavailable' }
  const forfeit = swissForfeit(table, dropped)
  if (forfeit) return { scored: false, label: forfeit.to === null ? 'Both dropped' : `Forfeit — bye to ${name(forfeit.to)}` }
  return { scored: false, label: table.status === 'playing' || table.status === 'setup' ? 'In progress' : 'Not started' }
}

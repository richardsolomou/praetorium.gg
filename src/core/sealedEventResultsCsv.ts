import { csv } from './csv'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT } from './sealedEventResults'
import { swissForfeit, type SwissTable } from './swiss'

type ResultsCsvRow = { place: number; player: string; figures: readonly number[] }

/**
 * A spreadsheet splits a cell at a tab or line break, which would start a cell past the formula guard; trimmed so a name
 * that led with one still reaches it.
 */
const plain = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim()

const heading = (event: string, capturedAt: Date, partial: boolean) => [
  ['Event', plain(event)],
  ['Captured', capturedAt.toISOString()],
  ...(partial ? [['Completeness', `Only the latest ${SEALED_EVENT_RESULTS_BATTLE_LIMIT} battles are included.`]] : []),
  [],
]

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

/** A stand-in covers anyone the event no longer lists. */
export type RoundsEntrant = { name: string; dropped: boolean; team?: string | null }

/**
 * In the seats each round paired; `teamByes` marks a team tournament even when no team had a bye, and each bye is a row of
 * its own after its round's tables.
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
 * A win names its winner after `Win —`, so a player called "Draw" never reads as a tie, and a table the read left out stays
 * `Unavailable` even after a drop, since its battle may have finished.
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

/** Every source is stored as "W5 L1 D0"; a Listhammer snapshot wrote "5–1". */
export function tournamentRecord(record: string) {
  const named = /^W(\d+) L(\d+) D(\d+)$/.exec(record.trim())
  const [, wins, losses, draws = '0'] = named ?? /^(\d+)\s*[–-]\s*(\d+)(?:\s*[–-]\s*(\d+))?$/.exec(record.trim()) ?? []
  return wins === undefined || losses === undefined ? null : { wins: Number(wins), losses: Number(losses), draws: Number(draws) }
}

/** As "5–1", draws last where there were any; a record in no known shape is shown as it was published. */
export function recordLabel(record: string) {
  const read = tournamentRecord(record)
  return read ? [read.wins, read.losses, ...(read.draws ? [read.draws] : [])].join('–') : record
}

export const RECORD_BANDS = [
  { value: 'undefeated', label: 'Undefeated' },
  { value: 'one-loss', label: 'One loss' },
  { value: 'more-losses', label: 'Two or more losses' },
] as const

/** Empty where the record can't be read. */
export function recordBand(record: string): readonly (typeof RECORD_BANDS)[number]['value'][] {
  const read = tournamentRecord(record)
  if (!read) return []
  return [read.losses === 0 ? 'undefeated' : read.losses === 1 ? 'one-loss' : 'more-losses']
}

const UNREAD_RANK = 99_999

/** Fewest losses, then most wins, so a player who left undefeated after one game follows a full run. */
export function recordRank(record: string) {
  const read = tournamentRecord(record)
  return read ? Math.min(read.losses, 99) * 100 + (99 - Math.min(read.wins, 99)) : UNREAD_RANK
}

const TOP_FINISH_MIN_PLAYERS = 16
const TOP_FINISH_MIN_WINS = 3

/** Reads the record, as not every source gives a placing; the wins keep out a player who left after a game or two. */
export function isTopFinish(record: string, players: number | null | undefined) {
  const read = tournamentRecord(record)
  return Boolean(read && read.losses <= 1 && read.wins >= TOP_FINISH_MIN_WINS && (players == null || players >= TOP_FINISH_MIN_PLAYERS))
}

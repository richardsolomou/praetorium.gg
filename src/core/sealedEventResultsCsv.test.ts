import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import { sealedEventResultsCsv, sealedEventRoundsCsv } from './sealedEventResultsCsv'
import type { SwissTable } from './swiss'

const file = (partial: boolean, player = 'Ada') =>
  sealedEventResultsCsv({
    event: 'Autumn Open',
    capturedAt: new Date('2026-10-26T12:00:00Z'),
    partial,
    columns: ['Played', 'Won'],
    rows: [{ place: 1, player, figures: [3, 2] }],
  })

describe('sealedEvent results CSV', () => {
  it.each(['=', '+', '-', '@', '\t'])('keeps a name starting with %j from running as a formula', (prefix) => {
    expect(parseCsv(file(false, `${prefix}HYPERLINK("x")`)).at(-1)?.[1]).toBe(`'${prefix}HYPERLINK("x")`)
  })

  it('says when only the latest battles are counted', () => {
    expect(parseCsv(file(true))).toContainEqual(['Completeness', 'Only the latest 500 battles are included.'])
  })
})

const NAMES: Record<string, string> = { ada: 'Ada', bo: 'Bo', cy: 'Cy', di: 'Di' }
const TEAMS: Record<string, string> = { ada: 'Hammers', bo: 'Anvils', cy: 'Hammers', di: 'Anvils' }

const seat = (
  round: number,
  table: number,
  a: string,
  b: string | null,
  status: Exclude<SwissTable['status'], 'finished'> = 'not-started',
): SwissTable => ({ round, table, a, b, status, outcome: null, vp: [0, 0] })
const finished = (round: number, table: number, a: string, b: string, outcome: 'a' | 'b' | 'draw', vp: [number, number]): SwissTable => ({
  round,
  table,
  a,
  b,
  status: 'finished',
  outcome,
  vp,
})

/** The exported file's records, from its column headings on. */
function rounds(
  tables: readonly SwissTable[],
  {
    dropped = [],
    partial = false,
    teamByes,
    names = NAMES,
  }: {
    dropped?: string[]
    partial?: boolean
    teamByes?: { round: number; team: string }[]
    names?: Record<string, string>
  } = {},
) {
  const entrants = new Map(
    Object.entries(names).map(([userId, name]) => [
      userId,
      { name, dropped: dropped.includes(userId), ...(teamByes ? { team: TEAMS[userId] } : {}) },
    ]),
  )
  const records = parseCsv(
    sealedEventRoundsCsv({
      event: 'Autumn Open',
      capturedAt: new Date('2026-10-26T12:00:00Z'),
      partial,
      tables,
      entrants,
      ...(teamByes ? { teamByes } : {}),
    }),
  )
  return {
    head: records.slice(
      0,
      records.findIndex((record) => record[0] === 'Round'),
    ),
    body: records.slice(records.findIndex((record) => record[0] === 'Round')),
  }
}

describe('sealedEvent rounds CSV', () => {
  it('lists every table by round, then table, with its score and who won', () => {
    expect(
      rounds([
        finished(2, 1, 'ada', 'cy', 'b', [40, 60]),
        finished(1, 2, 'cy', 'di', 'draw', [50, 50]),
        finished(1, 1, 'ada', 'bo', 'a', [70, 30]),
      ]).body,
    ).toEqual([
      ['Round', 'Table', 'Player 1', 'Player 1 VP', 'Player 2', 'Player 2 VP', 'Result'],
      ['1', '1', 'Ada', '70', 'Bo', '30', 'Win — Ada'],
      ['1', '2', 'Cy', '50', 'Di', '50', 'Draw'],
      ['2', '1', 'Ada', '40', 'Cy', '60', 'Win — Cy'],
    ])
  })

  it('tells a player called Draw winning at equal points from a tie', () => {
    expect(rounds([finished(1, 1, 'ada', 'bo', 'a', [50, 50])], { names: { ada: 'Draw', bo: 'Bo' } }).body[1]?.at(-1)).toBe('Win — Draw')
  })

  it('says how each unfinished table stands, with no score', () => {
    expect(
      rounds([
        seat(1, 1, 'ada', null),
        seat(1, 2, 'bo', 'cy', 'playing'),
        seat(1, 3, 'di', 'ada', 'setup'),
        seat(1, 4, 'cy', 'di', 'not-started'),
        seat(1, 5, 'bo', 'ada', 'unavailable'),
      ]).body.slice(1),
    ).toEqual([
      ['1', '1', 'Ada', '', '', '', 'Bye'],
      ['1', '2', 'Bo', '', 'Cy', '', 'In progress'],
      ['1', '3', 'Di', '', 'Ada', '', 'In progress'],
      ['1', '4', 'Cy', '', 'Di', '', 'Not started'],
      ['1', '5', 'Bo', '', 'Ada', '', 'Unavailable'],
    ])
  })

  it.each([
    ['first', 'ada', 'Bo'],
    ['second', 'bo', 'Ada'],
  ])('gives an unfinished table to the opponent of a player who dropped from the %s seat, keeping the seats', (_seat, dropped, winner) => {
    expect(rounds([seat(1, 1, 'ada', 'bo', 'playing')], { dropped: [dropped] }).body[1]).toEqual([
      '1',
      '1',
      'Ada',
      '',
      'Bo',
      '',
      `Forfeit — bye to ${winner}`,
    ])
  })

  it('keeps a table the read left out unavailable after a player drops, since its battle may have finished', () => {
    expect(rounds([seat(1, 1, 'ada', 'bo', 'unavailable')], { dropped: ['ada'] }).body[1]?.at(-1)).toBe('Unavailable')
  })

  it('gives a table both players dropped out of to neither', () => {
    expect(rounds([seat(1, 1, 'ada', 'bo')], { dropped: ['ada', 'bo'] }).body[1]?.at(-1)).toBe('Both dropped')
  })

  it('keeps a finished result over a later drop', () => {
    expect(rounds([finished(1, 1, 'ada', 'bo', 'b', [20, 80])], { dropped: ['bo'] }).body[1]).toEqual([
      '1',
      '1',
      'Ada',
      '20',
      'Bo',
      '80',
      'Win — Bo',
    ])
  })

  it('names each player’s team and lists a team’s bye, at no table, after its round’s tables', () => {
    expect(
      rounds(
        [
          finished(1, 2, 'cy', 'di', 'a', [60, 45]),
          finished(1, 1, 'ada', 'bo', 'draw', [55, 55]),
          finished(2, 1, 'ada', 'di', 'a', [70, 20]),
        ],
        {
          teamByes: [{ round: 1, team: 'Chisels' }],
        },
      ).body,
    ).toEqual([
      ['Round', 'Table', 'Team 1', 'Player 1', 'Player 1 VP', 'Team 2', 'Player 2', 'Player 2 VP', 'Result'],
      ['1', '1', 'Hammers', 'Ada', '55', 'Anvils', 'Bo', '55', 'Draw'],
      ['1', '2', 'Hammers', 'Cy', '60', 'Anvils', 'Di', '45', 'Win — Cy'],
      ['1', '', 'Chisels', '', '', '', '', '', 'Bye'],
      ['2', '1', 'Hammers', 'Ada', '70', 'Anvils', 'Di', '20', 'Win — Ada'],
    ])
  })

  it('names a player or team the event no longer lists with a stand-in', () => {
    expect(rounds([finished(1, 1, 'ada', 'zed', 'b', [10, 20])], { teamByes: [] }).body[1]).toEqual([
      '1',
      '1',
      'Hammers',
      'Ada',
      '10',
      'A team',
      'A player',
      '20',
      'Win — A player',
    ])
  })

  it('heads the file with the event and says when only the latest battles are included', () => {
    expect(rounds([seat(1, 1, 'ada', 'bo')], { partial: true }).head).toEqual([
      ['Event', 'Autumn Open'],
      ['Captured', '2026-10-26T12:00:00.000Z'],
      ['Completeness', 'Only the latest 500 battles are included.'],
    ])
  })

  it('puts every name on one line, so a pasted copy splits no cell and runs none as a formula', () => {
    const text = sealedEventRoundsCsv({
      event: 'Autumn\tOpen\r\n=1+1',
      capturedAt: new Date('2026-10-26T12:00:00Z'),
      partial: false,
      tables: [finished(1, 1, 'ada', 'bo', 'a', [1, 0])],
      entrants: new Map([
        ['ada', { name: 'Ada\t=1+1', dropped: false, team: 'Team\r\n@CMD()' }],
        ['bo', { name: '\t+SUM(A1)', dropped: false, team: '\n' }],
      ]),
      teamByes: [{ round: 1, team: '\t-2' }],
    })
    // Only the line breaks between records remain.
    expect(text.replaceAll('\r\n', '')).not.toMatch(/[\t\r\n]/)
    expect(parseCsv(text)).toEqual([
      ['Event', 'Autumn Open =1+1'],
      ['Captured', '2026-10-26T12:00:00.000Z'],
      ['Round', 'Table', 'Team 1', 'Player 1', 'Player 1 VP', 'Team 2', 'Player 2', 'Player 2 VP', 'Result'],
      ['1', '1', 'Team @CMD()', 'Ada =1+1', '1', 'A team', "'+SUM(A1)", '0', 'Win — Ada =1+1'],
      ['1', '', "'-2", '', '', '', '', '', 'Bye'],
    ])
  })

  it('keeps a player’s name from running as a formula', () => {
    expect(rounds([finished(1, 1, 'ada', 'bo', 'a', [1, 0])], { names: { ada: '=HYPERLINK("x")', bo: 'Bo' } }).body[1]).toEqual([
      '1',
      '1',
      `'=HYPERLINK("x")`,
      '1',
      'Bo',
      '0',
      'Win — =HYPERLINK("x")',
    ])
  })
})

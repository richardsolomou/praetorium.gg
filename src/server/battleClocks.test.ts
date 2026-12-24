import { expect, it } from 'vitest'
import { commandRefusal, reduceBattle, type Command, type LoggedCommand } from '../core/battle'
import { ALICE, BOB, NAMES, PLAYERS } from '../core/battle.fixtures'
import { walkClock } from '../core/battleClock'
import { battleFoldArgs } from '../core/offlineBattle'
import { BattleClocks } from './battleClocks'

const seats = NAMES.map(({ id }, side) => ({ id, side, automated: false }))
const fresh = (log: readonly LoggedCommand[], players = seats) => walkClock([...battleFoldArgs(players, log)])
const appended = (log: readonly LoggedCommand[], by: string, command: Command, after = 60_000): LoggedCommand[] => {
  const refusal = commandRefusal(reduceBattle(PLAYERS, log), by, command)
  if (refusal) throw new Error(`${command.kind}: ${refusal.message}`)
  return [...log, { seq: log.length + 1, by, at: (log.at(-1)?.at ?? 0) + after, command }]
}
const undo = (log: readonly LoggedCommand[]) => appended(log, ALICE, { kind: 'undo', target: reduceBattle(PLAYERS, log).undoable!.seq })

const configure: Command = {
  kind: 'configure-battle',
  limit: 2_000,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  clockLimitMinutes: 90,
  manual: true,
}
let opening: LoggedCommand[] = appended([], ALICE, configure)
for (const by of [ALICE, BOB]) opening = appended(opening, by, { kind: 'attach-roster', roster: { name: by, text: 'list' } })
opening = appended(opening, ALICE, { kind: 'begin-battle', firstPlayerId: ALICE })

it('answers what a fresh walk and fold do as a battle goes on, is undone, ends, reopens and is corrected', () => {
  const clocks = new BattleClocks()
  // Reads each log twice: going on from the step before, then from a walk that already covers it.
  const battles = new BattleClocks()
  let log = opening
  const read = () => {
    expect(clocks.walk('battle', seats, log)).toEqual(fresh(log))
    const folded = { walk: fresh(log), state: reduceBattle(...battleFoldArgs(seats, log)) }
    expect([battles.read('battle', seats, log), battles.read('battle', seats, log)]).toEqual([folded, folded])
  }
  read()
  const steps: ((before: readonly LoggedCommand[]) => LoggedCommand[])[] = [
    (before) => appended(before, ALICE, { kind: 'advance' }),
    (before) => appended(before, ALICE, { kind: 'advance' }),
    undo,
    undo,
    (before) => appended(before, ALICE, { kind: 'advance' }, 5_000),
    (before) => appended(before, ALICE, { kind: 'pause-clock' }),
    (before) => appended(before, ALICE, { kind: 'resume-clock' }),
    (before) => appended(before, BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }),
    (before) => appended(before, ALICE, { kind: 'correct-player', playerId: ALICE, resource: 'primary', delta: 5 }),
    (before) => appended(before, ALICE, { kind: 'reopen-battle' }),
    (before) => appended(before, ALICE, { kind: 'advance' }),
  ]
  for (const step of steps) {
    log = step(log)
    read()
  }
  expect(fresh(log).clock.spans.length).toBeGreaterThan(1)
})

it('starts again where the log it walked was cut short, rewritten or grew differently', () => {
  const clocks = new BattleClocks()
  const log = appended(appended(opening, ALICE, { kind: 'advance' }), ALICE, { kind: 'advance' })
  clocks.walk('battle', seats, log)
  const cut = log.slice(0, -1)
  const elsewhere = appended(cut, ALICE, { kind: 'pause-clock' })
  const later = log.map((entry) => (entry.seq === log.length - 1 ? { ...entry, at: entry.at + 30_000 } : entry))
  for (const read of [cut, log, elsewhere, later, log]) expect(clocks.walk('battle', seats, read)).toEqual(fresh(read))
  // The same commands under seats that have changed, as when a player's place is given to another.
  const swapped = [
    { ...seats[1]!, side: 0 },
    { ...seats[0]!, side: 1 },
  ]
  expect(clocks.walk('battle', swapped, log)).toEqual(fresh(log, swapped))
})

it('goes on from the walk it holds, and holds no more walks than it may', () => {
  const clocks = new BattleClocks(1)
  const first = clocks.walk('one', seats, opening)
  expect(clocks.walk('one', seats, opening)).toBe(first)
  clocks.walk('two', seats, opening)
  expect(clocks.walk('one', seats, opening)).not.toBe(first)
})

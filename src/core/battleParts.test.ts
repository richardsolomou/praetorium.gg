import { describe, expect, it } from 'vitest'
import { commandRefusal, reduceBattle, type Command, type LoggedCommand } from './battle'
import { ALICE, BOB, builtRoster, NAMES, PLAYERS } from './battle.fixtures'
import { battleClock } from './battleClock'
import { applyChanges, type BattleMarks, heldFrom, type PartedScreen, screenChanges, sinceOf } from './battleParts'
import { battleReport } from './battleReport'
import { battleView } from './battleView'

const SPECTATOR = ''

/** What no command changes, long enough that no two of these screens differ by half and every join is answered by parts. */
const mission = { id: 'mission', name: 'Mission', text: 'rules '.repeat(20_000) }

/** The screen a reader gets, with cards and a timeline no two seats or moments share, so a part joined in another's place shows. */
function screenOf(log: LoggedCommand[], viewer: string, missions: PartedScreen['missions'] = [mission]): PartedScreen {
  const drawn = battleView({ token: 'battle' }, NAMES, reduceBattle(PLAYERS, log), viewer)
  const card = (name: string) => ({ key: name, name, cp: 1, limit: 'phase' as const, uses: 0, refusal: null })
  const view = {
    ...drawn,
    players: drawn.players.map((player) => ({
      ...player,
      stratagems: [card(`${player.id} ${log.length % 3}`)],
      remainingSecondaries: [{ key: `${player.id} ${log.length % 4}`, name: 'Secondary' }],
    })),
  }
  const clock = battleClock(PLAYERS, log)
  return viewer === SPECTATOR
    ? { kind: 'spectator', view, clock, missions, report: battleReport(NAMES, log, PLAYERS), timeline: log.map(({ seq }) => ({ seq })) }
    : { kind: 'battle', view, clock, mission: null, missions }
}

const marksOf = (screen: PartedScreen): BattleMarks => ({ v: 1, parts: screenChanges(screen, undefined).marks })
/** The copy a page holds of a screen that came over the wire. */
const held = (screen: PartedScreen) => heldFrom(structuredClone({ screen, marks: marksOf(screen) }))!

/** A battle of commands picked at random from those legal at each step, from setup to a finish, a reopening and past it. */
function played(seed: number, length: number) {
  let value = seed
  const random = (limit: number) => {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((value / 2_147_483_648) * limit)
  }
  const log: LoggedCommand[] = []
  const send = (by: string, command: Command) => {
    if (!commandRefusal(reduceBattle(PLAYERS, log), by, command)) log.push({ seq: log.length + 1, by, at: log.length * 1_000, command })
  }
  send(ALICE, builtRoster('Marines', ['Squad', 'Captain'], { models: 5, wounds: 2 }))
  send(BOB, builtRoster('Orks', ['Boyz'], { models: 10 }))
  for (let step = 0; step < length * 20 && log.length < length; step++) {
    const by = PLAYERS[random(2)]!
    const { undoable, players } = reduceBattle(PLAYERS, log)
    const unitKey = players.find((player) => player.id === by)?.units[0]?.key ?? ''
    const commands: Command[] = [
      {
        kind: 'configure-battle',
        limit: 2_000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
        manual: true,
      },
      builtRoster('Marines again', random(2) ? ['Squad'] : ['Squad', 'Captain', 'Scouts'], { models: 5 }),
      { kind: 'begin-battle', firstPlayerId: by },
      { kind: 'wound-unit', unitKey, delta: -1, playerId: by },
      { kind: 'score', category: 'primary', delta: 5, playerId: by },
      { kind: 'adjust-cp', delta: 1, playerId: by },
      { kind: 'advance' },
      { kind: 'undo', target: undoable?.seq ?? 1 },
      { kind: 'end-battle', reason: 'conceded', concededBy: by },
      { kind: 'reopen-battle' },
    ]
    send(by, commands[random(commands.length)]!)
  }
  return log
}

describe('a screen joined from the parts that differ', () => {
  it.each([1, 2, 3, 4])('is the full screen, from any step of a battle to any other (battle %i)', (seed) => {
    const log = played(seed, 60)
    const kinds = new Set(log.map(({ command }) => command.kind))
    expect([...kinds]).toEqual(expect.arrayContaining(['attach-roster', 'begin-battle', 'undo', 'wound-unit']))
    for (const viewer of [ALICE, BOB, SPECTATOR]) {
      const screens = log.map((_, at) => screenOf(log.slice(0, at + 1), viewer))
      const copies = screens.map(held)
      for (const [to, screen] of screens.entries())
        for (const from of new Set([to - 1, (to * 7 + seed) % log.length, log.length - 1])) {
          if (from < 0) continue
          const { changes } = screenChanges(screen, sinceOf(copies[from]!, { log: false }).parts)
          expect(applyChanges(copies[from]!, structuredClone(changes!))).toEqual(copies[to])
        }
    }
  })

  const log = played(1, 20)
  const before = screenOf(log.slice(0, -1), ALICE)
  const after = screenOf(log, ALICE)

  it('is refused when a part arrives altered or missing', () => {
    const { changes } = screenChanges(after, marksOf(before).parts)
    const altered = structuredClone(changes!)
    altered.parts.clock = { ...(altered.parts.clock as object), paused: 'altered' }
    expect(applyChanges(held(before), altered)).toBeNull()
    const { clock: _dropped, ...missing } = structuredClone(changes!).parts
    expect(applyChanges(held(before), { ...changes!, parts: missing })).toBeNull()
  })

  it('is refused on a copy other than the one the request was sent with', () => {
    const { changes } = screenChanges(after, marksOf(before).parts)
    expect(applyChanges(held(screenOf(log.slice(0, 2), ALICE)), structuredClone(changes!))).toBeNull()
  })

  it('takes new log entries only where they end the log the server counted', () => {
    const { changes, marks } = screenChanges(after, marksOf(before).parts)
    const workspace = { serverSeq: log.length - 1, log: log.slice(0, -1) }
    const copy = heldFrom({ screen: before, marks: { ...marksOf(before), log: { seq: log.length - 1, digest: 'then' } }, workspace })!
    const entries = { from: log.length - 1, entries: log.slice(-1), seq: log.length, digest: 'now', count: log.length }
    expect(applyChanges(copy, { ...changes!, log: entries, copy: { serverSeq: log.length } })).toEqual({
      screen: after,
      marks: { v: 1, parts: marks, log: { seq: log.length, digest: 'now' } },
      log,
      copy: { serverSeq: log.length },
    })
    expect(applyChanges(copy, { ...changes!, log: { ...entries, entries: [] }, copy: { serverSeq: log.length } })).toBeNull()
  })
})

it('answers in full a page whose marks can’t be read, and one that lacks most of the screen', () => {
  const screen = screenOf(played(2, 20), ALICE)
  for (const marks of ['', 'x', '1-1.0..~abc', marksOf(screen).parts.slice(1)]) expect(screenChanges(screen, marks).changes).toBeNull()
  expect(screenChanges(screen, marksOf(screenOf(played(2, 20), ALICE, [])).parts).changes).toBeNull()
  expect(screenChanges(screen, marksOf(screen).parts).changes?.parts).toEqual({})
})

it('holds nothing of an answer without marks, as a server from before them gives, and asks for a full one', () => {
  expect(heldFrom({ screen: screenOf([], ALICE) })).toBeNull()
  expect(sinceOf(null, { log: true })).toEqual({ v: 1, log: true })
})

import { describe, expect, it } from 'vitest'
import { reduceBattle, type Command } from '../../../core/battle'
import { battleClock } from '../../../core/battleClock'
import { battleView } from '../../../core/battleView'
import { ALICE, BOB, NAMES, PLAYERS, builtRoster, log, started } from '../../../core/battle.fixtures'
import { MAX_WATCH_MESSAGE_BYTES, parseWatchBattle } from '../../../contracts/watchBattle'
import { watchBattle, type WatchReminderPrompt } from './watchBattle'
import type { RosterReminder } from '../../../core/reminders'
import type { MissionAward } from '../../../core/scoring'
import { parseNativeActionRequest } from '../../../../mobile/src/nativeActions'

const personalReminder = (key: string): RosterReminder => ({
  key,
  ability: `Reminder ${key}`,
  description: 'A personal note.',
  timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
})
function screen(entries: [string, Command][] = started(), viewer = ALICE, players = PLAYERS, playerSides?: number[]) {
  const history = log(...entries)
  const view = battleView(
    { token: 'battle' },
    players.map((id) => ({ id, name: NAMES.find((name) => name.id === id)?.name ?? id })),
    reduceBattle(players, history, playerSides),
    viewer,
  )
  return { view, clock: battleClock(players, history, playerSides) }
}
const project = (
  value: ReturnType<typeof screen>,
  prompts: WatchReminderPrompt[] = [],
  described?: (text: string) => string | null,
  describedReminder?: (reminder: RosterReminder) => string | null,
) =>
  watchBattle(
    value.view,
    value.clock,
    [],
    () => undefined,
    prompts,
    1000,
    'https://praetorium.test/api/watch/battles/battle',
    described,
    describedReminder,
  )

describe('watch battle snapshot', () => {
  it('reads scores and CP from the saved battle flow', () => {
    const value = screen([...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }]])
    expect(project(value)?.sides).toEqual([
      { index: 0, name: 'Alice', yours: true, vp: 5, cp: 1 },
      { index: 1, name: 'Bob', yours: false, vp: 0, cp: 1 },
    ])
  })

  it('counts an allied side once without summing its shared resources twice', () => {
    const value = screen(
      [...started(), ['carol', builtRoster('Allies', [])], [ALICE, { kind: 'score', category: 'primary', delta: 5 }]],
      'carol',
      [ALICE, BOB, 'carol'],
      [0, 1, 0],
    )
    expect(project(value)?.sides).toEqual([
      { index: 0, name: 'Alice & carol', yours: true, vp: 5, cp: 1 },
      { index: 1, name: 'Bob', yours: false, vp: 0, cp: 1 },
    ])
  })

  it('does not publish a battle still in setup', () => {
    const value = screen()
    value.view.status = 'setup'
    expect(project(value)).toBeNull()
  })

  it('lets a spectator follow the score with no side as theirs and nothing private', () => {
    const value = screen([...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }]])
    value.view = battleView(
      { token: 'battle' },
      NAMES,
      reduceBattle(PLAYERS, log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])),
      '',
    )
    const prompts = [
      { reminders: [personalReminder('note')], moment: 'Now', context: { round: 1, activePlayerId: ALICE, phase: 'command' as const } },
    ]
    expect(project(value, prompts)).toMatchObject({
      sides: [
        { index: 0, yours: false, vp: 5 },
        { index: 1, yours: false, vp: 0 },
      ],
      objectives: [],
      reminders: [],
    })
  })

  // A Detachment rule only VS Data lists is fielded with blank words; one any card prints has words of its own.
  it.each([
    ['blank', ''],
    ['its own', 'Its words.'],
  ])('describes an alert frozen with its VS Data record by that record’s summary, its words %s', (_words, description) => {
    const recorded = { ...personalReminder('detachment:guard/oath:army'), description, vsDataId: 'host.guard.oath' }
    const prompts = [{ reminders: [recorded], moment: 'Now', context: { round: 1, activePlayerId: ALICE, phase: 'command' as const } }]
    expect(project(screen(), prompts, undefined, () => 'By its record.')?.reminders[0]?.description).toBe('By its record.')
  })

  // The phone's dialog shows a recorded alert it finds no summary for by its name alone, so the watch does too.
  it('shows an alert frozen with its VS Data record by its name alone where that record has no summary, whatever its words', () => {
    const recorded = { ...personalReminder('detachment:guard/oath:army'), description: 'Its words.', vsDataId: 'host.guard.oath' }
    const prompts = [{ reminders: [recorded], moment: 'Now', context: { round: 1, activePlayerId: ALICE, phase: 'command' as const } }]
    expect(project(screen(), prompts, undefined, () => null)?.reminders[0]).toMatchObject({ title: recorded.ability, description: '' })
  })

  it('passes the live address through the shell contract', () => {
    expect(parseWatchBattle(project(screen()))?.liveUrl).toBe('https://praetorium.test/api/watch/battles/battle')
  })

  it('shows the owner their own objective', () => {
    const card = { key: 'purpose', name: 'Purpose' }
    const value = screen(
      [...started(), [BOB, { kind: 'set-prep', stratagems: [], secondaries: [card], primary: null, secondaryMode: 'fixed' }]],
      BOB,
    )
    expect(project(value)?.objectives).toEqual([
      { id: 'purpose', name: 'Purpose', kind: 'Secondary', points: 0, summary: 'Check the full card on your iPhone.' },
    ])
  })

  it.each([0, 1, 3])('publishes %i saved personal reminders', (count) => {
    const command = builtRoster('Army', [])
    if (command.kind !== 'attach-roster') throw new Error('Expected roster')
    command.roster.reminders = Array.from({ length: count }, (_, index) => personalReminder(String(index)))
    const value = screen([[ALICE, command], ...started().slice(1)])
    const reminders = value.view.players.find((player) => player.isViewer)?.roster?.reminders ?? []
    expect(
      project(value, [{ reminders, moment: 'Start of your Command phase', context: { round: 1, activePlayerId: ALICE, phase: 'command' } }])
        ?.reminders,
    ).toHaveLength(count)
  })

  it('retains the server read timestamp instead of renewing cached data', () => {
    expect(project(screen())?.updatedAt).toBe(1000)
  })

  it('preserves scoring round restrictions and alternative payouts', () => {
    const award: MissionAward = {
      vp: 3,
      per: null,
      mode: null,
      max: null,
      group: 'tier',
      criteria: 'Hold one objective.',
      trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: 2, roundMax: 4 },
    }
    const value = screen([
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [],
          secondaries: [],
          primary: { key: 'primary', name: 'Primary', awards: [award, { ...award, vp: 5, criteria: 'Hold two objectives.' }] },
          secondaryMode: 'fixed',
        },
      ],
      ...started(),
    ])
    expect(project(value)?.objectives[0]?.summary).toBe(
      'End of your turn · Battle rounds 2–4: 3 VP. Hold one objective.\n\nor · End of your turn · Battle rounds 2–4: 5 VP. Hold two objectives.',
    )
  })

  it('describes an alert held only as a token by the plain text the phone gives it, and never prints an award’s token', () => {
    const rule = '⟦0000abcd:plain:0123456789abcdef⟧'
    const command = builtRoster('Army', [])
    if (command.kind !== 'attach-roster') throw new Error('Expected roster')
    command.roster.reminders = [{ ...personalReminder('rule'), description: rule }]
    const award: MissionAward = {
      vp: 3,
      per: null,
      mode: null,
      max: null,
      group: null,
      criteria: rule,
      trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
    }
    const value = screen([
      [ALICE, command],
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [],
          secondaries: [],
          primary: { key: 'primary', name: 'Primary', awards: [award] },
          secondaryMode: 'fixed',
        },
      ],
      ...started().slice(1),
    ])
    const reminders = value.view.players.find((player) => player.isViewer)?.roster?.reminders ?? []
    const snapshot = project(
      value,
      [{ reminders, moment: 'Start of your Command phase', context: { round: 1, activePlayerId: ALICE, phase: 'command' } }],
      () => null,
      (reminder) => (reminder.description === rule ? 'Hold the centre.' : null),
    )
    expect([snapshot?.reminders[0]?.description, snapshot?.objectives[0]?.summary]).toEqual([
      'Hold the centre.',
      'End of your turn · Any battle round: 3 VP.',
    ])
  })

  it('describes an alert saved without words by its rule, and keeps words its author wrote', () => {
    const snapshot = project(
      screen(),
      [
        {
          context: { round: 1, activePlayerId: ALICE, phase: 'command' },
          moment: 'Start of your Command phase',
          reminders: [{ ...personalReminder('upgrade'), description: '' }, personalReminder('note')],
        },
      ],
      () => null,
      () => 'Rebuild destroyed models.',
    )
    expect(snapshot?.reminders.map((reminder) => reminder.description)).toEqual(['Rebuild destroyed models.', 'A personal note.'])
  })

  it('describes a VS Data award by its summary', () => {
    const award: MissionAward = {
      vp: 3,
      per: null,
      mode: null,
      max: null,
      group: null,
      id: 'pack.primary.o1-s1',
      criteria: null,
      trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
    }
    const value = screen([
      [
        ALICE,
        {
          kind: 'set-prep',
          stratagems: [],
          secondaries: [],
          primary: { key: 'primary', name: 'Primary', awards: [award] },
          secondaryMode: 'fixed',
        },
      ],
      ...started(),
    ])
    const snapshot = project(value, [], (text) => (text === 'mission-award:pack.primary.o1-s1' ? 'Hold the centre.' : null))
    expect(snapshot?.objectives[0]?.summary).toBe('End of your turn · Any battle round: 3 VP. Hold the centre.')
  })

  it('stops the projected clock while paused', () => {
    expect(project(screen([...started(), [ALICE, { kind: 'pause-clock' }]]))?.turnRunning).toBe(false)
  })

  it('bounds unicode snapshots and reports reminders left on the phone', () => {
    const value = screen()
    const prompts: WatchReminderPrompt[] = [
      {
        context: { round: 1, activePlayerId: ALICE, phase: 'command' },
        moment: '😀'.repeat(160),
        reminders: Array.from({ length: 100 }, (_, index) => ({
          ...personalReminder(String(index)),
          ability: '😀'.repeat(80),
          description: '😀'.repeat(10000),
        })),
      },
    ]
    const result = project(value, prompts)
    expect({
      valid: parseWatchBattle(result) !== null,
      bounded: new TextEncoder().encode(JSON.stringify(result)).length < MAX_WATCH_MESSAGE_BYTES,
      count: result?.reminders.length,
      more: result?.moreReminders,
    }).toEqual({ valid: true, bounded: true, count: 20, more: 80 })
  })

  it('keeps escaped reminder text within the native delivery limit', () => {
    const result = project(screen(), [
      {
        context: { round: 1, activePlayerId: ALICE, phase: 'command' },
        moment: 'Start of your Command phase',
        reminders: Array.from({ length: 20 }, (_, index) => ({ ...personalReminder(String(index)), description: '\u0000'.repeat(500) })),
      },
    ])
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-watch-battle', snapshot: result }))?.kind).toBe(
      'watch-battle',
    )
  })
})

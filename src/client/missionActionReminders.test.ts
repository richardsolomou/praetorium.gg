import { describe, expect, it } from 'vitest'
import type { MissionAction } from '../contracts/missions'
import { missionActionReminderStorageKey, missionActionReminders, missionActionRemindersEnabled } from './missionActionReminders'

const action = (name: string): MissionAction => ({ id: name.toLowerCase(), name })

const references = new Map([
  ['primary', { key: 'primary', name: 'Primary', actions: [action('Raise the Banner')] }],
  ['active', { key: 'active', name: 'Active', actions: [action('Scan'), action('Transmit')] }],
  ['resolved', { key: 'resolved', name: 'Resolved', actions: [action('Do not remind')] }],
  ['same', { key: 'same', name: 'Cleanse', actions: [action('CLEANSE')] }],
])

describe('mission action reminders', () => {
  it('defaults the per-battle preference on', () => {
    expect([missionActionReminderStorageKey('battle'), missionActionRemindersEnabled(null), missionActionRemindersEnabled('off')]).toEqual([
      'praetorium.action-reminders.battle',
      true,
      false,
    ])
  })

  it('includes every action from the primary and active secondary cards', () => {
    expect(
      missionActionReminders(
        {
          primaryCard: { key: 'primary', name: 'Primary' },
          secondaries: [
            { key: 'active', name: 'Active', status: 'active' },
            { key: 'resolved', name: 'Resolved', status: 'achieved' },
          ],
        },
        (key) => references.get(key),
        1,
      ),
    ).toEqual([
      expect.objectContaining({ key: 'mission-action:primary:0', ability: 'Primary: Raise the Banner' }),
      expect.objectContaining({ key: 'mission-action:active:0', ability: 'Active: Scan' }),
      expect.objectContaining({ key: 'mission-action:active:1', ability: 'Active: Transmit' }),
    ])
  })

  it('uses a shooting-phase start timing on the player turn', () => {
    expect(
      missionActionReminders({ primaryCard: { key: 'primary', name: 'Primary' }, secondaries: [] }, (key) => references.get(key), 1)[0]
        ?.timings,
    ).toEqual([{ moment: 'phase-start', phase: 'shooting', turn: 'your-turn' }])
  })

  it('does not repeat an action with the same name as its card', () => {
    expect(
      missionActionReminders({ primaryCard: { key: 'same', name: 'Cleanse' }, secondaries: [] }, (key) => references.get(key), 1)[0]
        ?.ability,
    ).toBe('Cleanse')
  })

  it('describes the action by its VS Data ID', () => {
    expect(
      missionActionReminders({ primaryCard: { key: 'primary', name: 'Primary' }, secondaries: [] }, (key) => references.get(key), 1)[0]
        ?.description,
    ).toBe('raise the banner')
  })

  it('omits cards whose reference or actions are unavailable', () => {
    expect(
      missionActionReminders(
        { primaryCard: { key: 'missing', name: 'Missing' }, secondaries: [{ key: 'active', name: 'Active', status: 'active' }] },
        () => undefined,
        1,
      ),
    ).toEqual([])
  })

  it('waits for the round an action can first be started in', () => {
    const late = new Map([
      ['late', { actions: [{ ...action('Signal'), starts: { phase: 'shooting' as const, turn: 'own' as const, fromRound: 2 } }] }],
    ])
    const due = (round: number) =>
      missionActionReminders({ primaryCard: { key: 'late', name: 'Late' }, secondaries: [] }, (key) => late.get(key), round)
    expect([due(1).length, due(2).length]).toEqual([0, 1])
  })

  it('leaves out an action started outside its player’s Shooting phase, where the tracker never reminds', () => {
    const elsewhere = new Map([
      ['card', { actions: [{ ...action('Dig In'), starts: { phase: 'command' as const, turn: 'own' as const } }] }],
    ])
    expect(missionActionReminders({ primaryCard: { key: 'card', name: 'Card' }, secondaries: [] }, (key) => elsewhere.get(key), 1)).toEqual(
      [],
    )
  })
})

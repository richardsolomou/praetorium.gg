import type { MissionAction } from '../contracts/missions'
import type { Phase } from '../core/battlePhases'
import type { RosterReminder } from '../core/reminders'

type MissionCard = { key: string; name: string }
type SecondaryCard = MissionCard & { status: string }
type MissionHand = { primaryCard: MissionCard | null; secondaries: readonly SecondaryCard[] }
type MissionReference = { actions: readonly MissionAction[] }

export const MISSION_ACTION_REMINDER_PREFIX = 'mission-action:'

export const missionActionReminderStorageKey = (battleToken: string) => `praetorium.action-reminders.${battleToken}`

export const missionActionRemindersEnabled = (stored: string | null) => stored !== 'off'

/**
 * Mission actions due at the start of the active player's `phase` in `round`, each described by its VS Data action ID,
 * whose summary the reminder shows: the phase its pack starts it in, or the Shooting phase where the pack says nothing.
 * One its pack starts only in the opponent's turn is left out: only the active player is reminded, and they cannot start it.
 */
export function missionActionReminders(
  side: MissionHand,
  referenceFor: (key: string) => MissionReference | undefined,
  round: number,
  phase: Phase,
): RosterReminder[] {
  const cards = [...(side.primaryCard ? [side.primaryCard] : []), ...side.secondaries.filter((card) => card.status === 'active')]

  return cards.flatMap((card) =>
    (referenceFor(card.key)?.actions ?? []).flatMap((action, index) =>
      (action.starts?.phase ?? 'shooting') !== phase || action.starts?.turn === 'opponent' || (action.starts?.fromRound ?? 1) > round
        ? []
        : [
            {
              key: `${MISSION_ACTION_REMINDER_PREFIX}${card.key}:${index}`,
              ability: card.name.toLocaleLowerCase() === action.name.toLocaleLowerCase() ? card.name : `${card.name}: ${action.name}`,
              description: action.id,
              timings: [{ moment: 'phase-start' as const, phase: action.starts?.phase ?? 'shooting', turn: 'your-turn' as const }],
            },
          ],
    ),
  )
}

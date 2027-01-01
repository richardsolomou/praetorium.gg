import type { BattleEndReason, Command, SubmitResult } from '../core/battle'
import type { BattleView } from '../core/battleView'
import { isGuestSeat } from '../core/newBattle'
import { isCustomPick } from '../core/customUnits'
import { isPatrolList } from '../core/combatPatrol'
import { captureWrite } from './mutationTelemetry'
import { armyVariantCounts, rosterVariantProperties } from './rosterTelemetry'

const lifecycleEvents: Partial<Record<Command['kind'], string>> = {
  'attach-roster': 'battle_roster_attached',
  'begin-battle': 'battle_started',
  'reopen-battle': 'battle_reopened',
}

/** So a solo try-out is not read as a game played between people. */
function gameKind(view: BattleView) {
  return {
    player_count: view.settings.playerCount,
    automated_seats: view.players.filter((player) => player.automated).length,
    guest_seats: view.players.filter((player) => isGuestSeat(player.id)).length,
    limit: view.settings.limit,
    manual: Boolean(view.settings.manual),
    // Scored by hand only until its missions are in, which a manually tracked battle never is.
    missions_later: Boolean(view.settings.missionsLater),
    armies_missing: view.players.filter((player) => !player.roster).length,
    sealed_event: view.sealedEventToken !== null,
    refereed: Boolean(view.referee),
    round: view.round,
    // Minutes each side has on its chess clock, null for none; fixed when an organizer set it, which no player command records.
    clock_limit_minutes: view.settings.clockLimitMinutes ?? null,
    clock_fixed: view.clockFixed,
  }
}

/**
 * Only a built list's id names its saved source, since a pasted list's id is whatever the client sent; a sealed list
 * drops its id, so it counts as unsaved.
 */
const savedSource = (roster: { id?: string; built?: unknown } | null | undefined) => (roster?.built ? roster.id : undefined)

async function variantProperties(command: Command, view: BattleView | undefined) {
  // A friend's loan reports nothing, so it does not credit its borrower with the lender's variants.
  if (command.kind === 'attach-roster') return rosterVariantProperties(command.roster.lentBy ? undefined : savedSource(command.roster))
  if (command.kind === 'begin-battle' && view) return armyVariantCounts(view.players.map((player) => savedSource(player.roster)))
  return {}
}

export async function captureBattleCommand(
  userId: string,
  battleId: string,
  command: Command,
  {
    result,
    finished,
    filled,
    dealt,
    screen,
  }: { result: SubmitResult; finished?: BattleEndReason; filled?: true; dealt?: true; screen?: { view: BattleView } },
  duration: number,
  delivery: 'direct' | 'sync',
) {
  captureWrite(userId, 'battle_command_submitted', delivery, {
    battle_id: battleId,
    command: command.kind,
    outcome: result.outcome,
    ...(result.outcome === 'refused' ? { reason: result.code } : {}),
    ...(command.kind === 'set-setup-step' || command.kind === 'set-setup-checked' ? { setup_step: command.step } : {}),
    ...(command.kind === 'set-setup-checked' && command.tick ? { setup_part: command.tick.part } : {}),
    ...(command.kind === 'set-setup-checked' && command.missions ? { setup_part: 'missions' } : {}),
    ...(command.kind === 'set-unit-formation' ? { formation: command.formation } : {}),
    ...(command.kind === 'configure-battle' ? { clock_limit_minutes: command.clockLimitMinutes } : {}),
    ...('missed' in command && command.missed ? { missed: true } : {}),
    ...(command.kind === 'adjust-cp' && (command.ability || command.claim || command.exemptClaim) && result.outcome === 'appended'
      ? { ability_cp: 1 }
      : {}),
    ...(command.kind === 'use-starting-plan' ? { placed_count: command.placements.length } : {}),
    // Setup can still leave out one that no longer fits, or its player never use the plan.
    ...(command.kind === 'attach-roster'
      ? { listed_embark_count: command.roster.built?.units.filter((unit) => unit.plannedStart?.formation === 'embarked').length ?? 0 }
      : {}),
    duration_ms: Math.round(duration),
  })
  if (result.outcome !== 'appended') return
  const event = lifecycleEvents[command.kind]
  if (!event && !finished && !filled && !dealt) return
  const kind = screen ? gameKind(screen.view) : {}
  // A draft becomes a battle once its last army is chosen.
  if (filled) captureWrite(userId, 'battle_created', delivery, { battle_id: battleId, draft: true, ...kind })
  if (dealt) captureWrite(userId, 'battle_missions_dealt', delivery, { battle_id: battleId, ...kind })
  if (event)
    captureWrite(userId, event, delivery, {
      battle_id: battleId,
      ...kind,
      ...(await variantProperties(command, screen?.view)),
      // A pasted list has no fielded picks, so it counts as having no custom unit.
      ...(command.kind === 'attach-roster'
        ? {
            has_custom_units: (command.roster.built?.picks ?? []).some(isCustomPick),
            has_combat_patrol: isPatrolList(command.roster.built),
          }
        : {}),
    })
  if (finished) captureWrite(userId, 'battle_finished', delivery, { battle_id: battleId, reason: finished, ...kind })
}

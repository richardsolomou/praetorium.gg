import type { BattleWorkspace } from '../contracts/battleWorkspace'
import { actingSeat, type Command } from '../core/battle'
import { battleClock } from '../core/battleClock'
import { battleReport } from '../core/battleReport'
import { battleTimeline } from '../core/battleReplay'
import { battleView, saysOffLeaderboard } from '../core/battleView'
import { appendLocalCommand, localBattleState, resolveLocalDraw } from '../core/offlineBattle'
import { hydrateAuthoritativeAwards, resolvedMissionForSide, battleRulesRefusal, battleViewRules, withRulesCards } from './battleRules'
import type { LoadedRules } from './rules'

type Workspace = Pick<BattleWorkspace, 'battle' | 'players' | 'log' | 'refereeName' | 'offLeaderboard'>

export const workspaceReport = ({ players, log }: Pick<BattleWorkspace, 'players' | 'log'>, rules: LoadedRules | undefined) =>
  battleReport(
    players,
    log,
    players.map((player) => player.id),
    players.map((player) => player.side),
    rules,
  )

/** The battle screen a log folds to without the service: on the device for an offline battle, and for the sample battle. */
export function workspaceScreen(workspace: Workspace, viewerId: string, rules: LoadedRules | undefined) {
  const state = localBattleState(workspace.players, workspace.log)
  if (rules) hydrateAuthoritativeAwards(state, rules)
  const view = battleView(
    workspace.battle,
    workspace.players,
    state,
    viewerId,
    workspace.refereeName ?? null,
    battleViewRules(state, rules),
  )
  const missions = [...new Set(workspace.players.map((player) => player.side))].map((side) => ({
    side,
    mission: rules ? resolvedMissionForSide(state, rules, side) : null,
  }))
  // A referee's mission is the side they act from, the opener's, as the service draws it.
  const viewerSide = state.players.find((player) => player.id === actingSeat(state, viewerId))?.side
  const report = state.status === 'finished' ? workspaceReport(workspace, rules) : []
  const labels = new Map(report.map((entry) => [entry.seq, entry.text]))
  return {
    kind: 'battle' as const,
    view: saysOffLeaderboard(state, workspace.players, {
      keptOff: Boolean(workspace.offLeaderboard),
      // Only the service knows an imported score from one entered here, and says so in `offLeaderboard`.
      imported: state.result?.reason === 'reported' && !workspace.offLeaderboard,
    })
      ? { ...view, offLeaderboard: true as const }
      : view,
    clock: battleClock(
      workspace.players.map((player) => player.id),
      workspace.log,
      workspace.players.map((player) => player.side),
      workspace.players.filter((player) => player.automated).map((player) => player.id),
    ),
    mission: missions.find((mission) => mission.side === viewerSide)?.mission ?? null,
    missions,
    ...(state.status === 'finished'
      ? {
          timeline: battleTimeline(
            workspace.players.map((player) => player.id),
            workspace.log,
            workspace.players.map((player) => player.side),
          ).map((point) => ({ ...point, text: labels.get(point.seq) ?? 'Undone action' })),
        }
      : {}),
  }
}

/**
 * Checks `command` against `workspace` and appends it the way the service records it, or names the rules data refusing
 * it. A referee's command is recorded as the opener's seat, as the service records it.
 */
export function appendWithRules(
  workspace: Pick<BattleWorkspace, 'players' | 'log'>,
  sender: string,
  submitted: Command,
  rules: LoadedRules,
  recordedAt: number,
  randomIndex: (limit: number) => number,
) {
  const state = localBattleState(workspace.players, workspace.log)
  const viewerId = actingSeat(state, sender) ?? sender
  hydrateAuthoritativeAwards(state, rules)
  const command = resolveLocalDraw(
    workspace.players,
    workspace.log,
    viewerId,
    withRulesCards(state, viewerId, submitted, rules),
    randomIndex,
  )
  const refused = battleRulesRefusal(state, viewerId, command, rules)
  if (refused) return { refused }
  return { command, log: appendLocalCommand(workspace.players, workspace.log, viewerId, command, recordedAt) }
}

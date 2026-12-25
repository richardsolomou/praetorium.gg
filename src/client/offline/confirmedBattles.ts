import { posthog } from 'posthog-js'
import { bundledPostHog } from '../../contracts/posthog'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import {
  applyChanges,
  BATTLE_PARTS_VERSION,
  type BattleChanges,
  type BattleMarks,
  type BattleSince,
  heldFrom,
  type HeldBattle,
  sinceOf,
} from '../../core/battleParts'
import type * as Server from '../../server/functions'

type Copy = Omit<BattleWorkspace, 'log'>
type Answered<Answer> = Answer extends { view: unknown } ? Omit<Answer, 'marks' | 'workspace'> : never
/** Without what the service sends beside it for the answers after it. */
export type BattleScreen = Answered<NonNullable<Awaited<ReturnType<typeof Server.openBattle>>>>
type Held = HeldBattle<BattleScreen, Copy>
/** `workspace` is the history a seat's device keeps, and `held` what the next answer can start from. */
export type BattleAnswer = { screen: BattleScreen; workspace?: BattleWorkspace; held?: Held | null }
/** `base` is the answer the request starts from. */
export type BattleRequest = { token: string; owner: string | null; order: number; base: Held | null }
export type AnsweredBattle =
  | { screen: BattleScreen; marks?: BattleMarks; workspace?: BattleWorkspace; changes?: undefined }
  | { changes: BattleChanges<Copy> }

/** Failed checks after which this page stops asking for changes, until it is loaded again. */
const FAILURES_MAX = 2
let failures = 0
let requests = 0
const watched = new Map<string, number>()
const confirmed = new Map<string, BattleAnswer & Pick<BattleRequest, 'owner' | 'order'>>()

/**
 * Kept apart from the query cache, which can hold a predicted screen, and from the saved copy, which can hold presses
 * still to sync.
 */
export function watchBattleAnswers(token: string) {
  watched.set(token, (watched.get(token) ?? 0) + 1)
  return () => {
    const left = watched.get(token)! - 1
    if (left) return void watched.set(token, left)
    watched.delete(token)
    confirmed.delete(token)
  }
}

/** `order` decides between two answers at the same sequence. */
export function battleRequest(token: string, owner: string | null): BattleRequest {
  const held = confirmed.get(token)
  return { token, owner, order: ++requests, base: (held?.owner === owner && held.held) || null }
}

/**
 * Undefined asks for the answer as it was before changes were sent, wherever the `small-battle-answers` flag is off; a
 * page PostHog hasn't reached asks for changes.
 */
export function battleSince({ base }: BattleRequest, log: boolean): BattleSince | undefined {
  if (failures >= FAILURES_MAX || (bundledPostHog && posthog.isFeatureEnabled('small-battle-answers') === false)) return undefined
  return sinceOf(base, { log })
}

/**
 * Changes join only the confirmed answer the request was sent with; null when they don't add up to what the service
 * compared, which forgets the battle's answers and is counted under `asked`.
 */
export function wholeAnswer({ token, base }: BattleRequest, answer: AnsweredBattle, asked: string): BattleAnswer | null {
  if (!answer.changes) {
    const { screen, marks, workspace } = answer
    return { screen, workspace, held: heldFrom({ screen, marks, workspace }) }
  }
  const held = base && applyChanges(base, answer.changes)
  if (held) return { screen: held.screen, workspace: held.log && held.copy ? { ...held.copy, log: [...held.log] } : undefined, held }
  failures++
  confirmed.delete(token)
  posthog.capture('battle_answer_mismatched', { asked, parts_version: BATTLE_PARTS_VERSION })
  return null
}

/** An answer for anyone else holds what this account may not see. */
export const answersFor = ({ screen }: Pick<BattleAnswer, 'screen'>, owner: string | null) =>
  screen.kind === 'battle' && screen.view.viewerId === owner

/**
 * A lower sequence is older, and at the same one the answer whose request started first is; an answer for another
 * account than the one that asked is never kept.
 */
export function newestAnswer({ token, owner, order }: BattleRequest, answer: BattleAnswer): BattleAnswer {
  if (answer.screen.kind === 'battle' && !answersFor(answer, owner)) {
    confirmed.delete(token)
    return answer
  }
  const held = confirmed.get(token)
  if (held?.owner === owner) {
    const ahead = held.screen.view.seq - answer.screen.view.seq
    if (ahead > 0 || (ahead === 0 && held.order > order)) return held
  }
  if (watched.has(token)) confirmed.set(token, { ...answer, owner, order })
  return answer
}

export function forgetBattleAnswers(token?: string) {
  if (token === undefined) confirmed.clear()
  else confirmed.delete(token)
}

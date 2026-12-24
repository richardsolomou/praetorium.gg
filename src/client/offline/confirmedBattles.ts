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
/** A battle's screen as pages show it, without what the service sends beside it for the answers after it. */
export type BattleScreen = Answered<NonNullable<Awaited<ReturnType<typeof Server.openBattle>>>>
type Held = HeldBattle<BattleScreen, Copy>
/** What the service answers about a battle: its screen, for a seat the history the device keeps, and what the next answer can start from. */
export type BattleAnswer = { screen: BattleScreen; workspace?: BattleWorkspace; held?: Held | null }
/** A request that will bring a battle's screen, whether it sends a command or only reads, and the answer it starts from. */
export type BattleRequest = { token: string; owner: string | null; order: number; base: Held | null }
/** The service's answer in either form: a whole screen, or only what changed since the one the request started from. */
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
 * Keeps the service's newest answer for a battle while a page shows it, apart from the query cache, which can hold a
 * screen worked out on this device, and from the saved copy, which can hold presses still to sync. A battle only
 * downloaded for offline use keeps none.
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

/** Numbers a request as it starts, which decides between two answers at the same sequence, and notes the answer it starts from. */
export function battleRequest(token: string, owner: string | null): BattleRequest {
  const held = confirmed.get(token)
  return { token, owner, order: ++requests, base: (held?.owner === owner && held.held) || null }
}

/**
 * What to ask the service to answer from: only what changed since the confirmed answer the request starts from, or the
 * whole battle with its history, in one read. Undefined asks for the answer as it was before changes were sent, wherever
 * the `small-battle-answers` flag is off. A page PostHog hasn't reached asks for changes.
 */
export function battleSince({ base }: BattleRequest, log: boolean): BattleSince | undefined {
  if (failures >= FAILURES_MAX || (bundledPostHog && posthog.isFeatureEnabled('small-battle-answers') === false)) return undefined
  return sinceOf(base, { log })
}

/**
 * The whole answer `answer` stands for: changes are joined onto the confirmed answer the request was sent with, never onto
 * a prediction or whatever has landed since. Null when they don't add up to what the service compared, which shows
 * nothing, forgets the battle's answers, and is counted under `asked`, the command or read that was answered.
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

/** Whether `answer` is a seat's own, for `owner`: one for anyone else holds what this account may not see. */
export const answersFor = ({ screen }: Pick<BattleAnswer, 'screen'>, owner: string | null) =>
  screen.kind === 'battle' && screen.view.viewerId === owner

/**
 * The newer of `answer` and the newest one before it. The command queue and a refetch can both be asking, and either can
 * land first. A lower sequence is older; at the same one, as when a player joins or an army is rewritten in place, so is
 * the answer whose request started first. A seat's answer for another account than the one that asked is never kept.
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

/** The history of the newest answer this page holds for a battle, where that answer is `owner`'s and shows it at `seq`. */
export function confirmedHistory(token: string, owner: string, seq: number) {
  const held = confirmed.get(token)
  return held?.owner === owner && held.screen.view.seq === seq ? held.workspace : undefined
}

/** Forgets a battle's answers, as when it can no longer be read, or every battle's as the account goes. */
export function forgetBattleAnswers(token?: string) {
  if (token === undefined) confirmed.clear()
  else confirmed.delete(token)
}

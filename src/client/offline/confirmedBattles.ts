import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import type * as Server from '../../server/functions'

export type BattleScreen = Extract<NonNullable<Awaited<ReturnType<typeof Server.openBattle>>>, { view: unknown }>
/** What the service answers about a battle: its screen, and for a seat the history the device keeps. */
export type BattleAnswer = { screen: BattleScreen; workspace?: BattleWorkspace }
/** A request that will bring a battle's screen, whether it sends a command or only reads. */
export type BattleRequest = { token: string; owner: string | null; order: number }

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

/** Numbers a request as it starts, which decides between two answers at the same sequence. */
export const battleRequest = (token: string, owner: string | null): BattleRequest => ({ token, owner, order: ++requests })

/**
 * The newer of `answer` and the newest one before it. The command queue and a refetch can both be asking, and either can
 * land first. A lower sequence is older; at the same one, as when a player joins or an army is rewritten in place, so is
 * the answer whose request started first.
 */
export function newestAnswer({ token, owner, order }: BattleRequest, answer: BattleAnswer): BattleAnswer {
  const held = confirmed.get(token)
  if (held?.owner === owner) {
    const ahead = held.screen.view.seq - answer.screen.view.seq
    if (ahead > 0 || (ahead === 0 && held.order > order)) return held
  }
  if (watched.has(token)) confirmed.set(token, { ...answer, owner, order })
  return answer
}

/** Forgets a battle's answers, as when it can no longer be read, or every battle's as the account goes. */
export function forgetBattleAnswers(token?: string) {
  if (token === undefined) confirmed.clear()
  else confirmed.delete(token)
}

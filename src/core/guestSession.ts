import type { BattleState } from './battle'

/**
 * Null when allowed: only a finished battle moves, so no device can be mid-turn as the guest's seat when the account takes
 * it over.
 */
export function guestClaimRefusal(state: Pick<BattleState, 'status'>, seatIds: readonly string[], claimantId: string) {
  if (seatIds.includes(claimantId)) return 'you already have a seat in this battle'
  if (state.status !== 'finished') return 'finish the battle before adding it to your record'
  return null
}

/**
 * Rewritten on read, as sender and wherever a command names the seat; the stored commands keep the seat they were written
 * with.
 */
export function claimedLog<T extends { by: string; command: unknown }>(
  log: readonly T[],
  claims: readonly { seatId: string; userId: string }[],
): T[] {
  if (!claims.length) return [...log]
  const accounts = new Map(claims.map(({ seatId, userId }) => [seatId, userId]))
  return log.map((entry) => ({ ...entry, by: accounts.get(entry.by) ?? entry.by, command: claimedCommand(entry.command, accounts) }))
}

/** A reported score is the one command keyed by seat, so its score map is the one place a seat is renamed as a key. */
function claimedCommand<T>(command: T, accounts: ReadonlyMap<string, string>): T {
  if (!command || typeof command !== 'object' || Array.isArray(command)) return renameSeats(command, accounts)
  const { kind, vp } = command as { kind?: unknown; vp?: unknown }
  const keyed =
    kind === 'report-result' && vp && typeof vp === 'object' && !Array.isArray(vp)
      ? ({
          ...(command as object),
          vp: Object.fromEntries(Object.entries(vp).map(([seat, score]) => [accounts.get(seat) ?? seat, score])),
        } as T)
      : command
  return renameSeats(keyed, accounts)
}

/** Only whole values, so free text that mentions a seat keeps its words. */
function renameSeats<T>(value: T, accounts: ReadonlyMap<string, string>): T {
  if (typeof value === 'string') return (accounts.get(value) ?? value) as T
  if (Array.isArray(value)) return value.map((item: unknown) => renameSeats(item, accounts)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renameSeats(item, accounts)])) as T
  return value
}

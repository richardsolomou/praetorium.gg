import type { FrozenCombat } from '../core/commands'

/**
 * What a battle's log may hold of frozen armies, serialized: one army's freeze, and every army's in one battle. A battle's
 * budget counts every attachment its log fielded, since a replay frame reads the one it shows, so a battle whose lists were
 * corrected several times holds a few large armies' freezes.
 */
export const FROZEN_ARMY_BYTES = 400 * 1024
export const FROZEN_BATTLE_BYTES = 1024 * 1024
export const frozenCombatBytes = (frozen: FrozenCombat | undefined) =>
  frozen ? new TextEncoder().encode(JSON.stringify(frozen)).length : 0

/**
 * What a battle's log holds of frozen armies: every fielding command's freeze, a list since corrected, replaced or undone
 * included, since the log keeps them all.
 */
export const loggedFrozenBytes = (log: readonly { command: { kind: string; roster?: { frozenCombat?: FrozenCombat } } }[]) =>
  log.reduce(
    (total, entry) => total + (entry.command.kind === 'attach-roster' ? frozenCombatBytes(entry.command.roster?.frozenCombat) : 0),
    0,
  )

/**
 * A fielded list as the battle's log may take it: without its freeze where it would take what the log holds of frozen
 * armies, `loggedBytes` before it, past `FROZEN_BATTLE_BYTES`, which the battle read then takes from the catalogue. The
 * append checks it in the same transaction as the command it appends, after the sequence check.
 */
export function withinBattleFreeze<T extends { frozenCombat?: FrozenCombat; built?: { catalogueId: string } }>(
  roster: T,
  loggedBytes: number,
): T {
  const bytes = frozenCombatBytes(roster.frozenCombat)
  if (!bytes || loggedBytes + bytes <= FROZEN_BATTLE_BYTES) return roster
  console.error({ event: 'combat_freeze_refused', catalogueId: roster.built?.catalogueId, error: 'the battle holds too much frozen' })
  const { frozenCombat: _dropped, ...list } = roster
  return list as T
}

/**
 * TanStack Start flattens the thrown `Response` into a plain `Error` holding its body, so this prefix, not the 409, is all
 * a browser has to recognise the refusal by.
 */
export const ROSTER_NOT_USABLE = 'fix roster errors before using it'

/** Its size, points and Warlord checks have nothing to read in a Combat Patrol. */
export const PATROL_EVENTS = 'Events don’t take Combat Patrol lists yet.'
export const PATROL_EVENT_REFUSAL = `${PATROL_EVENTS} Choose another list.`

/** Combat Patrol units have no datasheet to calculate from. */
export const PATROL_SIMULATOR_REFUSAL = 'The simulator can’t calculate Combat Patrol units yet. Choose another list.'

/** An answer the player can act on, not a fault, so callers keep it out of error tracking. */
export function isRosterNotUsable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && message.startsWith(`${ROSTER_NOT_USABLE}: `)
}

/**
 * How a server function begins its refusal of a roster that cannot be fielded.
 *
 * TanStack Start flattens the thrown `Response` into a plain `Error` holding its body,
 * so the 409 status does not reach the browser. The prefix is all a browser has to
 * recognise the refusal by, so it is named once here for both sides of the wire.
 */
export const ROSTER_NOT_USABLE = 'fix roster errors before using it'

/** Why an event won't seal a Combat Patrol: its size, points and Warlord checks have nothing to read in one. */
export const PATROL_EVENTS = 'Events don’t take Combat Patrol lists yet.'
export const PATROL_EVENT_REFUSAL = `${PATROL_EVENTS} Choose another list.`

/** Why the simulator takes no Combat Patrol: its units have no datasheet to calculate from. */
export const PATROL_SIMULATOR_REFUSAL = 'The simulator can’t calculate Combat Patrol units yet. Choose another list.'

/**
 * Whether a rejection is the server refusing a roster that is over its limit or not legal.
 *
 * The refusal is an answer the player can act on, not a fault: the player sees it,
 * and error tracking keeps the failures worth reading.
 */
export function isRosterNotUsable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const message = (error as { message?: unknown }).message
  return typeof message === 'string' && message.startsWith(`${ROSTER_NOT_USABLE}: `)
}

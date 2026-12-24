import type { Command } from '../../../../core/battle'

/** Changes some battle settings, sending the rest as they stand, and runs `then` once the change is appended. */
export type Configure = (settings: Partial<Omit<Extract<Command, { kind: 'configure-battle' }>, 'kind'>>, then?: () => void) => void

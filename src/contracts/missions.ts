/** By its VS Data ID. */
export type MissionAction = {
  id: string
  name: string
  starts?: { phase: 'command' | 'movement' | 'shooting' | 'charge' | 'fight'; turn: 'own' | 'opponent' | 'any'; fromRound?: number }
}

/**
 * `redraw` puts it back and draws another, `replace` discards it first; without `noEnemy`, a
 * `replace` is one the player judges from the card's summary.
 */
export type WhenDrawn = {
  operation: 'redraw' | 'replace'
  roundMax: number | null
  required?: boolean
  heldCards: string[]
  /**
   * It may be swapped while no enemy model or unit has this characteristic at this value or more.
   */
  noEnemy?: { entity: 'model' | 'unit'; characteristic: 'wounds' | 'starting-strength'; min: number }
}

/**
 * The primary a twist gives both players: each the other's (`opponents`), or one of `candidates`,
 * by the pack's primary IDs, that they agree on or roll for (`shared`).
 */
export type PrimaryReplacement =
  | { with: 'opponents' }
  | {
      with: 'shared'
      candidates: string[]
      agreement: boolean
      roll: { die: string; results: { roll: number; primary: string }[]; reroll: number[] }
    }

/** By its VS Data ID. */
export type MissionTwist = {
  id: string
  name: string
  /** Whether it rewrites the Primary Mission cards. */
  changesPrimary?: boolean
  replacesPrimary?: PrimaryReplacement
}

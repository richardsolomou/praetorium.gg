/** An action a mission card names, by its VS Data ID, and when its pack says it can be started; players read its summary. */
export type MissionAction = {
  id: string
  name: string
  starts?: { phase: 'command' | 'movement' | 'shooting' | 'charge' | 'fight'; turn: 'own' | 'opponent' | 'any'; fromRound?: number }
}

/**
 * What a secondary card lets a player do when it is drawn: put it back and draw another (`redraw`), or discard it and
 * draw another (`replace`). Without `noEnemy`, a `replace` is one the player judges from the card's summary.
 */
export type WhenDrawn = {
  operation: 'redraw' | 'replace'
  roundMax: number | null
  required?: boolean
  heldCards: string[]
  /** It may be swapped while no enemy model or unit has this characteristic at this value or more. */
  noEnemy?: { entity: 'model' | 'unit'; characteristic: 'wounds' | 'starting-strength'; min: number }
}

/**
 * The primary a twist gives both players in place of their own: each the other's (`opponents`), or one of `candidates`,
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

/** An optional twist a pack offers, by its VS Data ID; players read its summary. */
export type MissionTwist = {
  id: string
  name: string
  /** Whether it rewrites the Primary Mission cards. */
  changesPrimary?: boolean
  replacesPrimary?: PrimaryReplacement
}

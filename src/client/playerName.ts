import type { CSSProperties } from 'react'
import { playerColour, sideColour } from '../core/playerColours'

/** For names written outside a battle's sides. */
export const nameColour = (player: { id: string; colour?: string | null }): CSSProperties => ({
  color: sideColour(playerColour(player)).text,
})

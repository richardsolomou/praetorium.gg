import { createContext, useContext } from 'react'

/**
 * Whether loadouts are drawn compact on this device: each weapon tagged Ranged or Melee in place of the headings that
 * sort them, and its profiles folded shut until opened. Kept by the roster's Display menu.
 */
export const CompactLoadout = createContext(false)

export const useCompactLoadout = () => useContext(CompactLoadout)

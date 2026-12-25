import { createContext, useContext } from 'react'

/** Each weapon is tagged Ranged or Melee in place of the headings that sort them, with its profiles folded shut until opened. */
export const CompactLoadout = createContext(false)

export const useCompactLoadout = () => useContext(CompactLoadout)

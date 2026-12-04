import { useEffect } from 'react'

/**
 * Starts the unit dialog over for the unit it builds from and that unit's catalogue, and again as their pricing first
 * arrives.
 */
export function useStartOver(start: () => void, base: string, catalogueId: string, priced: boolean) {
  // eslint-disable-next-line react/exhaustive-effect-dependencies
  useEffect(() => start(), [base, catalogueId, priced, start])
}

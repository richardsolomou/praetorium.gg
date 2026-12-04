import { useEffect, useEffectEvent } from 'react'

/**
 * Starts the unit dialog over for the unit it builds from and that unit's catalogue, and again as their pricing first
 * arrives: never when a refetch of the price only rebuilds the defaults `start` reads, which would throw away the edits
 * the player has made since.
 */
export function useStartOver(start: () => void, base: string, catalogueId: string, priced: boolean) {
  const startOver = useEffectEvent((_base: string, _catalogueId: string, _priced: boolean) => start())
  useEffect(() => startOver(base, catalogueId, priced), [base, catalogueId, priced])
}

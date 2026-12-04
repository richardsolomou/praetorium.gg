import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RosterPick } from '../../../core/roster'

/**
 * Starts the unit dialog over for the unit it builds from and that unit's catalogue, and again as their pricing first
 * arrives. Never when a refetch of the price only rebuilds the defaults `start` reads, nor when the price drops out and
 * comes back for the same unit and catalogue: either would throw away the edits the player has made since.
 */
export function useStartOver(start: () => void, base: string, catalogueId: string, priced: boolean) {
  const started = useRef<{ key: string; priced: boolean } | null>(null)
  const startOver = useEffectEvent(() => start())
  useEffect(() => {
    const key = JSON.stringify([base, catalogueId])
    const was = started.current
    if (was?.key === key && (was.priced || !priced)) return
    started.current = { key, priced }
    startOver()
  }, [base, catalogueId, priced])
}

/**
 * The pick each member of the unit dialog started as, which says what the player changed: read from the defaults when it
 * was added (`firstOf`), so a refetch that rebuilds them doesn't make untouched wargear read as the player's choice. A
 * member added after the refetch starts at the refreshed defaults.
 */
export function useStartingPicks(firstOf: (id: string) => RosterPick) {
  const [started, setStarted] = useState<Readonly<Record<string, RosterPick>>>({})
  return {
    startOf: (id: string) => started[id] ?? firstOf(id),
    /** Starts the dialog over with these members, at today's defaults. */
    startOver: (ids: readonly string[]) => setStarted(Object.fromEntries(ids.map((id) => [id, firstOf(id)]))),
    /** Adds a member at today's defaults. */
    add: (id: string) => setStarted((held) => ({ ...held, [id]: firstOf(id) })),
  }
}

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RosterPick } from '../../../core/roster'

/**
 * Never when a refetch only rebuilds the defaults `start` reads, nor when the price drops out and comes back for the
 * same unit and catalogue, which would throw away the player's edits.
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
 * Kept as each member was added (`firstOf`), so a refetch that rebuilds the defaults doesn't make untouched wargear read
 * as the player's choice.
 */
export function useStartingPicks(firstOf: (id: string) => RosterPick) {
  const [started, setStarted] = useState<Readonly<Record<string, RosterPick>>>({})
  return {
    startOf: (id: string) => started[id] ?? firstOf(id),
    /** Starts the dialog over with these members, at today's defaults. */
    startOver: (ids: readonly string[]) => setStarted(Object.fromEntries(ids.map((id) => [id, firstOf(id)]))),
    add: (id: string) => setStarted((held) => ({ ...held, [id]: firstOf(id) })),
  }
}

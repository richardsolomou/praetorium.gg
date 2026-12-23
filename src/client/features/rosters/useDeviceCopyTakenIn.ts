import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { localWorkQuery } from '../../offline/reads'

/**
 * Whether the builder has caught up with this device's copy of the list it opened. A page the server drew opens on the
 * server's copy, and an edit still waiting to sync arrives once it has hydrated. Until then nothing may print the list or
 * change it by itself: the change would keep that edit out, and the autosave would write the older list over it.
 *
 * Call it after `useRosterAutosave`, whose effect takes the copy in, so both land in one render.
 */
export function useDeviceCopyTakenIn(id: string | undefined, updatedAt: number | undefined) {
  const [takenIn, setTakenIn] = useState(!id)
  const { data: work, isPending } = useQuery({ ...localWorkQuery(), enabled: !takenIn })
  const held = work?.documents[`roster:${id}`]?.data as { updatedAt?: number } | null | undefined
  const caughtUp = !isPending && (held?.updatedAt ?? 0) <= (updatedAt ?? 0)
  useEffect(() => {
    // An effect on purpose: it must commit with the picks the autosave's own effect takes in, never a render before them.
    // oxlint-disable-next-line react/set-state-in-effect
    if (caughtUp) setTakenIn(true)
  }, [caughtUp])
  return takenIn
}

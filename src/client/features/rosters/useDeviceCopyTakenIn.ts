import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { localWorkQuery } from '../../offline/reads'

/**
 * Until the device's copy is in, nothing may print the list or change it by itself, or the autosave would write the
 * server's older list over an unsynced edit; call it after `useRosterAutosave`, whose effect takes the copy in, so both
 * land in one render.
 */
export function useDeviceCopyTakenIn(id: string | undefined, updatedAt: number | undefined) {
  const [takenIn, setTakenIn] = useState(!id)
  const { data: work, isPending } = useQuery({
    ...localWorkQuery(),
    enabled: !takenIn,
    // Every save writes to this work, which no longer matters here once the copy is in.
    notifyOnChangeProps: takenIn ? [] : undefined,
  })
  const held = work?.documents[`roster:${id}`]?.data as { updatedAt?: number } | null | undefined
  const caughtUp = !isPending && (held?.updatedAt ?? 0) <= (updatedAt ?? 0)
  useEffect(() => {
    // An effect on purpose: it must commit with the picks the autosave's own effect takes in, never a render before them.
    // oxlint-disable-next-line react/set-state-in-effect
    if (caughtUp) setTakenIn(true)
  }, [caughtUp])
  return takenIn
}

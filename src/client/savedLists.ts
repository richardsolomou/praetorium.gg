import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { withMember } from '../core/collections'
import { discoverListKey, type DiscoverList } from '../core/rosterTrending'
import { saveList, unsaveList } from './functions'
import { AFTER_WRITE } from './productSignals'
import { savedListKeysQuery, savedListsKey } from './queries'
import { errorMessage } from './queryClient'
import { useHydrated } from './useClientValue'

/**
 * The lists a signed-in player keeps under Saved, and the toggle that saves or removes one. Saving needs a connection:
 * it is never queued on the device, so a failure turns the button back and says why.
 *
 * No server render loads the saved keys, so they read as unknown while hydrating, as favourites do.
 */
export function useSavedLists(enabled: boolean) {
  const queryClient = useQueryClient()
  const query = savedListKeysQuery()
  const hydrated = useHydrated()
  const result = useQuery({ ...query, enabled })
  const data = hydrated ? result.data : undefined
  const saved = useMemo(() => new Set(data ?? []), [data])
  const mutation = useMutation({
    mutationFn: ({ list, save }: { list: DiscoverList; save: boolean }) => (save ? saveList({ data: list }) : unsaveList({ data: list })),
    onMutate: async ({ list, save }) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      return { written: writeSavedKey(queryClient, list, save) }
    },
    onSuccess: (_result, { save }) => {
      if (save) toast.success('Saved. Find it under Saved on Rosters.')
    },
    // Offline the refetch on settle fails too, so without this a failed Save would keep reading Saved.
    onError: (error, { list, save }, context) => {
      undoSavedKey(queryClient, list, save, context?.written)
      toast.error(errorMessage(error))
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: query.queryKey }, AFTER_WRITE),
        queryClient.invalidateQueries({ queryKey: savedListsKey() }, AFTER_WRITE),
      ]),
  })
  const pendingKey = mutation.isPending ? discoverListKey(mutation.variables.list) : null
  return {
    saved,
    // Also unknown after a first load that failed: read as nothing saved, Save would report Saved again on a list already
    // saved, and Remove could not be reached.
    unknown: enabled && data === undefined,
    pendingKey,
    toggle: (list: DiscoverList) => mutation.mutate({ list, save: !saved.has(discoverListKey(list)) }),
    remove: (list: DiscoverList) => mutation.mutate({ list, save: false }),
  }
}

/** Writes a save or removal into the cached keys, and returns the array the cache now holds. */
export function writeSavedKey(queryClient: QueryClient, list: DiscoverList, save: boolean) {
  // The returned array, not the one passed in: structural sharing can store a different one.
  return queryClient.setQueryData<string[]>(savedListKeysQuery().queryKey, (current) =>
    withMember(current ?? [], discoverListKey(list), save),
  )
}

/**
 * Turns a failed write back, but only while the cache still holds the very array `writeSavedKey` returned. Keys removed
 * at sign-out, loaded again for another account, or refetched with other keys are a different array and stay as they
 * are. It compares identity on purpose: another account's equal list would pass a content check. Only this one key
 * flips back, so the rest of the array is untouched.
 */
export function undoSavedKey(queryClient: QueryClient, list: DiscoverList, save: boolean, written: string[] | undefined) {
  queryClient.setQueryData<string[]>(savedListKeysQuery().queryKey, (current) =>
    current && current === written ? withMember(current, discoverListKey(list), !save) : current,
  )
}

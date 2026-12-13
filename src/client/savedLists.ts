import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
 * No server render loads the saved keys, so they read as still loading while hydrating, as favourites do.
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
      // The array the cache holds, which structural sharing can make a different one from the array passed in.
      const written = queryClient.setQueryData<string[]>(query.queryKey, (current) =>
        withMember(current ?? [], discoverListKey(list), save),
      )
      return { written }
    },
    onSuccess: (_result, { save }) => {
      if (save) toast.success('Saved. Find it under Saved on Rosters.')
    },
    // Turns the button back only while the keys are still the ones this save wrote, such as offline, where the refetch
    // on settle fails too. Keys refetched since, or loaded for another account after a sign-out, stay as they are.
    onError: (error, { list, save }, context) => {
      queryClient.setQueryData<string[]>(query.queryKey, (current) =>
        current && current === context?.written ? withMember(current, discoverListKey(list), !save) : current,
      )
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
    loading: enabled && (result.isPending || !hydrated),
    pendingKey,
    toggle: (list: DiscoverList) => mutation.mutate({ list, save: !saved.has(discoverListKey(list)) }),
    remove: (list: DiscoverList) => mutation.mutate({ list, save: false }),
  }
}

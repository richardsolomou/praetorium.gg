import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FileDiff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { Problem } from '../../components/Problem'
import { clearRosterUpdates } from '../../functions'
import { savedRosterChangedIdsKey } from '../../queries/queryKeys'

/**
 * One notice for every list a data update changed since it was saved, at the top of Home and the roster library.
 * Got it clears it for all of them on the server, so it stays gone on every device until a later update changes one;
 * no list is saved or rewritten.
 */
export function RosterUpdatesNotice({ count, filtered = false }: { count: number; filtered?: boolean }) {
  const queryClient = useQueryClient()
  const clear = useMutation({
    mutationFn: () => clearRosterUpdates(),
    onSuccess: async () => {
      queryClient.setQueryData(savedRosterChangedIdsKey(), [])
      await queryClient.invalidateQueries({ queryKey: savedRosterChangedIdsKey() })
    },
  })
  if (!count) return null
  return (
    <div
      data-roster-updates
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-edge bg-sunken px-3 py-2 text-sm text-dim"
    >
      <FileDiff className="size-4 shrink-0 text-discarded" aria-hidden />
      <div className="min-w-0 flex-1 basis-64">
        <p>
          <span className="font-semibold text-bone">{count} of your lists changed in a data update.</span>{' '}
          <span>Check their points and options still hold.</span>
        </p>
        {clear.isError ? <Problem error={clear.error} className="mt-1" /> : null}
      </div>
      <span className="flex gap-2">
        {filtered ? null : (
          <Link to="/rosters" search={{ updates: 'changed' }} className={buttonClass({ variant: 'outline', size: 'sm' })}>
            Show them
          </Link>
        )}
        <Button size="sm" variant="ghost" disabled={clear.isPending} onClick={() => clear.mutate()}>
          Got it
        </Button>
      </span>
    </div>
  )
}

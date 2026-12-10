import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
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
 * no list is saved or rewritten. `linked` is false where Show them would open the page the player is already on.
 */
export function RosterUpdatesNotice({ count, linked = true }: { count: number; linked?: boolean }) {
  const queryClient = useQueryClient()
  const notice = useRef<HTMLDivElement>(null)
  const clear = useMutation({
    // The server clears only the updates this count was read against.
    mutationFn: () =>
      clearRosterUpdates({ data: { countedAt: queryClient.getQueryState(savedRosterChangedIdsKey())?.dataUpdatedAt ?? 0 } }),
    onSuccess: async () => {
      // The notice leaves with the focused button, so focus moves to the page rather than falling to the document.
      const page = notice.current?.contains(document.activeElement) ? notice.current.closest('main') : null
      if (page) {
        page.tabIndex = -1
        page.focus({ preventScroll: true })
      }
      queryClient.setQueryData(savedRosterChangedIdsKey(), [])
      await queryClient.invalidateQueries({ queryKey: savedRosterChangedIdsKey() })
    },
  })
  if (!count) return null
  return (
    <div
      ref={notice}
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
        {linked ? (
          <Link to="/rosters" search={{ updates: 'changed' }} className={buttonClass({ variant: 'outline', size: 'sm' })}>
            Show them
          </Link>
        ) : null}
        <Button size="sm" variant="ghost" disabled={clear.isPending} onClick={() => clear.mutate()}>
          Got it
        </Button>
      </span>
    </div>
  )
}

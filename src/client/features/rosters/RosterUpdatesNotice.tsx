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
 * no list is saved or rewritten. It sends the lists it shows, and when an update since has changed others the server
 * keeps the notice and answers them, so it shows them instead. `linked` is false where Show them would open the page the
 * player is already on.
 */
export function RosterUpdatesNotice({ ids, linked = true }: { ids: readonly string[]; linked?: boolean }) {
  const queryClient = useQueryClient()
  const notice = useRef<HTMLDivElement>(null)
  // Noted on the press: the other devices' refetch can take the notice away before the answer arrives.
  const returnFocusTo = useRef<HTMLElement | null>(null)
  const clear = useMutation({
    mutationFn: (shown: readonly string[]) => clearRosterUpdates({ data: { ids: [...shown] } }),
    onSuccess: async (left) => {
      queryClient.setQueryData(savedRosterChangedIdsKey(), left)
      // The notice leaves with the focused button, so focus moves to the page rather than falling to the document.
      const page = returnFocusTo.current
      returnFocusTo.current = null
      // Only when focus left with the notice or is still in it: a player who tabbed on while it waited keeps their place.
      const active = document.activeElement
      const fellOut = !active || active === document.body || Boolean(notice.current?.contains(active))
      if (page && !left.length && fellOut) {
        page.tabIndex = -1
        page.focus({ preventScroll: true })
      }
      await queryClient.invalidateQueries({ queryKey: savedRosterChangedIdsKey() })
    },
  })
  const count = ids.length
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
        <Button
          size="sm"
          variant="ghost"
          // Not `disabled`: a disabled button drops focus, and the notice stays when the server answers lists it did not show.
          aria-disabled={clear.isPending || undefined}
          onClick={() => {
            if (clear.isPending) return
            returnFocusTo.current = notice.current?.contains(document.activeElement) ? notice.current.closest('main') : null
            clear.mutate(ids)
          }}
        >
          Got it
        </Button>
      </span>
    </div>
  )
}

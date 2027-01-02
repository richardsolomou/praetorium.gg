import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { outdatedSealedEventEntriesQuery } from '../../queries'
import { useScreenHydrated } from '../shell/ScreenHydration'
import { eventLink } from '../sealedEvents/sealedEvent'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../components/Popover'

export function OutdatedSealedEventRosters({ rosterId, saved }: { rosterId: string; saved: boolean }) {
  const { data: entries } = useQuery(outdatedSealedEventEntriesQuery(rosterId))
  // The page's loader starts this read without waiting for it, so its answer can reach the browser after the server drew the page.
  const hydrated = useScreenHydrated()
  if (!hydrated || !entries?.length) return null

  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="xs" className="text-discarded hover:text-discarded" aria-label="Sealed roster out of date" />}
      >
        <TriangleAlert className="size-4" aria-hidden />
        Update sealed roster
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(28rem,70dvh)] w-[min(22rem,calc(100vw-2rem))]" scroller="gap-2.5 p-2.5">
        <PopoverTitle>Sealed roster out of date</PopoverTitle>
        <div className="space-y-3 text-xs">
          {entries.map((entry) => (
            <div key={entry.token} className="space-y-1">
              <p className="font-semibold">{entry.name}</p>
              <p className="text-dim">Your changes are not in the sealed roster yet.</p>
              {!saved ? (
                <p className="text-parchment">Save changes before replacing it.</p>
              ) : (
                <Link {...eventLink(entry)} className="text-info underline hover:text-bone">
                  Replace sealed roster
                </Link>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

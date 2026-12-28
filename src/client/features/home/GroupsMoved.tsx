import { Link } from '@tanstack/react-router'
import { ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useStoredValue, writeStoredValue } from '../../storedValue'
import { useHydrated } from '../../useClientValue'

const DISMISSED_KEY = 'praetorium.groups-moved-dismissed'

/** Groups had their own page until this day, so only somebody who used it is told where it went. */
const MOVED_AT = Date.UTC(2027, 0, 10)

export function GroupsMoved({ groups }: { groups: readonly { createdAt: number }[] }) {
  // The device's own answer is unknown until then, and the line would show for a moment to someone who closed it.
  const hydrated = useHydrated()
  const dismissed = useStoredValue(DISMISSED_KEY)
  if (!hydrated || dismissed || !groups.some((group) => group.createdAt < MOVED_AT)) return null
  const dismiss = () => writeStoredValue(DISMISSED_KEY, 'yes')
  return (
    <section data-groups-moved className="mx-auto max-w-6xl px-5 pt-6 sm:px-6" aria-label="Your groups">
      <div className="flex max-w-md items-center part pr-1 transition-colors hover:border-runner hover:bg-raised">
        <Link to="/friends" onClick={dismiss} className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 pr-1 pl-4">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Your groups are now in Friends & groups</span>
            <span className="block text-xs text-dim">Scores and battles came with them, and old links still work.</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
        </Link>
        <Button size="icon-sm" variant="ghost" aria-label="Hide this message" onClick={dismiss}>
          <X aria-hidden />
        </Button>
      </div>
    </section>
  )
}

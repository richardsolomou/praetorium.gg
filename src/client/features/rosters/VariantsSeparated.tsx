import { useQuery } from '@tanstack/react-query'
import { ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { rosterVariantsSeparatedQuery } from '../../queries'
import { useStoredValue, writeStoredValue } from '../../storedValue'
import { useHydrated } from '../../useClientValue'

const DISMISSED_KEY = 'praetorium.roster-variants-separated-dismissed'

/**
 * Told once, to a player whose variants this release made rosters of their own (`flattenRosterVariants`), where they went;
 * choosing the grouping hides it as closing it does.
 */
export function VariantsSeparated({ signedIn, onGroup }: { signedIn: boolean; onGroup: () => void }) {
  // The device's own answer is unknown until then, and the notice would show for a moment to someone who closed it.
  const hydrated = useHydrated()
  const dismissed = useStoredValue(DISMISSED_KEY)
  const { data: separated } = useQuery({ ...rosterVariantsSeparatedQuery(), enabled: signedIn && hydrated && !dismissed })
  if (!signedIn || !hydrated || dismissed || !separated) return null
  const dismiss = () => writeStoredValue(DISMISSED_KEY, 'yes')
  return (
    <section
      data-variants-separated
      aria-label="Your variants"
      className="flex max-w-xl items-center part pr-1 transition-colors hover:border-runner hover:bg-raised"
    >
      <button
        type="button"
        onClick={() => {
          dismiss()
          onGroup()
        }}
        className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 pr-1 pl-4 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Your variants are now rosters of their own</span>
          <span className="block text-xs text-dim">
            Each says what it was made from. Group › By what it was made from keeps them together.
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
      </button>
      <Button size="icon-sm" variant="ghost" aria-label="Hide this message" onClick={dismiss}>
        <X aria-hidden />
      </Button>
    </section>
  )
}

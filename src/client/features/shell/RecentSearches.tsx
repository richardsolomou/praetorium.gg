import { Link } from '@tanstack/react-router'
import { ChevronRight, X } from 'lucide-react'
import { useId, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { GlobalSearchResult } from '../../functions'
import { pickedElsewhere } from './pickResult'
import { clearRecentSearches, forgetSearch, rememberSearch, useRecentSearches } from './searchHistory'
import { SearchResultDetail } from './SearchResultDetail'

/**
 * Removing one moves focus to its neighbour, or to `onEmptied`'s target once none are left, so a keyboard user keeps their
 * place.
 */
export function RecentSearches({
  onOpen,
  onEmptied,
}: {
  onOpen?: (result: GlobalSearchResult, elsewhere: boolean) => void
  onEmptied: () => void
}) {
  const recent = useRecentSearches()
  const headingId = useId()
  const rows = useRef(new Map<string, HTMLElement>())
  const row = (id: string) => (node: HTMLElement | null) => {
    if (node) rows.current.set(id, node)
    else rows.current.delete(id)
  }
  const remove = (index: number) => {
    const neighbour = recent[index + 1] ?? recent[index - 1]
    forgetSearch(recent[index]!.id)
    if (neighbour) rows.current.get(neighbour.id)?.focus()
    else onEmptied()
  }
  if (!recent.length) return null
  return (
    <section aria-labelledby={headingId} className={onOpen ? 'px-1 pb-1' : undefined}>
      <div className="flex items-center justify-between gap-2 pr-[var(--phone-bleed,0px)] pl-[max(--spacing(3),var(--phone-bleed,0px))]">
        <h2 id={headingId} className="pt-2 text-xs font-medium text-faint">
          Recent
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="pointer-coarse:h-11"
          onClick={() => {
            clearRecentSearches()
            onEmptied()
          }}
        >
          Clear
        </Button>
      </div>
      <ul className="pt-1">
        {recent.map((result, index) => {
          const content = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-bone">{result.label}</span>
                <SearchResultDetail result={result} />
              </span>
              <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
            </>
          )
          return (
            <li
              key={result.id}
              className={`flex items-center gap-1 ${onOpen ? 'pb-1' : 'border-b border-edge pr-[var(--phone-bleed,0px)]'}`}
            >
              {onOpen ? (
                <a
                  ref={row(result.id)}
                  href={result.href}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-raised"
                  onClick={(event) => onOpen(result, pickedElsewhere(event))}
                >
                  {content}
                </a>
              ) : (
                <Link
                  ref={row(result.id)}
                  to={result.href}
                  className="flex min-w-0 flex-1 items-center gap-2 bleed-px-3 py-3 hover:bg-raised"
                  onClick={() => rememberSearch(result)}
                >
                  {content}
                </Link>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-dim hover:text-bone pointer-coarse:size-11"
                aria-label={`Remove ${result.label} from recent searches`}
                onClick={() => remove(index)}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

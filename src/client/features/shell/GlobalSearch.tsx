import { useNavigate, useRouter } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { posthog } from 'posthog-js'
import {
  type ComponentProps,
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import type { GlobalSearchResult } from '../../functions'
import { useClientValue } from '../../useClientValue'
import { matchingPages } from './globalSearchPages'
import { isSearchShortcut, searchShortcutModifier } from './globalSearchShortcut'
import { rememberSearch } from './searchHistory'
import { onlyHiddenFound, SearchSources, ShowHiddenSources, useSearchSources } from './SearchSources'
import { useGlobalSearch } from './useGlobalSearch'
import { inSearchOrder, SEARCH_MIN_LENGTH } from '../../../core/referenceSearch'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../../components/Dialog'
import { ModuleLoadBoundary } from '../../components/ModuleLoadBoundary'

// Loaded once search opens; new ones ask for the code again after a failed download, which a `lazy` component never does.
const searchParts = () => ({
  RecentSearches: lazy(() => import('./RecentSearches').then((module) => ({ default: module.RecentSearches }))),
  SearchResults: lazy(() => import('./SearchResults').then((module) => ({ default: module.SearchResults }))),
})

/** Runs `onShown` once the rest of its Suspense boundary has rendered, since it commits with them. */
function OnShown({ onShown }: { onShown: () => void }) {
  useEffect(() => onShown(), [onShown])
  return null
}

type GlobalSearchContextValue = {
  open: () => void
  shortcutModifier: string
}

const shortcutModifierOfBrowser = () => searchShortcutModifier(navigator.userAgent)

const GlobalSearchContext = createContext<GlobalSearchContextValue | null>(null)

export function GlobalSearchProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [{ RecentSearches, SearchResults }, setSearchParts] = useState(searchParts)
  // From a failed download until retried results render, nothing they would show can be picked.
  const [partsFailed, setPartsFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const listId = useId()
  const shortcutModifier = useClientValue(shortcutModifierOfBrowser, 'Ctrl')
  const trimmed = query.trim()
  const { query: settled, typingSettled, data, isFetching, isPending, isError, refetch } = useGlobalSearch(trimmed, open)
  const { shown: results, found } = useSearchSources(
    useMemo(() => inSearchOrder(settled, [...matchingPages(settled), ...data]), [data, settled]),
  )
  const resultCount = results.length
  const highlighted = Math.min(selectedIndex, resultCount - 1)
  const reportedQuery = useRef<string | null>(null)
  const searchStarted = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // Ahead of `open` until the next render, so picking a result, which closes search and then navigates, reports one close.
  const isOpen = useRef(false)
  // The path search opened on, which may still be loading, so leaving it closes search even before it resolves.
  const openedOn = useRef('')
  const changeOpen = useCallback(
    (next: boolean, selected = false) => {
      if (next === isOpen.current) return
      isOpen.current = next
      if (next) {
        openedOn.current = router.latestLocation.pathname
        reportedQuery.current = null
        searchStarted.current = false
        posthog.capture('global_search_opened')
      } else {
        posthog.capture('global_search_closed', {
          selected,
          has_query: Boolean(trimmed),
          search_started: searchStarted.current,
          result_count: resultCount,
          pending: trimmed !== settled || isFetching,
          failed: isError,
        })
        setQuery('')
        setSelectedIndex(0)
      }
      setOpen(next)
    },
    [isError, isFetching, resultCount, router, settled, trimmed],
  )
  const openSearch = useCallback(() => changeOpen(true), [changeOpen])
  const context = useMemo(() => ({ open: openSearch, shortcutModifier }), [openSearch, shortcutModifier])

  useEffect(() => {
    const outcome = isError ? 'error' : 'success'
    const key = `${outcome}:${settled}`
    if (!open || settled.length < SEARCH_MIN_LENGTH || !typingSettled || isFetching || isPending || reportedQuery.current === key) return
    reportedQuery.current = key
    posthog.capture('global_search_completed', { outcome, result_count: isError ? 0 : resultCount })
  }, [isError, isFetching, isPending, open, resultCount, settled, typingSettled])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isSearchShortcut(event)) return
      event.preventDefault()
      changeOpen(!open)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [changeOpen, open])

  // Links outside the dialog, such as an onboarding step's, and the back button can change the page while search is open.
  const closeOnNavigation = useEffectEvent(() => changeOpen(false))
  useEffect(
    () =>
      router.subscribe('onBeforeNavigate', ({ toLocation }) => {
        if (toLocation.pathname !== openedOn.current) closeOnNavigation()
      }),
    [router],
  )

  useEffect(() => {
    const openNativeSearch = () => changeOpen(true)
    document.addEventListener('praetorium:open-search', openNativeSearch)
    return () => document.removeEventListener('praetorium:open-search', openNativeSearch)
  }, [changeOpen])

  const go = async (result: GlobalSearchResult, { recent = false, elsewhere = false } = {}) => {
    posthog.capture('global_search_result_opened', {
      group: result.group,
      result_count: results.length,
      fuzzy: Boolean(result.fuzzy),
      recent,
      search_started: searchStarted.current,
    })
    rememberSearch(result)
    // Opened in another tab or window, so search stays for the next one.
    if (elsewhere) return
    changeOpen(false, true)
    await navigate({ href: result.href })
  }

  return (
    <GlobalSearchContext value={context}>
      {children}
      <Dialog sheet={false} open={open} onOpenChange={(next) => changeOpen(next)}>
        {/* Pinned near the top so the keyboard leaves the results showing; from `sm` the results area keeps one height, so
            the field never moves. */}
        <DialogContent
          fit
          showCloseButton={false}
          className="top-[calc(var(--dialog-inset-top)+0.5rem)] translate-y-0 sm:top-[12vh] sm:max-w-2xl"
        >
          <DialogTitle className="sr-only">Search Praetorium</DialogTitle>
          <DialogDescription className="sr-only">
            Search pages, factions, datasheets and their rules, detachments, missions, rosters and battles.
          </DialogDescription>
          <div className="flex min-h-0 flex-col">
            <div className="flex items-center gap-1 border-b border-edge p-2">
              <Search aria-hidden className="ml-2 size-5 shrink-0 text-dim" />
              <input
                ref={inputRef}
                className="h-11 min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-faint"
                role="combobox"
                aria-label="Search Praetorium"
                aria-expanded={open}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={results.length && !partsFailed ? `${listId}-${highlighted}` : undefined}
                value={query}
                maxLength={80}
                onChange={(event) => {
                  const value = event.target.value
                  setQuery(value)
                  setSelectedIndex(0)
                  if (!searchStarted.current && value.trim().length >= SEARCH_MIN_LENGTH) {
                    searchStarted.current = true
                    posthog.capture('global_search_started')
                  }
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || !results.length || partsFailed) return
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setSelectedIndex((highlighted + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
                  } else if (event.key === 'Enter') {
                    event.preventDefault()
                    const result = results[highlighted]!
                    const elsewhere = event.metaKey || event.ctrlKey
                    if (elsewhere) window.open(result.href, '_blank', 'noopener')
                    void go(result, { elsewhere })
                  } else if ((event.key === 'Home' || event.key === 'End') && event.ctrlKey) {
                    event.preventDefault()
                    setSelectedIndex(event.key === 'Home' ? 0 : results.length - 1)
                  }
                }}
                placeholder="Search everything…"
              />
              <Kbd aria-hidden className="mr-1 pointer-coarse:hidden">
                esc
              </Kbd>
              <DialogClose render={<Button variant="ghost" className="h-9 pointer-fine:hidden" />}>Cancel</DialogClose>
            </div>
            {trimmed.length >= SEARCH_MIN_LENGTH ? <SearchSources found={found} className="border-b border-edge px-4 py-1.5" /> : null}
            <div className="flex min-h-0 flex-col p-1 sm:h-[min(60vh,30rem)]">
              {trimmed.length >= SEARCH_MIN_LENGTH && isFetching ? <output className="sr-only">Searching</output> : null}
              {trimmed.length >= SEARCH_MIN_LENGTH && trimmed === settled && !isFetching && !results.length && !partsFailed ? (
                isError ? (
                  <p className="flex items-center justify-center gap-3 py-10 text-sm text-dim">
                    Search unavailable.
                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                      Retry
                    </Button>
                  </p>
                ) : found.length ? (
                  <p className="flex items-center justify-center gap-3 py-10 text-sm text-dim">
                    <span>{onlyHiddenFound(found)}</span>
                    <ShowHiddenSources found={found} />
                  </p>
                ) : (
                  <p className="py-10 text-center text-sm text-dim">No results for “{trimmed}”.</p>
                )
              ) : null}
              <ModuleLoadBoundary
                onFailure={() => setPartsFailed(true)}
                renderFallback={(retry) => (
                  <p className="flex items-center justify-center gap-3 py-10 text-sm text-dim">
                    <span>Search could not load. Check your connection.</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearchParts(searchParts())
                        retry()
                      }}
                    >
                      Retry
                    </Button>
                  </p>
                )}
              >
                <Suspense fallback={null}>
                  <SearchResults
                    before={
                      trimmed ? null : (
                        <RecentSearches
                          onOpen={(result, elsewhere) => void go(result, { recent: true, elsewhere })}
                          onEmptied={() => inputRef.current?.focus()}
                        />
                      )
                    }
                    results={results}
                    query={settled}
                    listId={listId}
                    selectedIndex={highlighted}
                    onSelect={(result, elsewhere) => void go(result, { elsewhere })}
                  />
                  {partsFailed ? <OnShown onShown={() => setPartsFailed(false)} /> : null}
                </Suspense>
              </ModuleLoadBoundary>
            </div>
            <div
              className="flex items-center justify-end gap-4 border-t border-edge bg-sunken px-3 py-2 text-3xs text-dim pointer-coarse:hidden"
              aria-hidden
            >
              <span>
                <Kbd>↑</Kbd> <Kbd>↓</Kbd> to move
              </span>
              <span>
                <Kbd>↵</Kbd> to open
              </span>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </GlobalSearchContext>
  )
}

/** The rail's field keeps its box when the rail folds, so search still stands out from the links under it. */
export function GlobalSearch({ compact = false, onClick, ...props }: { compact?: boolean } & ComponentProps<typeof Button>) {
  const search = useContext(GlobalSearchContext)
  if (!search) throw new Error('GlobalSearch must be rendered inside GlobalSearchProvider.')

  const button = (
    <Button
      data-onboarding="global-search"
      variant={compact ? 'ghost' : 'outline'}
      size={compact ? 'icon' : 'sm'}
      className={
        compact
          ? 'size-[44px] shrink-0 text-dim hover:bg-raised hover:text-info'
          : 'h-9 w-full justify-start gap-2 border-runner bg-raised pr-3 pl-[calc(1.125rem-1.5px)] text-dim hover:border-info hover:bg-raised hover:text-bone'
      }
      aria-label="Search Praetorium"
      {...props}
      onClick={(event) => {
        onClick?.(event)
        search.open()
      }}
    >
      <Search className={compact ? 'size-4' : 'size-4 text-bone'} />
      {compact ? null : <span className="flex-1 text-left text-xs in-data-[rail=collapsed]:sr-only">Search</span>}
    </Button>
  )
  if (compact) return button
  return (
    <div className="relative">
      {button}
      {/* Drawn over the button rather than inside it, so the button's visible text stays within its name for speech input. */}
      <KbdGroup aria-hidden className="pointer-events-none absolute inset-y-0 right-3 in-data-[rail=collapsed]:hidden">
        <Kbd className="h-4 min-w-4 bg-sunken px-0.5 text-3xs text-faint">{search.shortcutModifier}</Kbd>
        <Kbd className="h-4 min-w-4 bg-sunken px-0.5 text-3xs text-faint">K</Kbd>
      </KbdGroup>
    </div>
  )
}

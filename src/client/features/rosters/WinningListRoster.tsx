import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Copy, ExternalLink, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { buttonClass } from '../../components/buttonClass'
import { FullPageState, PageLoading } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { factionQuery, meQuery, winningListQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { countLabel } from '../../text'
import { ListBuilder } from './ListBuilder'
import { NO_PREP } from './rosterDraft'
import { useDuplicateWinningList } from './duplicateWinningList'
import { openedWinningList } from './winningListRouteData'
import { SaveListToggle } from './SaveListToggle'
import { recordLabel } from '../../../core/tournamentRecord'
import { useClientValue, useHydrated } from '../../useClientValue'
import { useAccountPrompt } from './AccountPrompt'
import { peekGuestDraft } from './guestDraft'
import type { DiscoverSearch, RostersSearch } from './rosterSearch'

export function WinningListRoster({ id }: { id: string }) {
  const router = useRouter()
  // History state is the browser's alone, and a reload keeps it, so the first render reads none, as the server did.
  const hydrated = useHydrated()
  const openedFrom = useLocation({
    select: (location) =>
      hydrated ? (location.state as { fromWinningLists?: boolean; fromSaved?: boolean; discoverySearch?: DiscoverSearch }) : undefined,
  })
  const fromList = Boolean(openedFrom?.fromWinningLists)
  const fromDiscover = openedFrom?.discoverySearch
  // A list opened from Saved leads back there.
  const fromSaved = Boolean(openedFrom?.fromSaved)
  const discovery: RostersSearch = fromSaved ? { view: 'saved' } : { view: 'discover', ...(fromDiscover ?? { source: 'tournament' }) }
  const backLabel = fromSaved ? 'Saved lists' : fromList && !fromDiscover ? 'Tournament lists' : 'Discover lists'
  const result = useQuery(winningListQuery(id))
  const found = result.data
  const faction = useQuery({ ...factionQuery(found?.list.catalogueId ?? ''), enabled: Boolean(found) }).data
  const { data: me } = useQuery(meQuery())
  const draft = useClientValue(peekGuestDraft, null)
  const account = useAccountPrompt()
  const duplicate = useDuplicateWinningList()

  if (result.isPending) return <PageLoading />
  if (!found)
    return (
      <FullPageState
        title="List not available"
        explanation="This list no longer imports cleanly under today’s data, or it has left the window."
        icon={Trophy}
        action={
          <Link to="/rosters" search={discovery} className={buttonClass({ variant: 'outline' })}>
            <ArrowLeft /> {fromSaved ? 'Saved lists' : 'Discover lists'}
          </Link>
        }
      />
    )

  const { list } = found
  return (
    <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
      {/* On a phone the way back and the actions share a line, and the event takes the next. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge px-3 py-2 text-xs text-dim max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-y-1 max-sm:py-1.5">
        <Link
          to="/rosters"
          search={discovery}
          className={cn(buttonClass({ variant: 'ghost', size: 'sm' }), 'max-sm:max-w-full max-sm:justify-self-start')}
          onClick={(event) => {
            // Opened from the list, going back returns to it exactly as it was left: its filters, search and place.
            if (!fromList) return
            event.preventDefault()
            router.history.back()
          }}
        >
          <ArrowLeft /> <span className="min-w-0 truncate">{backLabel}</span>
        </Link>
        <span className="flex min-w-0 items-center gap-x-3 max-sm:order-last max-sm:col-span-2 max-sm:gap-x-2 max-sm:px-2.5 max-sm:pb-0.5 sm:contents">
          <span className="chip shrink-0">{recordLabel(list.record)}</span>
          {list.event.url ? (
            <a href={list.event.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 underline">
              <span className="truncate">{list.event.name}</span>
              <ExternalLink className="size-3 shrink-0" aria-hidden />
            </a>
          ) : (
            <span className="min-w-0 truncate">{list.event.name}</span>
          )}
          {list.event.players ? <span className="shrink-0">{countLabel(list.event.players, 'player')}</span> : null}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <SaveListToggle list={{ source: 'tournament', id: list.id }} name={list.name} />
          <Button
            size="sm"
            disabled={duplicate.isPending}
            // A visitor keeps one list; making another asks them to sign up first.
            onClick={() => (!me && draft ? account.ask('another-roster') : duplicate.mutate(list))}
          >
            <Copy /> {duplicate.isPending ? 'Duplicating…' : 'Duplicate'}
          </Button>
        </span>
      </div>
      {duplicate.isError ? <Problem>Could not duplicate that list: {errorMessage(duplicate.error)}</Problem> : null}
      <ListBuilder
        key={list.id}
        prep={NO_PREP}
        initial={openedWinningList(found)}
        initialFaction={faction}
        editable={false}
        resolvePersistedRoster={false}
      />
      {account.prompt}
    </main>
  )
}

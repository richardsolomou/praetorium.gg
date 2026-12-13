import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Copy, ExternalLink, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { FullPageState, PageLoading } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { factionQuery, winningListQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { countLabel } from '../../text'
import { ListBuilder } from './ListBuilder'
import { NO_PREP } from './rosterDraft'
import { openWinningImport } from './winningListImport'
import { SaveListToggle } from './SaveListToggle'
import { placingLabel } from '../../text'
import { useHydrated } from '../../useClientValue'
import type { DiscoverSearch, RostersSearch } from './rosterSearch'

/** A winning list read in the roster screen before anyone imports it, with the way to import it. */
export function WinningListRoster({ id }: { id: string }) {
  const navigate = useNavigate()
  const router = useRouter()
  // History state is the browser's alone, and a reload keeps it, so the first render reads none, as the server did.
  const hydrated = useHydrated()
  const openedFrom = useLocation({
    select: (location) =>
      hydrated ? (location.state as { fromWinningLists?: boolean; fromSaved?: boolean; discoverySearch?: DiscoverSearch }) : undefined,
  })
  const fromList = Boolean(openedFrom?.fromWinningLists)
  const fromDiscover = openedFrom?.discoverySearch
  // A list opened from Saved leads back there, and so does importing it.
  const fromSaved = Boolean(openedFrom?.fromSaved)
  const discovery: RostersSearch = fromSaved ? { view: 'saved' } : { view: 'discover', ...(fromDiscover ?? { source: 'tournament' }) }
  const backLabel = fromSaved ? 'Saved lists' : fromList && !fromDiscover ? 'Tournament lists' : 'Discover lists'
  const result = useQuery(winningListQuery(id))
  const found = result.data
  const faction = useQuery({ ...factionQuery(found?.list.catalogueId ?? ''), enabled: Boolean(found) }).data
  const open = useMutation({
    mutationFn: () => (found ? openWinningImport(navigate, found.list, found.text, discovery) : Promise.resolve()),
  })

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

  const { list, units } = found
  return (
    <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge px-3 py-2 text-xs text-dim">
        <Link
          to="/rosters"
          search={discovery}
          className={buttonClass({ variant: 'ghost', size: 'sm' })}
          onClick={(event) => {
            // Opened from the list, going back returns to it exactly as it was left: its filters, search and place.
            if (!fromList) return
            event.preventDefault()
            router.history.back()
          }}
        >
          <ArrowLeft /> {backLabel}
        </Link>
        <span className="chip shrink-0">{placingLabel(list.placing)}</span>
        <span className="shrink-0">{list.record}</span>
        {list.event.url ? (
          <a href={list.event.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 underline">
            <span className="truncate">{list.event.name}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden />
          </a>
        ) : (
          <span className="min-w-0 truncate">{list.event.name}</span>
        )}
        {list.event.players ? <span className="shrink-0">{countLabel(list.event.players, 'player')}</span> : null}
        <span className="ml-auto flex items-center gap-1">
          <SaveListToggle list={{ source: 'tournament', id: list.id }} name={list.name} />
          <Button size="sm" disabled={open.isPending} onClick={() => open.mutate()}>
            <Copy /> {open.isPending ? 'Opening…' : 'Duplicate'}
          </Button>
        </span>
      </div>
      {open.isError ? <Problem>Could not open that list: {errorMessage(open.error)}</Problem> : null}
      <ListBuilder
        key={list.id}
        prep={NO_PREP}
        initial={{
          id: '',
          name: list.name,
          catalogueId: list.catalogueId,
          detachmentIds: list.detachmentIds,
          disposition: list.disposition,
          limit: list.limit,
          pointsBudget: null,
          picks: units,
          waivedRules: [],
          visibility: 'private',
          source: 'editable',
        }}
        initialFaction={faction}
        editable={false}
        assessmentSource={{ source: 'winning-list', id: list.id }}
        resolvePersistedRoster={false}
      />
    </main>
  )
}

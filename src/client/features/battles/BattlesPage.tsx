import { cn } from '@/lib/utils'
import { updatingClass } from '../../components/FilterBar'
import { GuideHelp } from '../onboarding/GuideHelp'
import { pageLinkTabClass, PageLinkTabs } from '../../components/PageTabs'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { BookOpen, Download, EllipsisVertical, Swords, Users } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { battleFilterActive } from '../../../core/battleFilter'
import type { Battle } from './battle'
import { BattleFilters } from './BattleFilters'
import type { BattleOrder } from '../../../core/battleFilter'
import { battleFilterOf, type BattleListSearch, type BattlesView } from './battleSearch'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { BattleShelf } from './BattleShelf'
import { SectionHeading } from '../../components/SectionHeading'
import { MoreBattles } from './BattleFeedList'
import { NewBattleButton } from './NewBattleButton'
import { DraftResume } from './DraftResume'
import { DeleteBattleDialog } from './DeleteBattle'
import { ImportBattles } from './ImportBattles'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { battlesFrom, battlesQuery, friendBattlesQuery, meQuery, publicBattlesQuery } from '../../queries'
import { SavedCopyNotice } from '../../offline/SavedCopyNotice'
import { HomeGetStarted } from '../home/HomeGetStarted'
import { PublicTables } from '../home/HomeFeed'
import { leadingBattle, OverviewBand, overviewNeeds, usePlayerOverview } from '../home/PlayerOverview'
import { useLightFirstPaint } from '../shell/useLightFirstPaint'

const VIEWS: readonly [BattlesView, string][] = [
  ['mine', 'Mine'],
  ['friends', 'Friends'],
  ['public', 'Public'],
]

/** How many battles each shelf draws before a phone first paints the page: enough to fill its screen. */
const FIRST_PAINT_CARDS = 6

export function BattlesPage({ view: asked, search, order }: { view: BattlesView; search: BattleListSearch; order?: BattleOrder }) {
  const { data: me } = useQuery(meQuery())
  // A visitor has no games of their own and no friends, so every battle they may see is public.
  const view = me ? asked : 'public'
  const filter = battleFilterOf(search)
  const filtered = battleFilterActive(filter)
  const feedQuery =
    view === 'mine'
      ? battlesQuery(filter, order)
      : view === 'friends'
        ? friendBattlesQuery(filter, order)
        : publicBattlesQuery(filter, order)
  const feed = useInfiniteQuery({ ...feedQuery, placeholderData: keepPreviousData })
  const battles = battlesFrom(feed.data)
  const [deleting, setDeleting] = useState<Battle | null>(null)
  const limit = useLightFirstPaint() ? FIRST_PAINT_CARDS : undefined
  const navigate = useNavigate()
  const go = (next: BattleListSearch, nextOrder: BattleOrder | undefined) =>
    void navigate({
      to: '/battles',
      search: { ...(view === 'mine' ? {} : { view }), ...(nextOrder ? { order: nextOrder } : {}), ...next },
      replace: true,
      resetScroll: false,
    })
  const choose = (next: BattleListSearch) => go(next, order)
  const more = <MoreBattles feed={feed} filtered={filtered} order={order} />
  const noMatches = filtered && !battles.length && !feed.isPending
  const matches = noMatches ? (
    <div>
      <NoFilterMatches>
        {feed.hasNextPage ? 'None of the battles searched so far match.' : 'No battles match these filters.'}
      </NoFilterMatches>
      {more}
    </div>
  ) : null

  const player = usePlayerOverview(me)
  const needs = view === 'mine' && player ? overviewNeeds(player.overview, player.since) : null
  // The band already shows it, and a filter asks for every battle that matches.
  const lead = player && view === 'mine' && !filtered ? leadingBattle(player.overview.mine, player.since)?.token : undefined
  const listed = lead ? battles.filter((battle) => battle.token !== lead) : battles

  return (
    <main className="w-full">
      {player ? (
        <>
          {/* For assistive technology only, as the open tab says which page this is. */}
          <h1 className="sr-only">Battles</h1>
          <OverviewBand
            overview={player.overview}
            since={player.since}
            newBattle={{ primary: <NewBattleButton source="battles" />, secondary: <NewBattleButton variant="outline" source="battles" /> }}
          />
          {/* The band's own rule is the tabs' baseline at every width, as the buttons beside them share it. */}
          <div className="border-b border-edge bg-masthead [&_[data-page-link-tabs]]:bg-none">
            <div className="mx-auto flex max-w-5xl items-center gap-1 px-3 sm:px-4">
              <div className="min-w-0 flex-1">
                <PageLinkTabs label="Battles">
                  {VIEWS.map(([section, label]) => (
                    <Link
                      key={section}
                      to="/battles"
                      search={{ view: section === 'mine' ? undefined : section }}
                      activeOptions={{ exact: true }}
                      aria-current={view === section ? 'page' : undefined}
                      className={pageLinkTabClass(view === section)}
                    >
                      {label}
                    </Link>
                  ))}
                </PageLinkTabs>
              </div>
              {view === 'public' ? (
                <GuideHelp task="community">Watching games</GuideHelp>
              ) : (
                <GuideHelp task="battle">Battle guide</GuideHelp>
              )}
              <MoreForBattles />
            </div>
          </div>
        </>
      ) : (
        <PageHeader
          title="Public battles"
          introduction
          description="Watch a game in progress or review a finished battle."
          actions={
            <>
              <Link to="/battles/sample" className={buttonClass({ variant: 'outline' })}>
                <BookOpen /> See a sample
              </Link>
              <Link to="/sign-in" search={{ next: '/battles' }} className={buttonClass()}>
                Sign in to play
              </Link>
            </>
          }
        />
      )}
      <PageContent
        className={cn('space-y-6', needs && 'lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-10 lg:space-y-0')}
      >
        {needs ? <div className="lg:col-start-2">{needs}</div> : null}
        <div className={cn('min-w-0 space-y-6', needs && 'lg:col-start-1 lg:row-start-1')}>
          <SavedCopyNotice queryKey={feedQuery.queryKey} onRetry={() => void feed.refetch()} />
          {listed.length || filtered ? (
            <BattleFilters
              feed={{ view }}
              search={search}
              onChange={choose}
              order={order}
              onOrder={(next) => go(search, next)}
              signedIn={Boolean(me)}
              updating={feed.isPlaceholderData}
            />
          ) : null}
          {view === 'mine' && !filtered ? <DraftResume viewerId={me?.id} onDelete={setDeleting} /> : null}
          <div className={cn('space-y-6', updatingClass(feed.isPlaceholderData))}>
            {matches ??
              (view === 'mine' ? (
                battles.length ? (
                  <>
                    <TitledShelf
                      title="In progress"
                      battles={listed.filter((battle) => battle.status !== 'finished')}
                      viewerId={me?.id}
                      onDelete={setDeleting}
                      limit={limit}
                    />
                    <div>
                      <TitledShelf
                        title="Finished"
                        battles={battles.filter((battle) => battle.status === 'finished')}
                        viewerId={me?.id}
                        onDelete={setDeleting}
                        limit={limit}
                      />
                      {more}
                    </div>
                  </>
                ) : (
                  <>
                    {player?.overview.rosterCount === 0 ? <HomeGetStarted inGroup={player.inGroup} /> : null}
                    <OthersGames />
                  </>
                )
              ) : view === 'friends' ? (
                battles.length ? (
                  <div>
                    <div className="phone-bleed">
                      <BattleShelf name="Friends' games" battles={battles} limit={limit} />
                    </div>
                    {more}
                  </div>
                ) : (
                  <div data-friends-empty>
                    <PageState
                      headingLevel={2}
                      title="No friends' games yet."
                      explanation="Games your friends play appear here, apart from the ones you sit in."
                      icon={Users}
                      action={
                        <Link to="/friends" className={buttonClass({ variant: 'outline' })}>
                          <Users /> Your friends
                        </Link>
                      }
                    />
                  </div>
                )
              ) : battles.length ? (
                <div>
                  <div className="phone-bleed" data-onboarding="home-public">
                    <BattleShelf name="Public games" battles={battles} limit={limit} />
                  </div>
                  {more}
                </div>
              ) : (
                <PageState
                  headingLevel={2}
                  title={me ? 'No other public battles yet.' : 'No public battles yet.'}
                  explanation={
                    me
                      ? "Other players' public games appear here; your own are under Mine."
                      : 'Games will appear here when players start a public battle.'
                  }
                  icon={Swords}
                />
              ))}
          </div>
        </div>
      </PageContent>
      <DeleteBattleDialog battle={deleting} onClose={() => setDeleting(null)} />
    </main>
  )
}

function TitledShelf({
  title,
  battles,
  viewerId,
  onDelete,
  limit,
}: {
  title: string
  battles: readonly Battle[]
  viewerId?: string
  onDelete: (battle: Battle) => void
  limit?: number
}) {
  if (!battles.length) return null
  return (
    <div>
      <SectionHeading title={title} count={battles.length} />
      <div className="phone-bleed">
        <BattleShelf name={title} battles={battles} viewerId={viewerId} onDelete={onDelete} limit={limit} rows />
      </div>
    </div>
  )
}

function MoreForBattles() {
  const [importing, setImporting] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More for battles" />}>
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem opens onClick={() => setImporting(true)}>
            <Download /> Import battles
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link to="/battles/sample" />}>
            <BookOpen /> See a sample
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportBattles open={importing} onOpenChange={setImporting} />
    </>
  )
}

const OTHERS_SHOWN = 3

/** Public games, in place of the battles a new player has yet to play. */
function OthersGames() {
  const { data } = useInfiniteQuery(publicBattlesQuery())
  const games = battlesFrom(data).slice(0, OTHERS_SHOWN)
  return games.length ? <PublicTables battles={games} /> : null
}

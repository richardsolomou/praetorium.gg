import { cn } from '@/lib/utils'
import { updatingClass } from '../../components/FilterBar'
import { GuideHelp } from '../onboarding/GuideHelp'
import { pageLinkTabClass, PageLinkTabs } from '../../components/PageTabs'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { BookOpen, Swords, Users } from 'lucide-react'
import { useState } from 'react'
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
import { NewBattle } from './NewBattle'
import { DraftResume } from './DraftResume'
import { TRACKER_PITCH } from './firstBattle'
import { DeleteBattleDialog } from './DeleteBattle'
import { ImportBattles } from './ImportBattles'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { battlesFrom, battlesQuery, friendBattlesQuery, meQuery, publicBattlesQuery } from '../../queries'
import { SavedCopyNotice } from '../../offline/SavedCopyNotice'
import { useLightFirstPaint } from '../shell/useLightFirstPaint'

const VIEWS: readonly [BattlesView, string][] = [
  ['mine', 'Mine'],
  ['friends', 'Friends'],
  ['public', 'Public'],
]

/** How many cards each shelf draws before a phone first paints the page: enough to fill its screen. */
const FIRST_PAINT_CARDS = 3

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

  return (
    <main className="w-full">
      <PageHeader
        title={me ? 'Battles' : 'Public battles'}
        introduction
        description={
          me ? 'Start a game, pick one up, or watch your friends and others play.' : 'Watch a game in progress or review a finished battle.'
        }
        actions={
          me ? (
            <>
              <SampleLink />
              {view === 'mine' ? <ImportBattles /> : null}
              {view === 'mine' && !battles.length ? null : <NewBattle source="battles" />}
            </>
          ) : (
            <>
              <SampleLink />
              <Link to="/sign-in" search={{ next: '/battles' }} className={buttonClass()}>
                Sign in to play
              </Link>
            </>
          )
        }
        help={me ? <GuideHelp task="battle">Battle guide</GuideHelp> : null}
      >
        {me ? (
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
        ) : null}
      </PageHeader>
      <PageContent className="space-y-6">
        <SavedCopyNotice queryKey={feedQuery.queryKey} onRetry={() => void feed.refetch()} />
        {battles.length || filtered ? (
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
                    battles={battles.filter((battle) => battle.status !== 'finished')}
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
                <PageState
                  headingLevel={2}
                  title="No battles yet"
                  explanation={TRACKER_PITCH}
                  icon={Swords}
                  action={<NewBattle source="battles" />}
                />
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
                <div className="phone-bleed">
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
      </PageContent>
      <DeleteBattleDialog battle={deleting} onClose={() => setDeleting(null)} />
    </main>
  )
}

/** A titled shelf whose cards run to a phone's edges, under a heading that stays on the gutter. */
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
        <BattleShelf name={title} battles={battles} viewerId={viewerId} onDelete={onDelete} limit={limit} />
      </div>
    </div>
  )
}

function SampleLink() {
  return (
    <Link to="/battles/sample" className={buttonClass({ variant: 'outline' })}>
      <BookOpen /> See a sample
    </Link>
  )
}

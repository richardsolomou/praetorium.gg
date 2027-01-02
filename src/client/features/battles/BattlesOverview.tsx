import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Swords } from 'lucide-react'
import { sideFactions, readerSides } from '../../battleSummary'
import { PageContent, PageHeader } from '../../components/Page'
import { SectionHeading } from '../../components/SectionHeading'
import { ShelfLink } from '../../components/ShelfLink'
import { SavedCopyNotice } from '../../offline/SavedCopyNotice'
import { battlesFrom, battlesQuery, friendBattlesQuery, meQuery, publicBattlesQuery } from '../../queries'
import { uniqueBy } from '../../../core/collections'
import { usePreloadedPages } from '../../usePreloadedPages'
import { GuideHelp } from '../onboarding/GuideHelp'
import { useLightFirstPaint } from '../shell/useLightFirstPaint'
import { BattleShelf } from './BattleShelf'
import { DraftList, useListedDrafts } from './DraftList'
import { NoBattles } from './NoBattles'
import { MoreForBattles } from './MoreForBattles'
import { TitledShelf, useBattleEndings } from './MyBattleShelves'
import { NewBattleButton } from './NewBattleButton'
import { FINISHED_SHOWN, useMyBattles } from './useMyBattles'

const OTHERS_SHOWN = 4
/** How many cards In progress draws before a phone first paints the page: enough to fill its screen. */
const FIRST_PAINT_CARDS = 3

/** A player's games, then everybody else's. The whole lists, with their search and filters, are `BattlesPage`. */
export function BattlesOverview() {
  const { data: me } = useQuery(meQuery())
  const { battles, feed } = useMyBattles()
  const drafts = useListedDrafts()
  const { endings, dialogs } = useBattleEndings()
  const limit = useLightFirstPaint() ? FIRST_PAINT_CARDS : undefined
  const going = battles.filter((battle) => battle.status !== 'finished')
  const finished = battles.filter((battle) => battle.status === 'finished').slice(0, FINISHED_SHOWN)
  usePreloadedPages([...going, ...finished].map(({ token }) => ({ battle: token })))
  const started = battles.length > 0 || drafts.length > 0
  const allMine = (
    <ShelfLink to="/battles" search={{ view: 'mine' }}>
      All your games
    </ShelfLink>
  )
  return (
    <main className="w-full">
      <PageHeader
        icon={Swords}
        listed={battles.flatMap((battle) => sideFactions(readerSides(battle, me?.id)))}
        title="Battles"
        introduction
        description="Start a game, pick one up, or watch your friends and others play."
        help={<GuideHelp task="battle">Battle guide</GuideHelp>}
        actions={
          <>
            {started ? <NewBattleButton source="battles" /> : null}
            <MoreForBattles />
          </>
        }
      />
      <PageContent className="space-y-6">
        <SavedCopyNotice queryKey={battlesQuery().queryKey} onRetry={() => void feed.refetch()} />
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <div className="min-w-0 space-y-8">
            {started ? null : <NoBattles />}
            {going.length || drafts.length ? (
              <section>
                <SectionHeading title="In progress" />
                <div className="space-y-3">
                  <DraftList drafts={drafts} viewerId={me?.id} onDelete={endings.onDelete} />
                  <div className="phone-bleed empty:hidden">
                    <BattleShelf name="In progress" battles={going} viewerId={me?.id} {...endings} limit={limit} />
                  </div>
                </div>
                {going.length && !finished.length ? <div className="mt-3">{allMine}</div> : null}
              </section>
            ) : null}
            <TitledShelf title="Last played" battles={finished} viewerId={me?.id} {...endings} more={allMine} />
          </div>
          <OthersGames />
        </div>
      </PageContent>
      {dialogs}
    </main>
  )
}

/** Friends' games first, then the newest of everybody's. */
function OthersGames() {
  const { data: friends } = useInfiniteQuery(friendBattlesQuery())
  const { data: open } = useInfiniteQuery(publicBattlesQuery())
  const games = uniqueBy([...battlesFrom(friends), ...battlesFrom(open)], (battle) => battle.token).slice(0, OTHERS_SHOWN)
  return (
    <div className="min-w-0 empty:hidden">
      <TitledShelf
        title="Others’ games"
        battles={games}
        more={
          <ShelfLink to="/battles" search={{ view: 'public' }}>
            All public games
          </ShelfLink>
        }
      />
    </div>
  )
}

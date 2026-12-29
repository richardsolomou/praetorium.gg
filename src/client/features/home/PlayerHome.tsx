import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { UserPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { pointsBudgetOf } from '../../../core/battle'
import { isPatrolList } from '../../../core/combatPatrol'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark } from '../../components/FactionMark'
import { PageContent } from '../../components/Page'
import { SectionHeading } from '../../components/SectionHeading'
import { ShelfLink } from '../../components/ShelfLink'
import {
  battlesFrom,
  battlesQuery,
  friendshipsQuery,
  homeRostersQuery,
  playerProfileQuery,
  playerRankingsQuery,
  type QueryData,
  type meQuery,
} from '../../queries'
import { useHydrated } from '../../useClientValue'
import { BattleShelf } from '../battles/BattleShelf'
import { useMinuteClock } from '../battles/minuteClock'
import { PlayedWith, recordLabel, usePlayedWith } from '../friends/PlayedWith'
import { useReadAnnounced } from '../notifications/Notifications'
import { useOutstanding } from '../notifications/outstanding'
import { hasToDo, ToDoRows } from '../notifications/ToDoList'
import { PROBLEM_LABEL, ROSTER_CARD, rosterCardStyle, rosterTitle } from '../rosters/RosterSummary'
import { TournamentShelf } from '../rosters/TournamentShelf'
import { FactionBand, GameBand, type HomeRoster, RosterBand } from './HomeBand'
import { homeBattles } from './homeBattles'

/** The rest of each section is on the page its link opens. */
const ROSTERS_SHOWN = 3
const FRIENDS_SHOWN = 4

type Player = NonNullable<QueryData<typeof meQuery>>

/** Everything a player has going, at a glance. `now` comes from the loader, so the server and the browser lead with the same thing. */
export function PlayerHome({ me, now }: { me: Player; now: number }) {
  const { data: lists } = useQuery(homeRostersQuery())
  const { data: feed } = useInfiniteQuery(battlesQuery())
  const { outstanding } = useOutstanding(true)
  const readAnnounced = useReadAnnounced()
  const hydrated = useHydrated()
  const battles = battlesFrom(feed)
  // The clock starts once the page has hydrated, and moves a game nobody touches down while Home stays open.
  const { live, going, finished } = homeBattles(battles, useMinuteClock() ?? now)
  const rosters = lists?.rosters ?? []
  const others = (live ? rosters : rosters.slice(1)).slice(0, ROSTERS_SHOWN)
  return (
    <main className="w-full" data-player-home>
      <h1 className="sr-only">Home</h1>
      {live ? (
        <GameBand battle={live} viewerId={me.id} />
      ) : rosters[0] ? (
        <RosterBand entry={rosters[0]} />
      ) : lists ? (
        <FactionBand name={me.name} />
      ) : null}
      {finished.length ? <RecordLine userId={me.id} /> : null}
      <PageContent className="grid gap-x-10 gap-y-8 pt-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0 space-y-8 empty:hidden">
          {hasToDo(outstanding) ? (
            <section data-home-to-do>
              <SectionHeading title="To do" />
              <div className="phone-bleed border-y border-edge">
                <ToDoRows outstanding={outstanding} onOpen={readAnnounced} />
              </div>
            </section>
          ) : null}
          {going.length ? (
            <Section title="In progress" more={finished.length ? null : <ShelfLink to="/battles">All battles</ShelfLink>}>
              <BattleShelf name="In progress" battles={going} viewerId={me.id} />
            </Section>
          ) : null}
          {others.length ? (
            <Section title={live ? 'Your rosters' : 'Your other rosters'} more={<ShelfLink to="/rosters">All rosters</ShelfLink>}>
              <ul data-home-rosters className="card-stack">
                {others.map((entry) => (
                  <RosterLine key={entry.roster.id} entry={entry} />
                ))}
              </ul>
            </Section>
          ) : null}
          {finished.length ? (
            <Section title="Last played" more={<ShelfLink to="/battles">All battles</ShelfLink>}>
              <BattleShelf name="Last played" battles={finished} viewerId={me.id} />
            </Section>
          ) : null}
          {feed && !battles.length && rosters.length ? (
            <section>
              <SectionHeading title="Battles" />
              <p className="text-sm text-dim">No battles yet. Praetorium adds your CP, checks stratagems and keeps a replay.</p>
              <ShelfLink to="/battles/sample" className="mt-3">
                See a sample battle
              </ShelfLink>
            </section>
          ) : null}
        </div>
        <Friends />
        {/* After Friends on a phone; beside them, under the player's own, from `lg`. */}
        <div className="min-w-0 empty:hidden lg:col-start-1">
          <TournamentShelf ready={hydrated} />
        </div>
      </PageContent>
    </main>
  )
}

function Section({ title, more, children }: { title: string; more: ReactNode; children: ReactNode }) {
  return (
    <section>
      <SectionHeading title={title} />
      <div className="phone-bleed">{children}</div>
      {more ? <div className="mt-3">{more}</div> : null}
    </section>
  )
}

/** Holds its line while the record loads, so the page below stays put. */
function RecordLine({ userId }: { userId: string }) {
  const profile = useQuery(playerProfileQuery(userId))
  const { data: rankings } = useQuery(playerRankingsQuery(userId))
  const record = profile.data?.record
  if (profile.isError || (record && !record.battles)) return null
  return (
    <div className="border-b border-edge bg-sunken">
      <div className="mx-auto max-w-5xl px-3 py-2.5 sm:px-4">
        {record ? (
          <Link
            to="/users/$userId"
            params={{ userId }}
            data-home-record
            className="flex w-fit flex-wrap gap-x-6 text-sm leading-6 text-dim hover:text-bone"
          >
            <span>
              <b className="figure text-bone">{recordLabel(record)}</b> record
            </span>
            {rankings?.overall ? (
              <span>
                <b className="figure text-bone">#{rankings.overall.place}</b> of {rankings.overall.of}
              </span>
            ) : null}
          </Link>
        ) : (
          <Skeleton className="h-6 w-48 max-w-full" aria-label="Loading your record" />
        )}
      </div>
    </div>
  )
}

function RosterLine({ entry: { roster, faction, points, label, problem } }: { entry: HomeRoster }) {
  return (
    <li>
      <Link
        to="/rosters/$id"
        params={{ id: roster.id }}
        className={cn(ROSTER_CARD, 'relative flex min-h-14 min-w-0 items-center gap-3 overflow-hidden bleed-px-3 py-2.5')}
        style={rosterCardStyle(faction)}
      >
        {faction ? <FactionMark faction={faction} className="size-7 shrink-0" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] leading-tight font-bold text-bone">{rosterTitle(roster, faction, label)}</span>
          <span className="mt-0.5 block truncate text-2xs text-dim">{faction?.displayName}</span>
        </span>
        {isPatrolList(roster) ? null : (
          <span className={cn('figure shrink-0 text-xl leading-none', problem ? 'text-destructive' : 'text-bone')}>
            {points ?? '—'}
            <span className="text-sm font-bold text-faint">/{pointsBudgetOf(roster)}</span>
            {problem ? <span className="sr-only">, {PROBLEM_LABEL[problem]}</span> : null}
          </span>
        )}
      </Link>
    </li>
  )
}

function Friends() {
  const { data: friendships } = useQuery(friendshipsQuery())
  const { played, unplayed } = usePlayedWith()
  const shown = [...played, ...unplayed].slice(0, FRIENDS_SHOWN)
  if (!shown.length && !friendships) return null
  return (
    <section data-home-friends className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <SectionHeading title="Friends" />
      {shown.length ? (
        <>
          <PlayedWith played={shown} unplayed={[]} />
          <ShelfLink to="/friends" className="mt-3">
            All friends
          </ShelfLink>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-dim">Add the people you play, and your score against each of them builds up here.</p>
          <Link to="/friends" className={buttonClass({ variant: 'outline' })}>
            <UserPlus aria-hidden /> Add a friend
          </Link>
        </>
      )}
    </section>
  )
}

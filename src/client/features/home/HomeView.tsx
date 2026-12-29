import { type ReactNode, useState } from 'react'
import { isPracticeSeat } from '../../../core/newBattle'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import type { OnboardingProgress } from '../../../core/onboarding'
import type { Standing } from '../../../core/standings'
import { HomeBand } from './HomeBand'
import { AppCard, HomeAppCredits } from './HomeApps'
import { PublicTables } from './HomeFeed'
import { HomeWatched, HomeYourBattles, watchedBattles } from './HomeBattles'
import { HomeGetStarted } from './HomeGetStarted'
import { HomeHero } from './HomeHero'
import { HomeIntro } from './HomeIntro'
import { HomeSteps } from './HomeSteps'
import { HomeLeaders } from './HomeLeaders'
import { HomeClosing, HomeFeatures, HomeIncluded } from './HomePitch'
import { HomeRecord, type HomeRecordData, type RatingTrend } from './HomeRecord'
import { type HomeRoster, HomeRosters } from './HomeRosters'
import { RosterUpdatesNotice } from '../rosters/RosterUpdatesNotice'
import { dueNow, HomeNeedsYou, type LeagueGameDue, type RosterDue } from './HomeNeedsYou'

export type HomeData = {
  me: { id: string; name: string } | null
  mine: readonly Battle[]
  friends: readonly Battle[]
  open: readonly Battle[]
  /** Most recently changed first. */
  rosters: readonly HomeRoster[]
  rosterCount: number
  rostersDue: readonly RosterDue[]
  friendRequests: number
  /** Leaves out the updates the player cleared. */
  changedRosters: readonly string[]
  /** Absent until it has been folded, which happens after the page is drawn; null when it could not be. */
  record?: HomeRecordData | null
  inGroup: boolean
  /** The friends and groups met last, supplied as it reads them itself. */
  playedWith?: ReactNode
  /** League games in the player's groups that nobody has started yet. */
  leagueGames: readonly LeagueGameDue[]
  onboarding?: OnboardingProgress
  /** Only a visitor is shown it. */
  leaders: { rows: readonly Standing[] } | null
  /** The control that opens a battle, on its own and beside a more pressing one, supplied rather than imported: see `Home`. */
  newBattle?: { primary: ReactNode; secondary: ReactNode }
  firstGame?: ReactNode
  notifications?: ReactNode
  guestDraft?: ReactNode
}

const VISITOR_GAMES = 3

export function HomeView({
  me,
  mine,
  friends,
  open,
  rosters,
  rosterCount,
  rostersDue,
  friendRequests,
  changedRosters,
  record,
  inGroup,
  playedWith,
  leagueGames,
  onboarding,
  leaders,
  newBattle,
  firstGame,
  notifications,
  guestDraft,
}: HomeData) {
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const live = (battle: Battle) => battle.status === 'finished' || battle.lastActivity > since
  // A visitor's hero is the most recent public battle, so the shelf below must not
  // print it again two inches further down.
  const hero = me ? undefined : open.find(live)
  if (me) {
    const going = mine.filter((battle) => underWay(battle, since))
    // A game being played leads over one still being set up, whichever was touched last.
    const lead = going.find((battle) => battle.status === 'playing') ?? going[0]
    const stale = mine.filter((battle) => battle.status !== 'finished' && battle.lastActivity <= since).length
    const finished = mine.filter((battle) => battle.status === 'finished' && !battle.playerDetails?.some(isPracticeSeat))
    const battled = onboarding?.completedTasks.includes('battle') ?? false
    // A player who only builds lists has no record to show, and a strip of dashes would say they are losing.
    const started = battled || mine.length > 0
    const due = dueNow(leagueGames, rostersDue)
    return (
      <main className="w-full">
        {/* For assistive technology only, as the band and the sections under it say whose page this is. */}
        <h1 className="sr-only">{greeting(me.name, mine.length > 0 || rosterCount > 0)}</h1>
        {started ? (
          <HomeBand
            battle={lead}
            due={due[0]}
            last={finished[0]}
            viewerId={me.id}
            newBattle={newBattle}
            record={battled && record !== null ? <HomeRecord userId={me.id} data={record} rating={ratingTrend(finished, me.id)} /> : null}
          />
        ) : null}
        {notifications}
        {changedRosters.length ? (
          <section className="mx-auto max-w-6xl px-5 pt-6 sm:px-6" aria-label="Data updates">
            <RosterUpdatesNotice ids={changedRosters} />
          </section>
        ) : null}
        {/*
         * One ordered list, which the browser balances into as many columns as fit, so a section with nothing to show leaves no
         * hole. The order a phone and a screen reader take never changes; the column a section lands in does.
         */}
        <div className="mx-auto w-full max-w-6xl gap-10 px-5 py-6 *:not-last:mb-8 *:break-inside-avoid sm:px-6 sm:py-8 md:columns-[3_18rem]">
          {started ? null : <HomeGetStarted hasRoster={rosterCount > 0} inGroup={inGroup} firstGame={firstGame} />}
          <HomeNeedsYou due={started && !lead ? due.slice(1) : due} staleGames={stale} friendRequests={friendRequests} />
          <HomeYourBattles others={going.filter((battle) => battle !== lead)} finished={finished} viewerId={me.id} />
          {/* An empty shelf would only repeat Get started's first step. */}
          {started || rosterCount > 0 ? <HomeRosters rosters={rosters} count={rosterCount} /> : null}
          {playedWith}
          <HomeWatched battles={watchedBattles(mine, friends, open)} />
          <AppCard />
        </div>
        <HomeAppCredits />
      </main>
    )
  }
  const rest = open.filter((battle) => battle.token !== hero?.token)
  return (
    <main className="w-full">
      <HomeHero battle={hero} guestDraft={guestDraft} />
      <div className="mx-auto w-full max-w-6xl space-y-12 px-5 py-10 sm:px-6 md:space-y-16 md:py-16">
        <HomeSteps />
        <VisitorColumns
          // An empty shelf under a hero holding the only public battle would contradict it.
          lead={rest.length || !hero ? <PublicTables battles={rest.slice(0, VISITOR_GAMES)} /> : null}
          aside={leaders ? <HomeLeaders rows={leaders.rows} /> : null}
        />
        <HomeFeatures />
        <HomeIncluded />
        <HomeIntro />
      </div>
      <HomeClosing />
      <HomeAppCredits />
    </main>
  )
}

/** How many rated games the rating trend sums, so it says which way the player is going now rather than overall. */
const RATING_TREND_GAMES = 10

function ratingTrend(finished: readonly Battle[], playerId: string): RatingTrend {
  const changes = finished.flatMap((battle) => battle.ratingChanges?.[playerId] ?? []).slice(0, RATING_TREND_GAMES)
  return changes.length ? { change: changes.reduce((total, change) => total + change, 0), games: changes.length } : null
}

function greeting(name: string, returning: boolean) {
  const firstName = name.trim().split(/\s+/)[0]
  const welcome = returning ? 'Welcome back' : 'Welcome'
  return firstName ? `${welcome}, ${firstName}` : welcome
}

function VisitorColumns({ lead, aside }: { lead: ReactNode; aside: ReactNode }) {
  if (!lead) return aside
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-16">
      <div className="min-w-0 space-y-8">{lead}</div>
      {aside ? <aside className="min-w-0 space-y-8">{aside}</aside> : null}
    </div>
  )
}

import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { buttonClass } from '../../components/buttonClass'
import { isPracticeSeat } from '../../../core/newBattle'
import type { Battle } from '../battles/battle'
import type { OnboardingProgress } from '../../../core/onboarding'
import type { Standing } from '../../../core/standings'
import { AppCard, HomeAppCredits } from './HomeApps'
import { PublicTables } from './HomeFeed'
import { HomeResults, HomeWatched, watchedBattles } from './HomeBattles'
import { HomeGetStarted } from './HomeGetStarted'
import { type HomeGroup, HomeGroups, type HomeTournament } from './HomeGroups'
import { HomeHero } from './HomeHero'
import { HomeIntro } from './HomeIntro'
import { HomeSteps } from './HomeSteps'
import { HomeLeaders } from './HomeLeaders'
import { HomeClosing, HomeFeatures, HomeIncluded } from './HomePitch'
import { type HomeForm, HomeRecord, type HomeRecordData } from './HomeRecord'
import { battleOutcome } from '../../../core/standings'
import { type HomeRoster, HomeRosters } from './HomeRosters'
import { RosterUpdatesNotice } from '../rosters/RosterUpdatesNotice'
import { HomeInProgress, type LeagueGameDue, type RosterDue } from './HomeInProgress'

/** What the page draws, with nothing left to fetch. */
export type HomeData = {
  me: { id: string; name: string } | null
  mine: readonly Battle[]
  friends: readonly Battle[]
  open: readonly Battle[]
  /** The player's saved lists, most recently changed first. */
  rosters: readonly HomeRoster[]
  rosterCount: number
  rostersDue: readonly RosterDue[]
  friendRequests: number
  /** The saved lists a data update changed since they were saved, leaving out the updates the player cleared. */
  changedRosters: readonly string[]
  /** Absent until it has been folded, which happens after the page is drawn; null when it could not be. */
  record?: HomeRecordData | null
  groups: readonly HomeGroup[]
  /** League games in the player's groups that nobody has started yet. */
  leagueGames: readonly LeagueGameDue[]
  tournaments: readonly HomeTournament[]
  onboarding?: OnboardingProgress
  /** The head of the leaderboard, which only a visitor is shown. */
  leaders: { rows: readonly Standing[] } | null
  /** The control that opens a battle, supplied rather than imported: see `Home`. */
  newBattle?: ReactNode
  /** Get started's way into setup, with the player's latest legal list already chosen, supplied for the same reason. */
  firstGame?: ReactNode
  notifications?: ReactNode
  /** The way back to the list a visitor left on this device, supplied for the same reason as `newBattle`. */
  guestDraft?: ReactNode
  /** Asking to delete one of the reader's own games, answered by `Home` and not here. */
  onDelete?: (battle: Battle) => void
}

/** A visitor's public shelf, longer because it is the evidence that games are played here. */
const VISITOR_GAMES = 3

/** An unfinished game untouched this long is left to the battles page rather than headlining the home page. */
export const ABANDONED_AFTER = 14 * 24 * 60 * 60 * 1_000

/** A game the player is in the middle of, rather than one they left long enough ago to count as abandoned. */
export const underWay = (battle: Battle, since: number) => battle.status !== 'finished' && battle.lastActivity > since

/** Keep one page width and show the player’s own pending games before friends’ and public games; visitors share the layout but see the public entry points. */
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
  groups,
  leagueGames,
  tournaments,
  onboarding,
  leaders,
  newBattle,
  firstGame,
  notifications,
  guestDraft,
  onDelete,
}: HomeData) {
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const live = (battle: Battle) => battle.status === 'finished' || battle.lastActivity > since
  const going = mine.filter((battle) => underWay(battle, since))
  const stale = mine.filter((battle) => battle.status !== 'finished' && battle.lastActivity <= since).length
  const finished = mine.filter((battle) => battle.status === 'finished' && !battle.playerDetails?.some(isPracticeSeat))
  // A visitor's hero is the most recent public battle, so the shelf below must not
  // print it again two inches further down.
  const hero = me ? undefined : open.find(live)
  if (me) {
    // A player who only builds lists has no record to show, and a strip of dashes would say they are losing.
    const battled = onboarding?.completedTasks.includes('battle') ?? false
    // Whether HomeInProgress has anything to show, so an empty lead doesn't open a gap above the results.
    const inProgress = going.length + rostersDue.length + leagueGames.length + stale + friendRequests > 0
    const watched = watchedBattles(mine, friends, open)
    // Setup asks for an army first, so a player with neither a list nor a game is offered the list, by Get started.
    const startable = rosterCount > 0 || mine.length > 0 ? newBattle : null
    // Each way to start something sits on the heading of what it adds to: New battle on the first battles section the
    // page shows, or beside Build a roster when it shows neither.
    const newBattleOn = inProgress ? 'in-progress' : finished.length ? 'results' : watched.length ? 'watched' : 'rosters'
    const buildRoster = (
      <Link to="/rosters/new" className={buttonClass({ variant: 'outline', size: 'sm' })}>
        Build a roster
      </Link>
    )
    const stats =
      battled && record !== null ? (
        <HomeRecord userId={me.id} data={record} form={homeForm(finished, me.id)} className="border-y-0" />
      ) : null
    return (
      <main className="w-full">
        <RecordBand name={me.name} returning={mine.length > 0 || rosterCount > 0} stats={stats} />
        {notifications}
        {changedRosters.length ? (
          <section className="mx-auto max-w-6xl px-5 pt-6 sm:px-6" aria-label="Data updates">
            <RosterUpdatesNotice ids={changedRosters} />
          </section>
        ) : null}
        <div className="mx-auto w-full max-w-6xl space-y-8 px-5 py-6 sm:px-6 sm:py-8">
          {/* The player's standing sits in the band above; their games in progress lead the column here. */}
          <Columns
            lead={
              inProgress || !battled ? (
                <>
                  {inProgress ? (
                    <HomeInProgress
                      action={newBattleOn === 'in-progress' ? startable : undefined}
                      games={going}
                      staleGames={stale}
                      viewerId={me.id}
                      onDelete={onDelete}
                      rostersDue={rostersDue}
                      leagueGames={leagueGames}
                      friendRequests={friendRequests}
                    />
                  ) : null}
                  {battled ? null : (
                    <HomeGetStarted hasRoster={rosterCount > 0} inGroup={groups.some((group) => !group.pending)} newBattle={firstGame} />
                  )}
                </>
              ) : null
            }
            aside={
              <>
                {/* The lists keep one place whatever else the page holds; an empty shelf would only repeat Get started's first step. */}
                {battled || rosterCount > 0 ? (
                  <HomeRosters
                    rosters={rosters}
                    count={rosterCount}
                    action={
                      newBattleOn === 'rosters' && startable ? (
                        <div className="flex flex-wrap gap-2">
                          {buildRoster}
                          {startable}
                        </div>
                      ) : (
                        buildRoster
                      )
                    }
                  />
                ) : null}
                <HomeGroups groups={groups} tournaments={tournaments} />
                <AppCard />
              </>
            }
            rest={
              finished.length || watched.length ? (
                <>
                  <HomeResults battles={finished} viewerId={me.id} action={newBattleOn === 'results' ? startable : undefined} />
                  <HomeWatched battles={watched} viewerId={me.id} action={newBattleOn === 'watched' ? startable : undefined} />
                </>
              ) : null
            }
          />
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
        <Columns
          // A hero holding the only public battle is the shelf; an empty one under it would contradict it.
          // A visitor is shown that games are played here, not the archive of them.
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

/** How many results the form guide reads. */
const FORM_SHOWN = 5
/** How many rated games the rating trend sums, so it says which way the player is going now rather than overall. */
const RATING_TREND_GAMES = 10

/** The player's latest results, newest first, the army they brought to most of them, and how their rating moved. */
function homeForm(finished: readonly Battle[], playerId: string): HomeForm {
  const recent = finished.flatMap((battle) => {
    const seat = battle.playerIds.indexOf(playerId)
    return seat === -1 ? [] : [{ outcome: battleOutcome(battle, battle.sides[seat]!), faction: battle.factions?.[seat] ?? null }]
  })
  const armies = new Map<string, NonNullable<HomeForm['main']>>()
  for (const { faction } of recent) {
    if (faction) armies.set(faction.slug, { faction, battles: (armies.get(faction.slug)?.battles ?? 0) + 1 })
  }
  const rated = finished.flatMap((battle) => {
    const change = battle.ratingChanges?.[playerId]
    return change === undefined ? [] : [change]
  })
  const trend = rated.slice(0, RATING_TREND_GAMES)
  return {
    rating: trend.length ? { change: trend.reduce((total, change) => total + change, 0), games: trend.length } : null,
    outcomes: recent.slice(0, FORM_SHOWN).map(({ outcome }) => outcome),
    main: [...armies.values()].toSorted((one, other) => other.battles - one.battles)[0] ?? null,
  }
}

/**
 * The player's standing on the masthead band. The page's heading is for assistive technology only: the band and the
 * sections under it say whose page this is, and the ways to start something sit on the headings of what they add to.
 */
function RecordBand({ name, returning, stats }: { name: string; returning: boolean; stats?: ReactNode }) {
  const firstName = name.trim().split(/\s+/)[0]
  const greeting = returning ? 'Welcome back' : 'Welcome'
  const heading = <h1 className="sr-only">{firstName ? `${greeting}, ${firstName}` : greeting}</h1>
  if (!stats) return heading
  return (
    <section className="masthead-bleed relative overflow-hidden border-b border-edge bg-sunken [--band:var(--color-sunken)]">
      {heading}
      {/* Flush under the app's header and sunken, like a battle's scoreboard: the band's bottom rule is the strip's only edge. */}
      <div className="relative mx-auto max-w-6xl px-5 sm:px-6">{stats}</div>
    </section>
  )
}

/**
 * The page's two columns on a wide screen, and one in reading order on a narrow one.
 *
 * `lead` and `rest` are the wide column, the games to watch or play; `aside` is the
 * narrow one, the short lists a player acts on. Source order is lead, aside, rest,
 * so a phone reads the short lists straight after the games waiting on the player
 * instead of after every feed below them.
 */
function Columns({ lead, aside, rest }: { lead: ReactNode; aside?: ReactNode; rest?: ReactNode }) {
  if (!lead && !rest) return aside
  return (
    <div
      className={`grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-16 ${lead && rest ? 'lg:grid-rows-[min-content_1fr]' : ''}`}
    >
      {lead ? <div className="min-w-0 space-y-8 lg:col-start-1">{lead}</div> : null}
      {aside ? <aside className="min-w-0 space-y-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">{aside}</aside> : null}
      {rest ? <div className={`min-w-0 space-y-8 lg:col-start-1 ${lead ? '' : 'lg:row-start-1'}`}>{rest}</div> : null}
    </div>
  )
}

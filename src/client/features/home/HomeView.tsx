import { type ReactNode, useState } from 'react'
import { ABANDONED_AFTER, type Battle } from '../battles/battle'
import type { Standing } from '../../../core/standings'
import { HomeAppCredits } from './HomeApps'
import { PublicTables } from './HomeFeed'
import { HomeHero } from './HomeHero'
import { HomeIntro } from './HomeIntro'
import { HomeSteps } from './HomeSteps'
import { HomeLeaders } from './HomeLeaders'
import { HomeClosing, HomeFeatures, HomeIncluded } from './HomePitch'

const VISITOR_GAMES = 3

/** The front door for somebody signed out; a player opens on their own Home (`PlayerHome`). */
export function HomeView({
  open,
  leaders,
  guestDraft,
}: {
  open: readonly Battle[]
  leaders: { rows: readonly Standing[] } | null
  guestDraft?: ReactNode
}) {
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  // The hero is the most recent public battle, so the shelf below must not print it again two inches further down.
  const hero = open.find((battle) => battle.status === 'finished' || battle.lastActivity > since)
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

function VisitorColumns({ lead, aside }: { lead: ReactNode; aside: ReactNode }) {
  if (!lead) return aside
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-16">
      <div className="min-w-0 space-y-8">{lead}</div>
      {aside ? <aside className="min-w-0 space-y-8">{aside}</aside> : null}
    </div>
  )
}

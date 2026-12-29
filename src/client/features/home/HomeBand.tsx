import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FileUp, Play, ScrollText, Swords } from 'lucide-react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { listSizeLabel, pointsBudgetOf } from '../../../core/battle'
import { isPatrolList } from '../../../core/combatPatrol'
import { factionColour } from '../../../core/factionColours'
import type { SummarySide } from '../../battleSummary'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { Problem } from '../../components/Problem'
import { nameColour } from '../../playerName'
import { factionIndexQuery, type homeRostersQuery, type QueryData } from '../../queries'
import type { Battle } from '../battles/battle'
import { readerSides } from '../battles/BattleCard'
import { useNewBattle } from '../battles/NewBattle'
import { shelve } from '../rosters/builder/factions'
import { useNewRoster } from '../rosters/newRoster'
import { PROBLEM_LABEL, rosterTitle } from '../rosters/RosterSummary'

export type HomeRoster = QueryData<typeof homeRostersQuery>['rosters'][number]

/** What Home opens on, in the colour of the army it is about. */
function Band({ name, faction, children }: { name: string; faction?: FactionPresentation | null; children: ReactNode }) {
  const colour = faction ? factionColour(faction.slug, faction.displayName) : 'var(--color-edge)'
  return (
    <section
      data-home-band={name}
      className="relative overflow-hidden border-b border-edge"
      style={{
        background: `radial-gradient(120% 160% at 100% 0%, color-mix(in oklab, ${colour} 26%, var(--color-sunken)), var(--color-sunken) 62%)`,
      }}
    >
      {faction ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 -right-6 -translate-y-1/2 opacity-20 sm:right-[max(1rem,calc(50%-31rem))]"
        >
          <FactionMark faction={faction} edition={null} className="size-48 sm:size-64" />
        </span>
      ) : null}
      <div className="relative mx-auto max-w-5xl px-3 pt-6 pb-5 sm:px-4 sm:pt-9 sm:pb-8">{children}</div>
    </section>
  )
}

const TITLE = 'mt-1 text-3xl leading-tight font-bold break-words normal-case sm:text-5xl'

export function RosterBand({ entry: { roster, faction, points, label, problem } }: { entry: HomeRoster }) {
  const startBattle = useNewBattle()
  const detachments = roster.detachmentIds.flatMap((id) => faction?.detachments.find((entry) => entry.id === id)?.name ?? [])
  return (
    <Band name="roster" faction={faction}>
      <p className="text-xs text-dim">Last roster you worked on</p>
      <h2 className={TITLE}>{rosterTitle(roster, faction, label)}</h2>
      <p className="mt-1 text-sm text-dim">{[faction?.displayName, ...detachments].filter(Boolean).join(' · ')}</p>
      <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
        {isPatrolList(roster) ? (
          <span className="figure text-2xl leading-none text-bone sm:text-4xl">{listSizeLabel(roster)}</span>
        ) : (
          <>
            <span className="figure text-4xl leading-none text-bone sm:text-6xl">{points ?? '—'}</span>
            <span className="figure text-lg text-faint">/{pointsBudgetOf(roster)}</span>
          </>
        )}
        <Room points={points} budget={isPatrolList(roster) ? null : pointsBudgetOf(roster)} />
        {problem === 'not-legal' && roster.unitCount ? <span className="text-sm text-destructive">{PROBLEM_LABEL[problem]}</span> : null}
      </p>
      <div className="mt-5 flex gap-2">
        <Link to="/rosters/$id" params={{ id: roster.id }} className={cn(buttonClass({ size: 'lg' }), 'max-sm:flex-1')}>
          <ScrollText aria-hidden /> Open roster
        </Link>
        {roster.unitCount ? (
          <Button
            variant="outline"
            size="lg"
            className="max-sm:flex-1"
            disabled={startBattle.isPending}
            onClick={() => startBattle.mutate({ rosterId: roster.id, source: 'home' })}
          >
            <Swords aria-hidden /> Play
          </Button>
        ) : null}
      </div>
    </Band>
  )
}

/** How far the list is from its budget; one that meets it says nothing. */
function Room({ points, budget }: { points?: number | null; budget: number | null }) {
  if (points == null || budget === null || points === budget) return null
  const over = points > budget
  return (
    <span className={cn('text-sm', over ? 'text-destructive' : 'text-dim')}>
      {Math.abs(budget - points)} points {over ? 'over' : 'left'}
    </span>
  )
}

export function GameBand({ battle, viewerId }: { battle: Battle; viewerId: string }) {
  const [ours, theirs] = readerSides(battle, viewerId)
  return (
    <Band name="game" faction={ours?.seats.find((seat) => seat.faction)?.faction}>
      <h2 className="flex items-center justify-center gap-2 font-sans text-sm font-semibold text-parchment normal-case">
        <span aria-hidden className="size-2 rounded-full bg-current" />
        <span>
          Round {battle.round} · {battle.phase.charAt(0).toUpperCase()}
          {battle.phase.slice(1)} phase
        </span>
      </h2>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-10">
        <Side side={ours} viewerId={viewerId} />
        <span className="figure text-5xl leading-none whitespace-nowrap text-bone sm:text-7xl">
          {ours?.score ?? 0}–{theirs?.score ?? 0}
        </span>
        <Side side={theirs} viewerId={viewerId} mirrored />
      </div>
      <div className="mt-5 flex justify-center">
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          className={cn(buttonClass({ size: 'lg' }), 'max-sm:w-full sm:min-w-56')}
        >
          <Play aria-hidden /> Resume game
        </Link>
      </div>
    </Band>
  )
}

function Side({ side, viewerId, mirrored = false }: { side?: SummarySide; viewerId: string; mirrored?: boolean }) {
  const seats = side?.seats ?? []
  const armies = new Set(seats.map(({ faction, army }) => faction?.displayName ?? army ?? 'List not attached'))
  return (
    <div className={cn('min-w-0', mirrored && 'text-right')}>
      {seats.length ? (
        seats.map(({ player }) => (
          <span
            key={player.id || player.name}
            className="block truncate text-base font-bold sm:text-2xl"
            style={player.id ? nameColour(player) : undefined}
          >
            {player.id === viewerId ? 'You' : player.name}
          </span>
        ))
      ) : (
        <span className="block truncate text-base font-bold text-faint sm:text-2xl">Open seat</span>
      )}
      {[...armies].map((army) => (
        <span key={army} className="mt-0.5 block truncate text-xs text-dim sm:text-sm">
          {army}
        </span>
      ))}
    </div>
  )
}

/** For a player with no roster: choosing a faction starts one with it, as on the New roster page. */
export function FactionBand({ name }: { name: string }) {
  const { data: index } = useQuery(factionIndexQuery())
  const create = useNewRoster('home')
  const shelves = shelve(index?.factions.filter((faction) => faction.isDefault) ?? [])
  return (
    <Band name="factions">
      <p className="truncate text-xs text-dim">Welcome, {name}</p>
      <h2 className={TITLE}>What do you play?</h2>
      <p className="mt-1 text-sm text-dim">Pick your faction to start a roster.</p>
      {create.saveError ? <Problem className="mt-3">{create.saveError}</Problem> : null}
      {shelves.map(({ heading, factions }) => (
        <section key={heading} className="mt-4">
          <h3 className="text-xs font-semibold text-dim">{heading}</h3>
          <ul className="mt-1 -ml-2 grid grid-cols-6 sm:grid-cols-[repeat(auto-fill,4.5rem)]">
            {factions.map((faction) => (
              <li key={faction.id}>
                <button
                  type="button"
                  aria-label={`Build ${faction.displayName}`}
                  title={faction.displayName}
                  disabled={create.pending}
                  className="grid aspect-square w-full place-items-center rounded-lg transition-colors hover:bg-raised disabled:opacity-60"
                  onClick={() => {
                    posthog.capture('roster_creation_started', { reference: 'home' })
                    create.start({ catalogueId: faction.id })
                  }}
                >
                  <FactionMark faction={faction} edition={null} className="size-9 sm:size-11" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/rosters/new" className={buttonClass({ variant: 'outline' })}>
          Factions by name
        </Link>
        <Link to="/rosters" search={{ import: true }} className={buttonClass({ variant: 'outline' })}>
          <FileUp aria-hidden /> Import a roster
        </Link>
      </div>
    </Band>
  )
}

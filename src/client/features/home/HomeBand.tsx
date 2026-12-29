import { Link } from '@tanstack/react-router'
import { Play, ScrollText, Swords } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import type { SummarySide } from '../../battleSummary'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark } from '../../components/FactionMark'
import { useMoment } from '../../dates'
import type { Battle } from '../battles/battle'
import { readerSides, useBattleWhen } from '../battles/BattleCard'
import { TRACKER_PITCH } from '../battles/firstBattle'
import { eventFullName, eventLink } from '../sealedEvents/sealedEvent'
import type { Due } from '../notifications/outstanding'
import { SideMark, SideNames } from './homeRow'

/** The page leads with the game under way, else the most pressing thing due, else a new battle. */
export function HomeBand({
  battle,
  due,
  last,
  started,
  hasRoster,
  viewerId,
  newBattle,
  record,
}: {
  battle?: Battle
  due?: Due
  /** The player's latest finished game. */
  last?: Battle
  /** Whether the player has sat in a battle before. */
  started: boolean
  /** True too while it is unknown. */
  hasRoster: boolean
  viewerId: string
  newBattle?: { primary: ReactNode; secondary: ReactNode }
  record?: ReactNode
}) {
  return (
    <section data-home-band aria-label="Next up" className="masthead-bleed border-b border-edge bg-sunken [--band:var(--color-sunken)]">
      <div className="mx-auto max-w-5xl px-3 pt-5 pb-4 sm:px-4 sm:pt-7">
        {battle ? (
          <Scoreboard battle={battle} viewerId={viewerId} newBattle={newBattle?.secondary} />
        ) : due ? (
          <DueNext due={due} newBattle={newBattle?.secondary} />
        ) : (
          <div className="flex items-center justify-between gap-4 sm:py-2">
            <div className="min-w-0">
              <h2 className="text-lg leading-tight sm:text-2xl">
                {!started && !hasRoster ? 'Battles start with a roster' : started ? 'No game under way' : 'No battles yet'}
              </h2>
              {last ? <LastPlayed battle={last} viewerId={viewerId} /> : null}
              {started ? null : (
                <p className="mt-1 text-sm text-dim">{hasRoster ? TRACKER_PITCH : 'Build one or import it, then track the game here.'}</p>
              )}
            </div>
            {!started && !hasRoster ? (
              <Link to="/rosters" className={buttonClass()}>
                <ScrollText aria-hidden /> Build a roster
              </Link>
            ) : (
              newBattle?.primary
            )}
          </div>
        )}
      </div>
      {record ? (
        <div className="border-t border-edge">
          <div className="mx-auto max-w-5xl px-3 py-2.5 sm:px-4">{record}</div>
        </div>
      ) : null}
    </section>
  )
}

function Scoreboard({ battle, viewerId, newBattle }: { battle: Battle; viewerId: string; newBattle?: ReactNode }) {
  const { idle, when } = useBattleWhen(battle)
  const [ours, theirs] = readerSides(battle, viewerId)
  const settingUp = battle.status === 'setup'
  return (
    <div data-battle-shelf="Your games" className="relative isolate">
      <Emblem side={ours} className="right-[calc(50%+4.5rem)] sm:right-[calc(50%+7rem)]" />
      <Emblem side={theirs} className="left-[calc(50%+4.5rem)] sm:left-[calc(50%+7rem)]" />
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-8">
        <Side side={ours} />
        <div className="flex flex-col items-center gap-2 text-center text-xs text-dim sm:text-sm">
          <span className="figure text-4xl leading-none whitespace-nowrap text-bone sm:text-6xl">
            {settingUp ? (
              <span className="text-[0.6em] text-faint">vs</span>
            ) : (
              <>
                {ours?.score ?? 0}
                <span className="px-1.5 text-[0.6em] text-faint">–</span>
                {theirs?.score ?? 0}
              </>
            )}
          </span>
          <span className="flex flex-col gap-x-2 sm:flex-row">
            <span className="font-semibold text-bone">{settingUp ? 'Setting up' : `Round ${battle.round}`}</span>
            {settingUp ? null : (
              <span>
                {battle.phase.charAt(0).toUpperCase()}
                {battle.phase.slice(1)} phase
              </span>
            )}
          </span>
          {idle ? <span className="text-xs">{when}</span> : null}
        </div>
        <Side side={theirs} mirrored />
      </div>
      <div className="mt-4 flex items-center justify-center gap-2">
        {/* Its press area covers the whole scoreboard. It must not move while pressed, or it would become that area's frame and drop the press. */}
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          className={cn(
            buttonClass({ size: 'lg' }),
            'flex-1 after:absolute after:inset-0 active:not-aria-[haspopup]:translate-none sm:max-w-64',
          )}
        >
          <Play aria-hidden /> {settingUp ? 'Finish setup' : 'Resume game'}
        </Link>
        <span className="relative z-1">{newBattle}</span>
      </div>
    </div>
  )
}

function Side({ side, mirrored = false }: { side?: SummarySide; mirrored?: boolean }) {
  // Teammates who brought the same army and detachments read as one line, not the same line twice.
  const armies = new Map(
    side?.seats.map(({ faction, army, detachments }) => {
      const name = faction?.displayName ?? army ?? 'List not attached'
      return [[name, ...detachments].join(' · '), { name, detachments }]
    }),
  )
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', mirrored && 'items-end text-right')}>
      <SideMark side={side} className="size-8 sm:size-10" />
      <SideNames side={side} stacked className="max-w-full text-base leading-tight sm:text-xl" />
      <div className="max-w-full text-xs text-dim">
        {armies.size
          ? [...armies].map(([key, { name, detachments }]) => (
              <span key={key} className="block truncate">
                {name}
                {/* A phone has no room for these beside the score. */}
                {detachments.length ? <span className="max-sm:hidden"> · {detachments.join(' · ')}</span> : null}
              </span>
            ))
          : 'Waiting for an opponent'}
      </div>
    </div>
  )
}

/** The army's mark, faint behind its side, as on the battle's own scoreboard. */
function Emblem({ side, className }: { side?: SummarySide; className: string }) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  if (!faction) return null
  return (
    <span aria-hidden className={cn('pointer-events-none absolute top-1/2 -z-10 -translate-y-1/2 opacity-[0.05]', className)}>
      <FactionMark faction={faction} edition={null} className="size-20 sm:size-36" />
    </span>
  )
}

function DueNext({ due: { game, event }, newBattle }: { due: Due; newBattle?: ReactNode }) {
  const moment = useMoment()
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 sm:py-2">
      {game ? (
        <div className="min-w-0">
          <p className="text-xs text-dim">
            {game.groupName} · Round {game.round}
          </p>
          <h2 className="mt-1 text-xl sm:text-2xl">Play {game.opponent}</h2>
          {game.deadline !== null ? (
            <p className={cn('mt-1 text-sm', game.overdue ? 'text-discarded' : 'text-dim')}>
              {game.overdue ? 'Overdue since' : 'Due'} {moment(game.deadline)}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl">Submit your roster</h2>
          <p className="mt-1 text-sm text-dim">{eventFullName(event)}</p>
        </div>
      )}
      <div className="flex gap-2 max-sm:w-full">
        {game ? (
          <Link to="/groups/$token" params={{ token: game.groupToken }} hash={FIXTURES_HASH} className={cn(buttonClass(), 'max-sm:flex-1')}>
            <Swords aria-hidden /> Open group game
          </Link>
        ) : (
          <Link {...eventLink(event)} className={cn(buttonClass(), 'max-sm:flex-1')}>
            <ScrollText aria-hidden /> Choose a roster
          </Link>
        )}
        {newBattle}
      </div>
    </div>
  )
}

function LastPlayed({ battle, viewerId }: { battle: Battle; viewerId: string }) {
  const [ours, theirs] = readerSides(battle, viewerId)
  if (!theirs) return null
  return (
    <p className="mt-1 text-sm text-dim">
      Last game: {ours?.score ?? 0}–{theirs.score} against {theirs.players.join(' and ')}
    </p>
  )
}

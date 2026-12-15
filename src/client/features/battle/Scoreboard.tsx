import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { Pause, Timer } from 'lucide-react'
import { type BattleClock, latestTurnRound } from '../../../core/battleClock'
import type { BattleView } from '../../../core/battleView'
import { battleResult } from '../../battleOutcome'
import { completedSideRound } from './battleProgress'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import type { Army, Side } from '../../sides'
import { PlayerTint } from './battleColours'
import { SideNames } from './PlayerName'
import { tint } from './battleTints'
import { Elapsed, Remaining } from './Elapsed'

/** What the strip reads of the battle: a live view carries it all, and a sample on the features page only this. */
export type ScoreboardBattle = Pick<BattleView, 'status' | 'round' | 'rounds' | 'phase' | 'result' | 'firstPlayerId' | 'activePlayerId'> & {
  players: readonly Pick<BattleView['players'][number], 'id' | 'name' | 'side' | 'isActive'>[]
}

/** What the strip reads of each side. */
export type ScoreboardSide = Pick<Side, 'index' | 'total' | 'cp' | 'isActive'> & {
  armies: readonly Pick<Army, 'playerId' | 'playerName' | 'playerImage' | 'automated'>[]
  rounds: readonly { round: number }[]
}

type Props = {
  view: ScoreboardBattle
  /** Null leaves out each side's turn time, as before the battle starts. */
  clock: BattleClock | null
  sides: readonly ScoreboardSide[]
  /** The phase or result is the battle screen's own heading; a page that shows the strip as one part of many lowers it. */
  heading?: 'h1' | 'h3'
  className?: string
}

/**
 * The one line worth glancing at mid-turn: who is ahead, whose turn it is, and how
 * far through the battle everyone is. The same component at every width, so a phone
 * and a laptop never disagree about the score.
 */
export function Scoreboard({ view, clock, sides, heading: Heading = 'h1', className }: Props) {
  const active = view.players.find((player) => player.isActive)
  const finished = view.status === 'finished'

  return (
    <section
      data-onboarding="battle-live-score"
      data-scoreboard
      aria-label="Battle scoreboard"
      className={cn('@container sticky top-(--app-header) z-20 -mx-3 border-b border-edge bg-sunken/95 px-3 py-2 backdrop-blur', className)}
    >
      {/*
       * A finished battle gives the whole strip to its result on a phone. Each side's
       * score is already at the top of its own panel a thumb away, and three columns
       * left the winner's name fighting the numbers either side of it for the width.
       * The height the round line, the sides' scores and turn times take is held, so
       * scrubbing from a round to the result does not move the strip.
       */}
      <div
        className={`mx-auto grid w-full items-center gap-x-3 gap-y-2 sm:min-h-14 sm:gap-x-6 max-sm:min-h-[4.5rem] ${finished ? 'max-sm:grid-cols-1' : ''} ${
          sides.length > 1
            ? 'max-w-7xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @max-[16rem]:grid-cols-2'
            : 'max-w-3xl grid-cols-[minmax(0,1fr)_auto] @max-[16rem]:grid-cols-1'
        }`}
      >
        {sides.map((side, position) => (
          <SideScore
            key={side.index}
            side={side}
            completedRound={completedSideRound(
              view,
              side.armies.map((army) => army.playerId),
            )}
            playing={view.status === 'playing'}
            clock={view.status === 'setup' ? null : clock}
            align={position === 0 ? 'start' : 'end'}
            className={finished ? 'max-sm:hidden' : ''}
          />
        ))}
        {/* Across the top on a phone, so both sides' figures get half the width each below it. */}
        <div
          className={cn(
            'order-2 text-center @max-[16rem]:order-first @max-[16rem]:col-span-full',
            finished ? 'min-w-32 sm:min-w-44' : 'min-w-0 sm:min-w-28',
          )}
        >
          {finished ? (
            <Result view={view} sides={sides} heading={Heading} />
          ) : (
            <>
              <p className="eyebrow shrink-0">
                Round <span data-stat="round">{view.round}</span> of {view.rounds}
              </p>
              {/* Sentence case on screen, and still "command phase" to a screen reader. */}
              <Heading className="shrink-0 font-display text-lg leading-tight font-bold sm:text-xl">
                <span className="inline-block first-letter:uppercase">{view.phase}</span>
                <span className="sr-only"> phase</span>
              </Heading>
              <p
                className={cn(
                  'mt-0.5 min-w-0 text-2xs leading-tight font-semibold text-balance',
                  active ? tint(active.side).text : 'text-dim',
                )}
              >
                {active ? `${active.name}’s turn` : 'Nobody’s turn'}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

/**
 * The end of the battle, said the way the table says it out loud.
 *
 * The winner is named in their own tint, and the score sits under the name rather
 * than inside the sentence. The heading still reads as one line for a screen reader.
 */
function Result({ view, sides, heading: Heading }: Pick<Props, 'view' | 'sides'> & { heading: 'h1' | 'h3' }) {
  const result = battleResult(sides, view)
  if (result.kind !== 'win') return <Heading className="font-display text-lg leading-tight font-bold text-balance">{result.detail}</Heading>
  const winner = result.side
  const colours = tint(winner.index)
  return (
    <Heading className="font-display text-lg leading-tight font-bold text-balance sm:text-xl">
      <span className={colours.text}>
        <SideNames side={winner} />
      </span>{' '}
      <span className="text-dim">{result.verb}</span>{' '}
      {result.score ? (
        <span className="figure block text-3xl leading-none">{result.score}</span>
      ) : (
        <span className="text-dim">{result.detail}</span>
      )}
    </Heading>
  )
}

function SideScore({
  side,
  completedRound,
  playing,
  clock,
  align,
  className = '',
}: {
  side: ScoreboardSide
  completedRound: number
  playing: boolean
  clock: BattleClock | null
  align: 'start' | 'end'
  className?: string
}) {
  const colours = tint(side.index)
  const end = align === 'end'
  const turnRound = clock && latestTurnRound(clock, side.index)
  const holds = clock?.holder === side.index
  const paused = clock?.paused && holds
  return (
    <div data-side-score={side.index} className={cn('min-w-0', end ? 'order-3' : 'order-1', className)}>
      {/* Capped, or the round rail stretches across a wide column and stops reading as five rounds. */}
      <div className={`min-w-0 max-w-64 ${end ? 'ml-auto text-right' : ''}`}>
        {/*
         * Who is on each side, until the panels that say it better are on screen.
         * From `lg` up both panels sit under this strip with their players pictured
         * and named at the top of each, so this strip leaves them out there. A phone has no room for them beside the
         * scores, so there they are only read aloud and the tabs beneath name each side.
         */}
        <p
          className={`flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 font-display text-lg leading-tight font-bold max-sm:sr-only lg:hidden ${end ? 'justify-end' : ''} ${colours.text}`}
        >
          {side.armies.map((army) => {
            const name = (
              <>
                <PlayerAvatar name={army.playerName} image={army.playerImage} className="size-5 text-3xs" />
                <PlayerTint playerId={army.playerId} className="min-w-0 truncate">
                  {army.playerName}
                </PlayerTint>
              </>
            )
            return (
              <span key={army.playerId} className={`inline-flex min-w-0 items-center gap-x-1.5 ${end ? 'flex-row-reverse' : ''}`}>
                {army.automated ? (
                  <span className={`inline-flex min-w-0 items-center gap-1.5 ${end ? 'flex-row-reverse' : ''}`}>{name}</span>
                ) : (
                  <Link
                    to="/users/$userId"
                    params={{ userId: army.playerId }}
                    className={`inline-flex min-w-0 items-center gap-1.5 hover:underline ${end ? 'flex-row-reverse' : ''}`}
                  >
                    {name}
                  </Link>
                )}
              </span>
            )
          })}
        </p>
        {/* Whose turn it is, at a glance: the side taking it has its score underlined in green. */}
        <p className={`flex items-end gap-1.5 ${end ? 'flex-row-reverse' : ''}`}>
          {/* Keyed on the value, so a new score rises into place and draws the eye across the table. */}
          <span
            key={side.total}
            data-stat="vp"
            className={cn(
              'figure animate-figure border-b-[3px] pb-0.5 text-3xl leading-none font-bold transition-colors duration-300 sm:text-5xl lg:text-4xl',
              colours.score,
              playing && side.isActive ? 'border-parchment' : 'border-transparent',
            )}
          >
            {side.total}
          </span>
          <span className="sr-only"> victory points</span>
          <span key={side.cp} className="readout animate-figure pb-1.5 text-2xs text-dim">
            {side.cp} CP
          </span>
        </p>
        {/* Rounds this side has played as full bars, the one being played in green, the rest as hairlines. */}
        <div
          className={cn('mt-1.5 grid auto-cols-fr grid-flow-col gap-1 max-sm:hidden', colours.line, end && '[direction:rtl]')}
          aria-hidden
        >
          {side.rounds.map((entry) => (
            <span
              key={entry.round}
              className="line-segment"
              data-line={entry.round <= completedRound ? 'done' : playing && entry.round === completedRound + 1 ? 'now' : 'todo'}
            />
          ))}
        </div>
        {/* The side's latest turn, so the one being played reads against the one it answers. */}
        {clock ? (
          <p
            data-turn-time
            className={`readout mt-1 flex flex-wrap items-center gap-x-1 text-2xs ${end ? 'justify-end' : ''} ${holds ? 'text-bone' : 'text-dim'}`}
          >
            {paused ? <Pause aria-hidden className="size-3" /> : <Timer aria-hidden className="size-3" />}
            <span className="sr-only">{side.isActive ? (paused ? 'This turn, paused:' : 'This turn:') : 'Last turn:'}</span>
            <Elapsed clock={clock} match={turnRound === null ? { side: side.index } : { side: side.index, round: turnRound }} />
            {/* The chess clock, once the table set a limit: what this side has left for the rest of the battle. */}
            {clock.limitMs ? (
              <>
                <span aria-hidden>·</span>
                <span className="sr-only">{holds ? 'Clock running, time left:' : 'Time left:'}</span>
                <Remaining clock={clock} side={side.index} className="font-semibold" />
              </>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  )
}

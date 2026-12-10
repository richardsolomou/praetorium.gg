import { useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { pointsLabel } from '../../../core/battle'
import { factionColour } from '../../../core/factionColours'
import { battleStage, sideLost, sideWon, viewerStage } from '../../battleStage'
import { deploymentName, summarySides, type SummarySide } from '../../battleSummary'
import { formatAgo, useDateFormatting } from '../../dates'
import { deploymentsQuery } from '../../queries'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark } from '../../components/FactionMark'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { RatingChange } from '../../components/RatingChange'
import type { Battle } from './battle'

/** How long a game in progress goes untouched before its card calls it unfinished rather than live. */
const UNFINISHED_AFTER = 2 * 60 * 60 * 1_000

/*
 * One clock for every card on screen, ticking each minute while any is mounted, so a page left open moves "5 minutes
 * ago" on and turns a quiet game unfinished. Null on the server and while hydrating: the reader's clock isn't known.
 */
let clock = Date.now()
const ticks = new Set<() => void>()
let ticker: ReturnType<typeof setInterval> | undefined
function onTick(listener: () => void) {
  if (!ticker) {
    clock = Date.now()
    ticker = setInterval(() => {
      clock = Date.now()
      for (const tick of ticks) tick()
    }, 60_000)
  }
  ticks.add(listener)
  return () => {
    ticks.delete(listener)
    if (!ticks.size) {
      clearInterval(ticker)
      ticker = undefined
    }
  }
}
const useMinuteClock = () =>
  useSyncExternalStore(
    onTick,
    () => clock,
    () => null,
  )

const MISSION_TINTS = ['text-mission-1', 'text-mission-2', 'text-mission-3', 'text-mission-4', 'text-mission-5', 'text-mission-6']

/** A primary mission's hue, from its name, so the same mission reads the same on every card. */
function missionTint(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return MISSION_TINTS[hash % MISSION_TINTS.length]
}

/** A side's colour, its first army's faction, washing its half of the card. */
const sideColour = (side?: SummarySide) => {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  return faction ? factionColour(faction.slug, faction.displayName) : null
}

const wash = (colour: string | null, strength: number) =>
  colour ? `color-mix(in oklab, ${colour} ${strength}%, var(--color-void))` : 'var(--color-void)'

const rim = (colour: string | null) => (colour ? `color-mix(in oklab, ${colour} 55%, var(--color-edge))` : 'var(--color-edge)')

/**
 * One battle as a card: each side's players facing the other across the score, each half washed in its faction's
 * colour with the two faction emblems meeting in the middle, and under each side its army, primary mission and
 * detachments. A footer says what it was played for, when, at what size and on which battlefield.
 *
 * A battle the viewer sat in reads from their side, and once finished says how it went for them before how it ended.
 *
 * `children` sits beside the link, for the actions menu a list puts on its own battles; without it the card shows a
 * chevron. `lead` is the home page's plate: the same card larger, with the way back into the game.
 */
export function BattleCard({
  battle,
  viewerId,
  label,
  lead = false,
  ref,
  children,
}: {
  battle: Battle
  viewerId?: string
  /** What the battle was played for, leading the footer, where a list holds battles of more than one kind. */
  label?: string
  lead?: boolean
  ref?: Ref<HTMLElement>
  children?: ReactNode
}) {
  const now = useMinuteClock()
  const { date } = useDateFormatting()
  const { data: deployments } = useQuery({ ...deploymentsQuery(), enabled: battle.deploymentId !== null })
  const sides = summarySides(battle)
  const [ours, theirs] = sides[1]?.seats.some(({ player }) => player.id === viewerId) ? [sides[1], sides[0]] : sides
  // Relative time and the unfinished cut-off both need the reader's clock, so the server's frame dates the card plainly.
  const idle = now !== null && battle.status === 'playing' && now - battle.lastActivity >= UNFINISHED_AFTER
  const when = now !== null ? formatAgo(battle.lastActivity, now) : date(battle.lastActivity)
  const [left, right] = [sideColour(ours), sideColour(theirs)]
  const lost = (side?: SummarySide) => side !== undefined && sideLost(battle, side.index)
  const footer = (
    [
      ['label', label],
      [
        'when',
        idle ? (
          <span data-battle-idle className="text-discarded">
            {when}
          </span>
        ) : (
          when
        ),
      ],
      ['size', battle.settings.manual ? 'Manual tracking' : battle.settings.limit ? pointsLabel(battle.settings.limit) : null],
      ['battlefield', deploymentName(battle.deploymentId, deployments)],
    ] satisfies [string, ReactNode][]
  ).filter(([, item]) => Boolean(item))
  return (
    <article
      ref={ref}
      data-gate={battle.status === 'playing' ? 'current' : battle.status === 'setup' ? 'pending' : undefined}
      className="group relative min-w-0 overflow-hidden rounded-[10px] border border-transparent transition-[filter] hover:brightness-110"
      style={{
        background: [
          `linear-gradient(105deg, ${wash(left, 16)} 0%, var(--color-void) 47% 53%, ${wash(right, 16)} 100%) padding-box`,
          `linear-gradient(105deg, ${rim(left)}, var(--color-edge) 45% 55%, ${rim(right)}) border-box`,
        ].join(', '),
      }}
    >
      <Link
        to="/battles/$token"
        params={{ token: battle.token }}
        data-battle-status={battle.status}
        // The right padding clears the chevron or actions button, so it follows every other padding class here.
        className={cn('@container relative block min-w-0', lead ? 'pt-4 pb-3 pl-4 @lg:pl-5' : 'pt-3 pb-2.5 pl-3.5', 'pr-9')}
      >
        {/* The seam the two halves meet at, slanted like their washes. */}
        <span
          aria-hidden
          className="absolute -inset-y-4 left-1/2 w-px rotate-[15deg] bg-linear-to-b from-transparent via-edge to-transparent"
        />
        <span className="relative z-[2] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 @lg:gap-3">
          <Players side={ours} viewerId={viewerId} lead={lead} />
          <span className={cn('flex flex-col items-center gap-0.5', lead ? 'min-w-28 @lg:min-w-40' : 'min-w-21 @lg:min-w-28')}>
            {battle.status === 'setup' ? (
              <span
                className={cn('figure leading-none text-faint', lead ? 'pt-2 text-3xl @lg:text-4xl' : 'pt-1 text-xl @lg:text-[1.375rem]')}
              >
                vs
              </span>
            ) : (
              <span
                className={cn(
                  'figure leading-none whitespace-nowrap',
                  lead ? 'text-4xl @lg:text-[3.25rem]' : 'text-[1.625rem] @lg:text-[2rem]',
                )}
              >
                <span className={cn(lost(ours) && 'text-faint')}>{ours?.score ?? 0}</span>
                <span className="px-1.5 align-[0.25em] text-[0.6em] text-faint">–</span>
                <span className={cn(lost(theirs) && 'text-faint')}>{theirs?.score ?? 0}</span>
              </span>
            )}
            <Status battle={battle} viewerId={viewerId} idle={idle} sides={[ours, theirs]} />
            {lead && battle.status === 'playing' ? (
              <span className="text-xs text-dim">
                {battle.phase.charAt(0).toUpperCase()}
                {battle.phase.slice(1)} phase
              </span>
            ) : null}
          </span>
          <Players side={theirs} viewerId={viewerId} lead={lead} mirrored />
        </span>
        <span className="relative z-[2] mt-2 grid grid-cols-2 gap-2.5 @lg:gap-4">
          <Forces side={ours} />
          <Forces side={theirs} mirrored />
        </span>
        <span className="relative z-[2] mt-2.5 block border-t border-edge pt-2 text-2xs text-faint">
          {footer.map(([key, item], index) => (
            <span key={key}>
              {index ? <span className="px-1 text-runner-hi">·</span> : null}
              {item}
            </span>
          ))}
        </span>
        {lead && battle.status !== 'finished' ? (
          <span className="relative z-[2] mt-3 flex justify-center">
            <span className={buttonClass({ className: 'w-full @lg:w-auto' })}>
              {battle.status === 'playing' ? 'Resume battle' : 'Continue setup'}
            </span>
          </span>
        ) : null}
        {/* After the content, so a lookup for a side's mark finds the small one beside its army first. */}
        <Emblem side={ours} className="right-[calc(50%+1.875rem)] @lg:right-[calc(50%+2.625rem)]" />
        <Emblem side={theirs} className="left-[calc(50%+1.875rem)] @lg:left-[calc(50%+2.625rem)]" />
      </Link>
      {children ?? (
        <ChevronRight aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4.5 -translate-y-1/2 text-faint" />
      )}
    </article>
  )
}

/**
 * Where the game stands, under the score: live or unfinished with its round, or for a finished one how it ended, led
 * for a player of it by how it went for them.
 */
function Status({
  battle,
  viewerId,
  idle,
  sides,
}: {
  battle: Battle
  viewerId?: string
  idle: boolean
  sides: (SummarySide | undefined)[]
}) {
  const line = 'flex items-center gap-1.5 text-[0.6875rem] tracking-[0.12em] whitespace-nowrap uppercase'
  if (battle.status === 'setup') {
    const stage = battleStage('setup')
    return <span className={cn(line, stage.tint)}>{stage.name}</span>
  }
  if (battle.status === 'playing') {
    return idle ? (
      <span className={cn(line, 'text-faint')}>Unfinished · R{battle.round}</span>
    ) : (
      <span className={cn(line, battleStage('playing').tint)}>
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        Live · R{battle.round}
      </span>
    )
  }
  const drawn = !sides.some((side) => side && sideWon(battle, side.index))
  const reason = battle.result?.reason
  const ending =
    reason === 'conceded'
      ? `Conceded R${battle.round}`
      : reason === 'finished-early'
        ? `Ended R${battle.round}`
        : reason === 'reported'
          ? 'Score reported'
          : 'Final'
  const played = Boolean(viewerId && battle.playerIds.includes(viewerId))
  const stage = viewerStage(battle, viewerId)
  return (
    <span className={cn(line, 'text-faint')}>
      {played ? (
        <>
          <span className={cn('font-bold', stage.tint)}>{stage.name}</span> · {ending}
        </>
      ) : drawn ? (
        'Draw'
      ) : (
        ending
      )}
    </span>
  )
}

/** One side's players, each behind their avatar, with the rating the game moved and which of them is the reader. */
function Players({ side, viewerId, lead, mirrored = false }: { side?: SummarySide; viewerId?: string; lead: boolean; mirrored?: boolean }) {
  const seats = side?.seats ?? []
  const avatar = lead ? 'size-8 text-xs @lg:size-10 @lg:text-sm' : 'size-7 text-xs'
  const name = cn('truncate font-display font-bold uppercase', lead ? 'text-base @lg:text-[1.375rem]' : 'text-sm @lg:text-[1.0625rem]')
  const player = cn(
    'flex min-w-0 max-w-full flex-col gap-1 @lg:flex-row @lg:items-center @lg:gap-2',
    mirrored ? 'items-end @lg:flex-row-reverse' : 'items-start',
  )
  const line = cn('flex min-w-0 max-w-full items-center gap-1.5', mirrored && 'flex-row-reverse')
  if (!seats.length)
    return (
      <span className={cn('flex min-w-0 flex-col gap-1', mirrored && 'items-end')}>
        <span className={player}>
          <span className={cn('inline-grid shrink-0 place-items-center rounded-full bg-raised font-bold text-faint', avatar)}>?</span>
          <span className={cn(name, 'text-faint')}>Open seat</span>
        </span>
      </span>
    )
  return (
    <span className={cn('flex min-w-0 flex-col gap-1', mirrored && 'items-end')}>
      {seats.map(({ player: { id, name: playerName, image }, ratingChange }) => (
        <span key={id || playerName} className={player}>
          <PlayerAvatar name={playerName} image={image} className={avatar} />
          <span className={line}>
            <span className={name}>{playerName}</span>
            {ratingChange !== null ? <RatingChange change={ratingChange} /> : null}
            {viewerId && id === viewerId ? <span className="shrink-0 text-3xs tracking-[0.1em] text-faint uppercase">You</span> : null}
          </span>
        </span>
      ))}
    </span>
  )
}

/** What one side brought: each army behind its faction's mark, the primary it plays, and its detachments. */
function Forces({ side, mirrored = false }: { side?: SummarySide; mirrored?: boolean }) {
  const seats = side?.seats ?? []
  const frame = cn('flex min-w-0 flex-col gap-px text-xs @lg:text-sm', mirrored && 'items-end text-right')
  if (!seats.length) return <span className={cn(frame, 'text-faint')}>Waiting for an opponent</span>
  const mission = seats.find((seat) => seat.mission)?.mission
  const detachments = seats.flatMap((seat) => seat.detachments)
  return (
    <span className={frame}>
      {seats.map(({ player, army, faction }) => (
        <span key={player.id || player.name} className={cn('flex min-w-0 max-w-full items-center gap-1.5', mirrored && 'flex-row-reverse')}>
          {faction ? <FactionMark faction={faction} className="size-4" /> : null}
          <span className={cn('truncate', faction || army ? 'text-bone' : 'text-faint')}>
            {faction?.displayName ?? army ?? 'List not attached'}
          </span>
        </span>
      ))}
      {mission ? <span className={cn('text-2xs font-semibold tracking-label uppercase', missionTint(mission))}>{mission}</span> : null}
      {detachments.length ? <span className="text-dim">{detachments.join(' · ')}</span> : null}
    </span>
  )
}

/** A side's faction emblem, large and faint behind the card, facing the other side's across the score. */
function Emblem({ side, className }: { side?: SummarySide; className: string }) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  if (!faction) return null
  return (
    <span aria-hidden className={cn('pointer-events-none absolute top-1/2 z-[1] -translate-y-1/2 opacity-[0.09]', className)}>
      <FactionMark faction={faction} edition={null} className="size-24 @lg:size-32" />
    </span>
  )
}

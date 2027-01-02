import { Fragment, type ReactNode, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { pointsLabel } from '../../../core/battleFormat'
import { factionColour } from '../../../core/factionColours'
import { battleStage, sideLost, sideWon, viewerStage } from '../../battleStage'
import { deploymentName, readerSides, type SummarySide } from '../../battleSummary'
import { TimeAgo } from '../../components/TimeAgo'
import { deploymentsQuery, gameReferencesQuery } from '../../queries'
import { FactionMark } from '../../components/FactionMark'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { RatingChange } from '../../components/RatingChange'
import { nameColour } from '../../playerName'
import { DispositionChip, dispositionIn } from '../battle/setup/chrome'
import { beingPlayed, type Battle } from './battle'
import { useMinuteClock } from '../../minuteClock'

/** The server's frame dates a battle plainly and calls nothing unfinished. */
export function useBattleWhen(battle: Battle) {
  const now = useMinuteClock()
  const idle = now !== null && battle.status === 'playing' && !beingPlayed(battle, now)
  const text = <TimeAgo at={battle.lastActivity} />
  return {
    idle,
    when: idle ? (
      <span data-battle-idle className="text-discarded">
        {text}
      </span>
    ) : (
      text
    ),
  }
}

function rim(side?: SummarySide) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  return faction
    ? `color-mix(in oklab, ${factionColour(faction.slug, faction.displayName)} calc(25% + var(--rim-lift)), var(--color-edge))`
    : 'color-mix(in oklab, var(--color-runner-hi) var(--rim-lift), var(--color-edge))'
}

/** Said in full, since a concession can hand the win to the lower score; a game played out needs no word. */
function endingOf({ result, round }: Battle) {
  if (result?.reason === 'conceded') return `Conceded in round ${round}`
  if (result?.reason === 'finished-early') return `Ended early in round ${round}`
  return result?.reason === 'reported' ? 'Score reported' : null
}

/**
 * The battle page moves a colour that clashes with another player's; a card doesn't, so a list never shows
 * one player in two colours.
 */
export function BattleCard({
  battle,
  viewerId,
  label,
  ref,
  children,
}: {
  battle: Battle
  viewerId?: string
  label?: string
  ref?: Ref<HTMLElement>
  children?: ReactNode
}) {
  const { idle, when } = useBattleWhen(battle)
  // The feed names the battlefield itself; only a battle read without the rules, or cached before it did, looks it up.
  const { data: deployments } = useQuery({
    ...deploymentsQuery(),
    enabled: battle.deploymentId !== null && battle.battlefield === undefined,
  })
  const [ours, theirs] = readerSides(battle, viewerId)
  const lost = (side?: SummarySide) => side !== undefined && sideLost(battle, side.index)
  const size = battle.settings.manual ? 'Scored by hand' : battle.settings.limit ? pointsLabel(battle.settings.limit) : null
  const battlefield = battle.battlefield !== undefined ? battle.battlefield : deploymentName(battle.deploymentId, deployments)
  const facts = Object.entries({ label, ending: idle ? `Round ${battle.round}` : endingOf(battle), when, size, battlefield }).filter(
    ([, fact]) => fact,
  )
  return (
    <article
      ref={ref}
      data-gate={battle.status === 'playing' ? 'current' : battle.status === 'setup' ? 'pending' : undefined}
      // A hovered card rises over its neighbour in a `card-stack`, so its lifted rule shows on both edges,
      // and inside a `phone-bleed` the card pads only what its link's own padding leaves of the gutter.
      className="group relative min-w-0 overflow-hidden border-y border-transparent px-(--card-bleed) [--card-bleed:max(0px,calc(var(--phone-bleed,0px)-var(--spacing)*3))] [--card-fill:var(--color-void)] transition-[--card-fill,--rim-lift] hover:z-1 hover:[--card-fill:var(--color-panel)] hover:[--rim-lift:20%]"
      style={{
        background: [
          'linear-gradient(var(--card-fill), var(--card-fill)) padding-box',
          `linear-gradient(105deg, ${rim(ours)}, var(--color-edge) 45% 55%, ${rim(theirs)}) border-box`,
        ].join(', '),
      }}
    >
      <Link
        to="/battles/$token"
        params={{ token: battle.token }}
        data-battle-status={battle.status}
        className="@container relative isolate block min-w-0 px-3 pt-3 pb-2.5 @lg:px-3.5"
      >
        <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-x-2 @md:gap-x-3">
          <Side side={ours} viewerId={viewerId} />
          <span className="flex min-w-18 flex-col items-center gap-1 self-center @md:min-w-28">
            <Status battle={battle} viewerId={viewerId} idle={idle} sides={[ours, theirs]} />
            {battle.status === 'setup' ? (
              <span className="figure text-2xl leading-none text-faint @md:text-3xl">vs</span>
            ) : (
              <span className="figure text-[1.75rem] leading-none whitespace-nowrap @md:text-4xl">
                <span className={cn(lost(ours) && 'text-faint')}>{ours?.score ?? 0}</span>
                <span className="text-faint">–</span>
                <span className={cn(lost(theirs) && 'text-faint')}>{theirs?.score ?? 0}</span>
              </span>
            )}
          </span>
          <Side side={theirs} viewerId={viewerId} mirrored />
        </span>
        {/* Clear of the chevron or actions button on both sides, so it stays centred under the score. */}
        <span className="mt-2 block px-7 text-center text-2xs text-balance text-faint">
          {facts.map(([key, fact], at) => (
            <Fragment key={key}>
              {at ? ' · ' : null}
              <span className="inline-block max-w-full truncate align-bottom">{fact}</span>
            </Fragment>
          ))}
        </span>
        {/* After the content, so a lookup for a side's mark finds the small one beside its army first. */}
        <Emblem side={ours} className="right-[calc(50%+3rem)] @md:right-[calc(50%+4.5rem)]" />
        <Emblem side={theirs} className="left-[calc(50%+3rem)] @md:left-[calc(50%+4.5rem)]" />
      </Link>
      {children ?? (
        <ChevronRight
          aria-hidden
          className="pointer-events-none absolute right-[calc(--spacing(2.5)+var(--card-bleed))] bottom-2 size-4.5 text-faint"
        />
      )}
    </article>
  )
}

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
  const line = 'flex items-center gap-1.5 text-xs leading-tight whitespace-nowrap'
  if (battle.status === 'setup') {
    const stage = battleStage('setup')
    return <span className={cn(line, 'font-semibold', stage.tint)}>{stage.name}</span>
  }
  if (battle.status === 'playing') {
    return idle ? (
      <span className={cn(line, 'text-dim')}>Unfinished</span>
    ) : (
      <span className={cn(line, 'font-semibold', battleStage('playing').tint)}>
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
        <span className="sr-only">{battleStage('playing').name}, </span>
        Round {battle.round}
      </span>
    )
  }
  const played = Boolean(viewerId && battle.playerIds.includes(viewerId))
  const drawn = !sides.some((side) => side && sideWon(battle, side.index))
  const stage = viewerStage(battle, viewerId)
  return played ? (
    <span className={cn(line, 'font-bold', stage.tint)}>{stage.name}</span>
  ) : (
    <span className={cn(line, 'text-dim')}>{drawn ? 'Draw' : 'Final'}</span>
  )
}

export function useSideDisposition(side?: SummarySide) {
  const disposed = side?.seats.find((seat) => seat.disposition)
  // The feed names the disposition; the game references are only for a battle that came without its name.
  const { data: references } = useQuery({ ...gameReferencesQuery(), enabled: disposed?.dispositionName === undefined && !!disposed })
  if (!disposed?.disposition || disposed.dispositionName === undefined) return dispositionIn(references, disposed?.disposition)
  return disposed.dispositionName ? { id: disposed.disposition, name: disposed.dispositionName } : null
}

function Side({ side, viewerId, mirrored = false }: { side?: SummarySide; viewerId?: string; mirrored?: boolean }) {
  const seats = side?.seats ?? []
  const disposition = useSideDisposition(side)
  const frame = cn('flex min-w-0 flex-col gap-0.5', mirrored ? 'items-end text-right' : 'items-start')
  const line = cn('flex max-w-full min-w-0 items-center gap-x-1.5', mirrored && 'flex-row-reverse')
  const avatar = 'size-5 text-3xs'
  const name = 'truncate text-[0.9375rem] leading-tight font-bold @md:text-base'
  if (!seats.length)
    return (
      <span className={frame}>
        <span className={line}>
          <span className={cn('inline-grid shrink-0 place-items-center rounded-full bg-raised font-bold text-faint', avatar)}>?</span>
          <span className={cn(name, 'text-faint')}>Open seat</span>
        </span>
        <span className="text-xs leading-tight text-faint">Waiting for an opponent</span>
      </span>
    )
  // Teammates who brought the same army and detachments read as one line, not the same line twice.
  const armies = [
    ...new Map(
      seats.map(({ army, faction, detachments }) => {
        const title = faction?.displayName ?? army ?? 'List not attached'
        return [[title, ...detachments].join(' · '), { title, detachments, faction, listed: Boolean(faction || army) }]
      }),
    ),
  ]
  return (
    <span className={frame}>
      {/* A team shares a line where there is room, and takes one each on a phone so neither name is cut. */}
      <span
        className={cn(
          'flex max-w-full min-w-0 flex-col gap-0.5 @md:flex-row @md:flex-wrap @md:gap-x-3',
          mirrored ? 'items-end @md:justify-end' : 'items-start',
        )}
      >
        {seats.map(({ player: { id, name: playerName, image, colour }, ratingChange }) => (
          <span key={id || playerName} className={line}>
            <PlayerAvatar name={playerName} image={image} className={avatar} />
            {/* The rating takes a line of its own rather than cut the name. */}
            <span className={cn('flex min-w-0 flex-wrap items-center gap-x-1.5', mirrored && 'flex-row-reverse')}>
              <span className={cn(name, 'max-w-full')} style={id ? nameColour({ id, colour }) : undefined}>
                {viewerId && id === viewerId ? 'You' : playerName}
              </span>
              {ratingChange !== null ? <RatingChange change={ratingChange} /> : null}
            </span>
          </span>
        ))}
      </span>
      {armies.map(([key, { title, detachments, faction, listed }]) => (
        <span key={key} className={cn(line, 'text-xs leading-tight', listed ? 'text-dim' : 'text-faint')}>
          {faction ? <FactionMark faction={faction} className="size-3.5" /> : null}
          <span className="truncate">
            {title}
            {detachments.length ? <span className="@max-md:hidden"> · {detachments.join(' · ')}</span> : null}
          </span>
        </span>
      ))}
      <DispositionChip disposition={disposition} className="mt-1" />
    </span>
  )
}

function Emblem({ side, className }: { side?: SummarySide; className: string }) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  if (!faction) return null
  return (
    <span aria-hidden className={cn('pointer-events-none absolute top-1/2 -z-10 -translate-y-1/2 opacity-[0.09]', className)}>
      <FactionMark faction={faction} art edition={null} className="size-20 @md:size-24" />
    </span>
  )
}

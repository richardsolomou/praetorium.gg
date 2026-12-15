import { useSyncExternalStore, type ReactNode, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { pointsLabel } from '../../../core/battle'
import { factionColour } from '../../../core/factionColours'
import { playerColour, sideColour } from '../../../core/playerColours'
import { battleStage, sideLost, sideWon, viewerStage } from '../../battleStage'
import { deploymentName, summarySides, type SummarySide } from '../../battleSummary'
import { formatAgo, useDateFormatting } from '../../dates'
import { deploymentsQuery, gameReferencesQuery } from '../../queries'
import { FactionMark } from '../../components/FactionMark'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { RatingChange } from '../../components/RatingChange'
import { dispositionTag } from '../../components/rosterSetup'
import { dispositionIn } from '../battle/setup/chrome'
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

/**
 * When a battle was last played, relative to the reader's clock, and whether a game in progress has gone quiet long
 * enough to call unfinished rather than live. The server's frame dates it plainly and calls nothing unfinished.
 */
export function useBattleWhen(battle: Battle, sample = false) {
  const ticked = useMinuteClock()
  // A made-up game has no real time to be measured from, so it reads as the server frame does in the browser too.
  const now = sample ? null : ticked
  const { date } = useDateFormatting()
  const idle = now !== null && battle.status === 'playing' && now - battle.lastActivity >= UNFINISHED_AFTER
  const text = now !== null ? formatAgo(battle.lastActivity, now) : date(battle.lastActivity)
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

/**
 * A side's rim on its card: its first army's faction colour, softened into the card's edge, or the plain edge without one.
 * Hovering lifts it as it lifts a roster card's: 20 more points of the colour, or of the hovered-border grey.
 */
function rim(side?: SummarySide) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  return faction
    ? `color-mix(in oklab, ${factionColour(faction.slug, faction.displayName)} calc(25% + var(--rim-lift)), var(--color-edge))`
    : 'color-mix(in oklab, var(--color-runner-hi) var(--rim-lift), var(--color-edge))'
}

/** The battle's sides with the reader's first, so a game they sat in always reads from their side. */
export function readerSides(battle: Battle, viewerId?: string) {
  const sides = summarySides(battle)
  return sides[1]?.seats.some(({ player }) => player.id === viewerId) ? [sides[1], sides[0]] : sides
}

/**
 * One battle as a card: each side's players and armies facing the other across the score, the faction emblems faint
 * behind them, and under each side its armies with their detachments and the side's force disposition.
 * A footer says what it was played for, when, at what size and on which battlefield.
 *
 * A battle the viewer sat in reads from their side, and once finished says how it went for them before how it ended.
 *
 * `children` sits beside the link, for the actions menu a list puts on its own battles; without it the card shows a
 * chevron. `lead` is the home page's game waiting on the reader: the same card with the phase it stands in. `compact` is
 * the short form for lists that only point at battles: no footer, and when it was played under the status.
 *
 * Each player's name reads in their own colour, the one they chose or the one picked from their id, so a player looks the
 * same on every card. The battle page moves a colour that clashes with another player's; a card doesn't, so a list never
 * shows one player in two colours.
 */
export function BattleCard({
  battle,
  viewerId,
  label,
  lead = false,
  compact = false,
  ref,
  children,
  sample = false,
}: {
  battle: Battle
  viewerId?: string
  /** What the battle was played for, leading the footer, where a list holds battles of more than one kind. */
  label?: string
  lead?: boolean
  /** The short form for lists that only point at a battle: the sides, the score, and when it was played. */
  compact?: boolean
  ref?: Ref<HTMLElement>
  children?: ReactNode
  /** A made-up battle, as the home showcase shows one: it has no page to open. */
  sample?: boolean
}) {
  const { idle, when } = useBattleWhen(battle, sample)
  // The feed names the battlefield itself; only a battle read without the rules, or cached before it did, looks it up.
  const { data: deployments } = useQuery({
    ...deploymentsQuery(),
    enabled: battle.deploymentId !== null && battle.battlefield === undefined,
  })
  const [ours, theirs] = readerSides(battle, viewerId)
  const lost = (side?: SummarySide) => side !== undefined && sideLost(battle, side.index)
  const size = battle.settings.manual ? 'Manual tracking' : battle.settings.limit ? pointsLabel(battle.settings.limit) : null
  const battlefield = battle.battlefield !== undefined ? battle.battlefield : deploymentName(battle.deploymentId, deployments)
  const frame = cn('@container relative block min-w-0 pl-3 @lg:pl-3.5', compact ? 'py-2 pr-9' : 'pt-2.5 pr-3 pb-2 @lg:pr-3.5')
  const content = (
    <>
      {/*
       * Narrow, as on a phone, the card reads like a scoreboard: where the game stands on top, then a row per side
       * with its score at the end. From @md the sides face each other across the score. The middle's wrappers are
       * `contents` while narrow, so the score's numbers and the status land in the grid's own cells.
       */}
      <span
        className={cn(
          "relative z-[2] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 [grid-template-areas:'st_st'_'a_sa'_'b_sb']",
          "@md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @md:items-start @md:gap-y-0 @md:[grid-template-areas:'a_mid_b'] @lg:gap-x-3",
        )}
      >
        <Side side={ours} viewerId={viewerId} className="[grid-area:a]" />
        <span
          className={cn(
            'contents @md:flex @md:flex-col @md:items-center @md:gap-0.5 @md:self-center @md:[grid-area:mid]',
            !compact && '@md:min-w-19 @lg:min-w-24',
          )}
        >
          {battle.status === 'setup' ? (
            <span className={cn('figure hidden leading-none text-faint @md:inline', compact ? 'text-base' : 'text-lg @lg:text-xl')}>
              vs
            </span>
          ) : (
            <span
              className={cn(
                'figure contents leading-none whitespace-nowrap @md:block',
                compact ? 'text-lg @md:text-xl' : 'text-xl @md:text-[1.375rem] @lg:text-[1.625rem]',
              )}
            >
              <span className={cn('text-right [grid-area:sa]', lost(ours) && 'text-faint')}>{ours?.score ?? 0}</span>
              <span className="hidden px-1 align-[0.2em] text-[0.65em] text-faint @md:inline">–</span>
              <span className={cn('text-right [grid-area:sb]', lost(theirs) && 'text-faint')}>{theirs?.score ?? 0}</span>
            </span>
          )}
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 [grid-area:st] @md:flex-col @md:gap-0.5">
            <Status battle={battle} viewerId={viewerId} idle={idle} sides={[ours, theirs]} />
            {lead && battle.status === 'playing' ? (
              <span className="text-2xs text-dim">
                {battle.phase.charAt(0).toUpperCase()}
                {battle.phase.slice(1)} phase
              </span>
            ) : null}
            {compact ? (
              <span className="truncate text-2xs text-faint">
                {label ? (
                  <>
                    {label}
                    <span className="px-1 text-runner-hi">·</span>
                  </>
                ) : null}
                {when}
              </span>
            ) : null}
          </span>
        </span>
        <Side side={theirs} viewerId={viewerId} mirrored className="[grid-area:b]" />
      </span>
      {compact ? null : (
        /*
         * Spread across the card in the sides' own columns, so the size sits under the score. Only the right column
         * clears the chevron or actions button, so the middle stays centred on the card. Narrow, the facts wrap as they fit.
         */
        <span className="relative z-[2] mt-2 flex flex-wrap gap-x-4 pr-8 text-2xs text-faint @md:grid @md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] @md:gap-x-3 @md:pr-0">
          <span className="min-w-0 truncate">
            {label ? (
              <>
                {label}
                <span className="px-1 text-runner-hi">·</span>
              </>
            ) : null}
            {when}
          </span>
          {size ? <span className="text-center whitespace-nowrap">{size}</span> : <span className="hidden @md:block" />}
          {battlefield ? <span className="min-w-0 truncate @md:pr-8 @md:text-right">{battlefield}</span> : null}
        </span>
      )}
      {/* After the content, so a lookup for a side's mark finds the small one beside its army first. */}
      <Emblem
        side={ours}
        compact={compact}
        className="top-[40%] right-8 @md:top-1/2 @md:right-[calc(50%+4rem)] @lg:right-[calc(50%+6rem)]"
      />
      <Emblem
        side={theirs}
        compact={compact}
        className="top-[75%] right-8 @md:top-1/2 @md:right-auto @md:left-[calc(50%+4rem)] @lg:left-[calc(50%+6rem)]"
      />
    </>
  )
  return (
    <article
      ref={ref}
      data-gate={battle.status === 'playing' ? 'current' : battle.status === 'setup' ? 'pending' : undefined}
      // The rules above and below are the two armies' colours meeting in the edge between them; the fill under them keeps
      // the hover. A hovered card rises over its neighbour in a `card-stack`, so its lifted rule shows on both edges.
      // Inside a `phone-bleed`, the card pads only what its link's own padding leaves of the gutter, so the text meets it.
      className="group relative min-w-0 overflow-hidden border-y border-transparent px-(--card-bleed) [--card-bleed:max(0px,calc(var(--phone-bleed,0px)-var(--spacing)*3))] [--card-fill:var(--color-void)] transition-[--card-fill,--rim-lift] hover:z-1 hover:[--card-fill:var(--color-panel)] hover:[--rim-lift:20%]"
      style={{
        background: [
          'linear-gradient(var(--card-fill), var(--card-fill)) padding-box',
          `linear-gradient(105deg, ${rim(ours)}, var(--color-edge) 45% 55%, ${rim(theirs)}) border-box`,
        ].join(', '),
      }}
    >
      {sample ? (
        <div className={frame}>{content}</div>
      ) : (
        <Link
          to="/battles/$token"
          params={{ token: battle.token }}
          data-battle-status={battle.status}
          // A compact card's right padding clears the chevron beside it; a full card keeps its chevron or actions button
          // in the footer's corner, so only the footer makes room for it.
          className={frame}
        >
          {content}
        </Link>
      )}
      {sample
        ? null
        : (children ?? (
            <ChevronRight
              aria-hidden
              className={cn(
                'pointer-events-none absolute right-[calc(--spacing(2.5)+var(--card-bleed))] size-4.5 text-faint',
                compact ? 'top-1/2 -translate-y-1/2' : 'bottom-2',
              )}
            />
          ))}
    </article>
  )
}

/**
 * Where the game stands, under the score: live or unfinished with its round, or for a finished one how it ended, led
 * for a player of it by how it went for them.
 */
export function Status({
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

/**
 * One side of a card: its players behind their avatars, with the rating the game moved and which is the reader, then
 * each army behind its faction's mark with its detachments, and the side's force disposition: at the end of the last
 * army's line when narrow, on its own line from @md.
 */
function Side({
  side,
  viewerId,
  mirrored = false,
  className,
}: {
  side?: SummarySide
  viewerId?: string
  mirrored?: boolean
  className: string
}) {
  const seats = side?.seats ?? []
  const disposed = seats.find((seat) => seat.disposition)
  // As with the battlefield, the feed names the disposition, so a card lays out once; the game references are only for
  // a battle that came without its name.
  const { data: references } = useQuery({ ...gameReferencesQuery(), enabled: disposed?.dispositionName === undefined && !!disposed })
  // Only a side facing the other across the score mirrors; stacked, as on a phone, both read from the left.
  const frame = cn('flex min-w-0 flex-col gap-0.5', mirrored && '@md:items-end @md:text-right', className)
  const line = cn('flex min-w-0 max-w-full items-center gap-1.5', mirrored && '@md:flex-row-reverse')
  const avatar = 'size-5 text-3xs'
  const name = 'truncate text-sm font-semibold @lg:text-[0.9375rem]'
  if (!seats.length)
    return (
      <span className={frame}>
        <span className={line}>
          <span className={cn('inline-grid shrink-0 place-items-center rounded-full bg-raised font-bold text-faint', avatar)}>?</span>
          <span className={cn(name, 'text-faint')}>Open seat</span>
        </span>
        <span className="text-xs text-faint">Waiting for an opponent</span>
      </span>
    )
  const disposition =
    disposed?.disposition && disposed.dispositionName !== undefined
      ? disposed.dispositionName
        ? { id: disposed.disposition, name: disposed.dispositionName }
        : null
      : dispositionIn(references, disposed?.disposition)
  // Teammates who brought the same army and detachments read as one line, not the same line twice.
  const armies = [
    ...new Map(
      seats.map(({ army, faction, detachments }) => {
        const text = [faction?.displayName ?? army ?? 'List not attached', ...detachments].join(' · ')
        return [text, { text, faction, listed: Boolean(faction || army) }]
      }),
    ).values(),
  ]
  return (
    <span className={frame}>
      {seats.map(({ player: { id, name: playerName, image, colour }, ratingChange }) => (
        <span key={id || playerName} className={line}>
          <PlayerAvatar name={playerName} image={image} className={avatar} />
          <span className={name} style={id ? { color: sideColour(playerColour({ id, colour })).text } : undefined}>
            {playerName}
          </span>
          {ratingChange !== null ? <RatingChange change={ratingChange} /> : null}
          {viewerId && id === viewerId ? <span className="shrink-0 text-3xs tracking-[0.1em] text-faint uppercase">You</span> : null}
        </span>
      ))}
      {armies.map(({ text, faction, listed }, index) => (
        <span key={text} className={cn(line, 'text-xs @lg:text-[0.8125rem]', listed ? 'text-dim' : 'text-faint')}>
          {faction ? <FactionMark faction={faction} className="size-3.5" /> : null}
          <span className="truncate">{text}</span>
          {/* Narrow, the side's disposition ends its last army line, so a stacked card stays short; the army gives way first. */}
          {disposition && index === armies.length - 1 ? (
            <span data-disposition={disposition.id} className={cn(dispositionTag(disposition.id), '@md:hidden')}>
              {disposition.name}
            </span>
          ) : null}
        </span>
      ))}
      {/* From @md the side has the room to give its disposition a line of its own. */}
      {disposition ? (
        <span data-disposition={disposition.id} className={cn(dispositionTag(disposition.id), 'mt-0.5 hidden w-fit @md:block')}>
          {disposition.name}
        </span>
      ) : null}
    </span>
  )
}

/** A side's faction emblem, faint behind the card, facing the other side's across the score. */
function Emblem({ side, compact, className }: { side?: SummarySide; compact: boolean; className: string }) {
  const faction = side?.seats.find((seat) => seat.faction)?.faction
  if (!faction) return null
  return (
    <span aria-hidden className={cn('pointer-events-none absolute top-1/2 z-[1] -translate-y-1/2 opacity-[0.05]', className)}>
      <FactionMark faction={faction} edition={null} className={compact ? 'size-14 @lg:size-16' : 'size-16 @md:size-20 @lg:size-24'} />
    </span>
  )
}

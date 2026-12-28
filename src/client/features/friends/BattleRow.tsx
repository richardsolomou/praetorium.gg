import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { sideLost, viewerStage } from '../../battleStage'
import type { SummarySide } from '../../battleSummary'
import { AvatarStack } from '../../components/AvatarStack'
import { FactionMark } from '../../components/FactionMark'
import { dispositionTag } from '../../components/rosterSetup'
import { formatList } from '../../text'
import type { Battle } from '../battles/battle'
import { readerSides, useBattleWhen, useSideDisposition } from '../battles/BattleCard'

const playersOf = (side?: SummarySide) => (side?.seats ?? []).map(({ player }) => player)

const namesOf = (side: SummarySide | undefined, viewerId?: string) =>
  formatList(playersOf(side).map(({ id, name }) => (viewerId && id === viewerId ? 'You' : name))) || 'Open seat'

function Avatars({ side, className }: { side?: SummarySide; className: string }) {
  return playersOf(side).map((player) => <AvatarStack key={player.id || player.name} people={[player]} className={className} />)
}

/** What the side fielded and its disposition; teammates with one faction between them name it once. */
function Army({ side, className }: { side?: SummarySide; className?: string }) {
  const disposition = useSideDisposition(side)
  const factions = [...new Map((side?.seats ?? []).flatMap(({ faction }) => (faction ? [[faction.slug, faction] as const] : []))).values()]
  if (!factions.length && !disposition) return null
  return (
    <span className={cn('flex max-w-full min-w-0 items-center gap-1.5 text-xs text-dim', className)}>
      {factions.map((faction) => (
        <span key={faction.slug} className="flex min-w-0 items-center gap-1.5">
          <FactionMark faction={faction} edition={null} className="size-3.5" />
          <span className="truncate">{faction.displayName}</span>
        </span>
      ))}
      {disposition ? (
        <span data-disposition={disposition.id} className={dispositionTag(disposition.id)}>
          {disposition.name}
        </span>
      ) : null}
    </span>
  )
}

export const CARD = 'part block px-3 py-2.5 transition-colors hover:bg-raised'

export function CardHeading({ label, className, children }: { label: ReactNode; className: string; children: ReactNode }) {
  return (
    <span className="flex items-baseline justify-between gap-3 text-xs">
      <span className={cn('flex shrink-0 items-center gap-1.5 font-bold', className)}>{label}</span>
      <span className="min-w-0 truncate text-dim">{children}</span>
    </span>
  )
}

/** A battle still under way as a scoreboard; `detail` says what it belongs to, and `armies` adds what each side fielded. */
export function LiveCard({
  battle,
  detail,
  viewerId,
  armies = false,
}: {
  battle: Battle
  detail?: string
  viewerId?: string
  armies?: boolean
}) {
  const { idle, when } = useBattleWhen(battle)
  const [ours, theirs] = readerSides(battle, viewerId)
  const playing = battle.status === 'playing'
  const side = (one: SummarySide | undefined, mirrored = false) => (
    <span className={cn('flex min-w-0 flex-col gap-1', mirrored && 'items-end text-right')}>
      <span className="flex gap-1">
        <Avatars side={one} className="size-7 text-2xs" />
      </span>
      <span className="max-w-full truncate text-xs font-semibold text-bone/85">{namesOf(one, viewerId)}</span>
      {armies ? <Army side={one} className={cn('flex-wrap gap-y-1', mirrored && 'justify-end')} /> : null}
    </span>
  )
  return (
    <Link to="/battles/$token" params={{ token: battle.token }} data-battle-status={battle.status} className={CARD}>
      <CardHeading
        className={playing && !idle ? 'text-parchment' : 'text-dim'}
        label={
          playing && !idle ? (
            <>
              <span aria-hidden className="size-1.5 rounded-full bg-current" /> Playing now · R{battle.round}
            </>
          ) : playing ? (
            `Unfinished · R${battle.round}`
          ) : (
            'Setting up'
          )
        }
      >
        {detail ?? when}
      </CardHeading>
      <span className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        {side(ours)}
        {playing ? (
          <span className="figure text-3xl leading-none">
            {ours?.score ?? 0}
            <span className="px-1 text-faint">–</span>
            {theirs?.score ?? 0}
          </span>
        ) : (
          <span className="figure text-xl leading-none text-faint">vs</span>
        )}
        {side(theirs, true)}
      </span>
    </Link>
  )
}

/** A finished battle as a line for each side with its score, the reader's first. */
export function BattleRow({ battle, label, viewerId }: { battle: Battle; label?: string; viewerId?: string }) {
  const { when } = useBattleWhen(battle)
  const sides = readerSides(battle, viewerId).filter((side) => side !== undefined)
  const played = Boolean(viewerId && battle.playerIds.includes(viewerId))
  const stage = viewerStage(battle, viewerId)
  return (
    <Link
      to="/battles/$token"
      params={{ token: battle.token }}
      data-battle-status={battle.status}
      className="block bleed-px-2 py-2.5 transition-colors hover:bg-raised"
    >
      <span className="flex items-baseline gap-1.5 text-xs text-faint">
        {battle.status !== 'finished' ? (
          <span className="font-bold text-dim">{battle.status === 'setup' ? 'Never started' : 'Not finished'}</span>
        ) : played ? (
          <span className={cn('font-bold', stage.tint)}>{stage.name}</span>
        ) : null}
        {label ? <span className="min-w-0 truncate">{label}</span> : null}
        <span className="ml-auto shrink-0">{when}</span>
      </span>
      {sides.map((side) => (
        <span key={side.index} className="mt-1.5 flex min-w-0 items-center gap-2">
          <span className="flex shrink-0 -space-x-1.5">
            <Avatars side={side} className="size-6 text-3xs" />
          </span>
          <span className="max-w-[60%] shrink-0 truncate text-sm font-semibold">{namesOf(side, viewerId)}</span>
          <Army side={side} className="flex-1" />
          {battle.status === 'setup' ? null : (
            <span className={cn('figure ml-auto shrink-0 text-lg leading-none', sideLost(battle, side.index) && 'text-faint')}>
              {side.score}
            </span>
          )}
        </span>
      ))}
    </Link>
  )
}

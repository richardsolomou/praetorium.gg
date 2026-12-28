import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { sideLost, viewerStage } from '../../battleStage'
import type { SummarySide } from '../../battleSummary'
import { AvatarStack } from '../../components/AvatarStack'
import { FactionMark } from '../../components/FactionMark'
import { dispositionTag } from '../../components/rosterSetup'
import { formatList } from '../../text'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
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
          <span className={cn('truncate', playersOf(side).length > 1 && 'max-sm:sr-only')}>{faction.displayName}</span>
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

/** The factions that met, faint behind the row, the reader's on the left; a phone has room for the other alone. */
function Emblems({ sides }: { sides: readonly SummarySide[] }) {
  return (
    <span aria-hidden className="absolute inset-y-0 right-12 -z-10 flex items-center gap-10 opacity-10 sm:right-16">
      {sides.map((side) => {
        const faction = side.seats.find((seat) => seat.faction)?.faction
        return faction ? <FactionMark key={side.index} faction={faction} edition={null} className="size-28 max-sm:not-last:hidden" /> : null
      })}
    </span>
  )
}

/** A battle as a line for each side with its score, the reader's first. */
export function BattleRow({ battle, label, viewerId }: { battle: Battle; label?: string; viewerId?: string }) {
  const { idle, when } = useBattleWhen(battle)
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const sides = readerSides(battle, viewerId).filter((side) => side !== undefined)
  const played = Boolean(viewerId && battle.playerIds.includes(viewerId))
  const stage = viewerStage(battle, viewerId)
  return (
    <Link
      to="/battles/$token"
      params={{ token: battle.token }}
      data-battle-status={battle.status}
      className="relative isolate block overflow-hidden bleed-px-2 py-2.5 transition-colors hover:bg-raised"
    >
      <Emblems sides={sides} />
      <span className="flex items-baseline gap-1.5 text-xs text-faint">
        {battle.status === 'setup' ? (
          <span className="font-bold text-dim">{underWay(battle, since) ? 'Setting up' : 'Never started'}</span>
        ) : battle.status === 'playing' ? (
          <span className={cn('font-bold', idle ? 'text-dim' : 'text-parchment')}>
            {idle ? 'Not finished' : 'Playing now'} · R{battle.round}
          </span>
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
          <span className={cn('truncate text-sm font-semibold', side.seats.length > 1 ? 'min-w-0' : 'max-w-[35%] shrink-0 sm:max-w-[45%]')}>
            {namesOf(side, viewerId)}
          </span>
          <Army side={side} className={side.seats.length > 1 ? 'shrink-0' : 'flex-1'} />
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

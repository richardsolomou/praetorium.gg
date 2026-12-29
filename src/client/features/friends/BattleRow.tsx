import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { sideLost, viewerStage } from '../../battleStage'
import type { SummarySide } from '../../battleSummary'
import { FactionMark } from '../../components/FactionMark'
import { nameColour } from '../../playerName'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import { readerSides, useBattleWhen } from '../battles/BattleCard'

/** Who played a side over what they fielded; teammates with one faction between them name it once. */
function Side({ side, viewerId, className }: { side?: SummarySide; viewerId?: string; className?: string }) {
  const seats = side?.seats ?? []
  const factions = [...new Map(seats.flatMap(({ faction }) => (faction ? [[faction.slug, faction] as const] : []))).values()]
  return (
    <span className={cn('flex min-w-0 flex-col', className)}>
      <span className="max-w-full truncate text-sm font-semibold">
        {seats.length
          ? seats.map(({ player }, at) => (
              <span key={player.id || player.name}>
                {at ? <span className="font-normal text-dim"> & </span> : null}
                <span style={nameColour(player)}>{viewerId && player.id === viewerId ? 'You' : player.name}</span>
              </span>
            ))
          : 'Open seat'}
      </span>
      {factions.length ? (
        <span className="flex max-w-full min-w-0 items-center gap-1.5 text-xs text-dim">
          {factions.map((faction) => (
            <span key={faction.slug} className="flex min-w-0 items-center gap-1">
              <FactionMark faction={faction} edition={null} className="size-3.5 shrink-0" />
              <span className={cn('truncate', factions.length > 1 && 'max-sm:sr-only')}>{faction.displayName}</span>
            </span>
          ))}
        </span>
      ) : null}
    </span>
  )
}

/** A battle on one line, the reader's side first, whatever it was part of: `label` says that. */
export function BattleRow({ battle, label, viewerId }: { battle: Battle; label?: string; viewerId?: string }) {
  const { idle, when } = useBattleWhen(battle)
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const [one, other] = readerSides(battle, viewerId)
  const played = Boolean(viewerId && battle.playerIds.includes(viewerId))
  const stage = viewerStage(battle, viewerId)
  const score = (side?: SummarySide) => <span className={cn(side && sideLost(battle, side.index) && 'text-faint')}>{side?.score ?? 0}</span>
  return (
    <Link
      to="/battles/$token"
      params={{ token: battle.token }}
      data-battle-status={battle.status}
      className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 bleed-px-2 py-2 transition-colors hover:bg-raised sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_9.5rem]"
    >
      <Side side={one} viewerId={viewerId} className="items-end text-right" />
      <span className="figure min-w-16 text-center text-lg leading-none whitespace-nowrap">
        {battle.status === 'setup' ? (
          <span className="text-sm font-normal text-dim">v</span>
        ) : (
          <>
            {score(one)}
            <span className="px-1 text-faint">–</span>
            {score(other)}
          </>
        )}
      </span>
      <Side side={other} viewerId={viewerId} />
      <span className="flex min-w-0 gap-x-1.5 text-xs text-faint max-sm:col-span-full max-sm:justify-center sm:flex-col sm:items-end">
        <span className="flex max-w-full min-w-0 gap-1.5">
          {battle.status === 'setup' ? (
            <span className="shrink-0 font-bold text-dim">{underWay(battle, since) ? 'Setting up' : 'Never started'}</span>
          ) : battle.status === 'playing' ? (
            <span className={cn('shrink-0 font-bold', idle ? 'text-dim' : 'text-parchment')}>{idle ? 'Not finished' : 'Playing now'}</span>
          ) : played ? (
            <span className={cn('shrink-0 font-bold', stage.tint)}>{stage.name}</span>
          ) : null}
          {label ? <span className="truncate">{label}</span> : null}
        </span>
        <span className="shrink-0">{when}</span>
      </span>
    </Link>
  )
}

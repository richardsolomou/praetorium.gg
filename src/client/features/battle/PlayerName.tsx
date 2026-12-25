import { Link } from '@tanstack/react-router'
import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { isSampleSeat } from '../../../contracts/battles'
import { isGuestSeat } from '../../../core/newBattle'
import type { Army, Side } from '../../sides'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { tint } from './battleTints'
import { PlayerTint } from './battleColours'

export function SideDot({ side }: { side: number }) {
  return <span aria-hidden className={`size-2 shrink-0 rounded-full ${tint(side).rail}`} />
}

export function PlayerName({ army, linked = true, badge }: { army: Army; linked?: boolean; badge?: ReactNode }) {
  const guest = isGuestSeat(army.playerId)
  // The sample battle's seats belong to no account either.
  if (army.automated || isSampleSeat(army.playerId)) linked = false
  const inner = (
    <>
      <PlayerAvatar name={army.playerName} image={army.playerImage} className="size-6 text-xs" />
      <PlayerTint playerId={army.playerId} className={`break-words ${linked ? 'group-hover:underline' : ''}`}>
        {army.playerName}
        {/* Inside the name so it wraps with it rather than squeezing it in a narrow card. */}
        {guest ? <span className="chip ml-1.5 align-middle">Guest</span> : badge}
      </PlayerTint>
    </>
  )
  // A link inside a button is neither valid nor pressable.
  if (!linked) return <span className="inline-flex min-w-0 items-center gap-1.5">{inner}</span>
  return (
    <Link to="/users/$userId" params={{ userId: army.playerId }} className="group inline-flex min-w-0 items-center gap-1.5">
      {inner}
    </Link>
  )
}

export function SideNames({ side }: { side: { armies: readonly { playerId: string; playerName: string }[] } }) {
  return side.armies.map((army, at) => (
    <Fragment key={army.playerId}>
      {at ? <span className="text-dim"> &amp; </span> : null}
      <PlayerTint playerId={army.playerId}>{army.playerName}</PlayerTint>
    </Fragment>
  ))
}

export function SidePlayers({ side, linked = true, className = '' }: { side: Side; linked?: boolean; className?: string }) {
  return (
    <p
      data-players={side.index}
      className={cn('flex flex-wrap items-center gap-x-2 text-sm font-semibold', tint(side.index).text, className)}
    >
      {side.armies.map((army, at) => (
        <span key={army.playerId} className="inline-flex min-w-0 items-center gap-x-2">
          {at ? <span className="text-dim">&amp;</span> : null}
          <PlayerName army={army} linked={linked} />
        </span>
      ))}
    </p>
  )
}

import { Link } from '@tanstack/react-router'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import { useDateFormatting } from '../../dates'
import type { Battle } from '../battles/battle'
import { CARD, CardHeading, LiveCard } from './BattleRow'

export type LiveGame = { battle: Battle; group?: string }

export type DueGame = { token: string; group: string; opponent: string; round: number; deadline: number | null; overdue: boolean }

/** Games under way open the battle itself; whoever they are with is still in the list below. */
export function OnNow({ live, due, viewerId }: { live: readonly LiveGame[]; due: readonly DueGame[]; viewerId?: string }) {
  const { date } = useDateFormatting()
  return (
    <ul data-on-now className="grid gap-2 lg:px-4">
      {live.map((game) => (
        <li key={game.battle.token}>
          <LiveCard battle={game.battle} detail={game.group} viewerId={viewerId} />
        </li>
      ))}
      {due.map((game) => (
        <li key={game.token}>
          <Link to="/groups/$token" params={{ token: game.token }} hash={FIXTURES_HASH} className={CARD}>
            <CardHeading
              label={game.overdue ? 'Overdue game' : 'Your next game'}
              className={game.overdue ? 'text-discarded' : 'text-parchment'}
            >
              {game.group}
            </CardHeading>
            <span className="mt-1.5 flex items-baseline justify-between gap-3 text-[0.9375rem]">
              <span className="min-w-0 truncate">
                vs <span className="font-bold">{game.opponent}</span>
              </span>
              <span className="shrink-0 text-xs text-dim">
                {game.deadline === null ? `Round ${game.round}` : `${game.overdue ? 'was due' : 'due'} ${date(game.deadline)}`}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

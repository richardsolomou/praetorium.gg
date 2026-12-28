import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import type { GroupSummary } from '../../../core/groupSummary'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { SectionHeading } from '../../components/SectionHeading'
import { nameColour } from '../../playerName'
import { countLabel } from '../../text'
import type { Group } from './group'

type Member = Group['members'][number]

export function HeadToHead({ summary, members }: { summary: GroupSummary; members: readonly Member[] }) {
  if (!summary.rivalries.length) return null
  const byId = new Map(members.map((member) => [member.userId, member]))
  const player = (id: string, mirrored = false) => {
    const member = byId.get(id)
    const name = member?.name ?? 'A former member'
    return (
      <Link
        to="/users/$userId"
        params={{ userId: id }}
        className={cn('group flex min-w-0 items-center gap-2', mirrored && 'flex-row-reverse text-right')}
      >
        <PlayerAvatar name={name} image={member?.image ?? null} className="hidden size-7 shrink-0 text-3xs sm:flex" />
        <span className="truncate text-[0.9375rem] font-bold group-hover:underline" style={nameColour({ id, colour: member?.colour })}>
          {name}
        </span>
      </Link>
    )
  }
  return (
    <section data-group-rivalries>
      <SectionHeading title="Head to head" />
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {summary.rivalries.map((rivalry) => (
          <li
            key={`${rivalry.a}-${rivalry.b}`}
            className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 bleed-px-2 py-2.5"
          >
            {player(rivalry.a)}
            <span className="text-center">
              <span className="figure block text-2xl leading-none whitespace-nowrap text-bone">
                <span className={rivalry.aWon < rivalry.bWon ? 'text-dim' : undefined}>{rivalry.aWon}</span>
                <span className="px-1 text-faint">–</span>
                <span className={rivalry.bWon < rivalry.aWon ? 'text-dim' : undefined}>{rivalry.bWon}</span>
              </span>
              <span className="text-2xs text-faint">
                {rivalry.drawn ? `${countLabel(rivalry.drawn, 'draw')} · ` : ''}
                {countLabel(rivalry.battles, 'game')}
              </span>
            </span>
            {player(rivalry.b, true)}
          </li>
        ))}
      </ul>
    </section>
  )
}

import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import { isPracticeSeat } from '../../../core/newBattle'
import { buttonClass } from '../../components/buttonClass'
import { battlesFrom, battlesQuery, meQuery, onboardingQuery, savedRosterSummariesQuery } from '../../queries'
import { ABANDONED_AFTER, type Battle } from '../battles/battle'
import { readerSides, useBattleWhen } from '../battles/BattleCard'
import { battleLine } from '../battles/battleLine'
import { TRACKER_PITCH } from '../battles/firstBattle'
import { NewBattleButton } from '../battles/NewBattleButton'
import { useOutstanding } from '../notifications/outstanding'
import { eventFullName, eventLink } from '../sealedEvents/sealedEvent'
import { leadingBattle, usePublishedWidget } from './PlayerOverview'
import { SideNames } from './homeRow'

/**
 * Battles on the player's first page, Rosters: the game to resume, else what is due, else the last result, or what the
 * tracker does for a player yet to use it. Nothing for one with no list to play.
 */
export function BattleBar() {
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  const { data: onboarding } = useQuery({ ...onboardingQuery(), enabled: signedIn })
  const { data: rosters } = useQuery({ ...savedRosterSummariesQuery(), enabled: signedIn })
  const waiting = useOutstanding(signedIn)
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const mine = battlesFrom(feed)
  usePublishedWidget(me, feed ? mine : undefined, waiting)
  if (!me || !feed) return null
  const battle = leadingBattle(mine, since)
  if (battle) return <Resume battle={battle} viewerId={me.id} />
  const due = waiting.outstanding.due[0]
  if (due?.game)
    return (
      <Bar
        title={`Play ${due.game.opponent}`}
        detail={
          <>
            {due.game.overdue ? <span className="font-semibold text-discarded">Overdue · </span> : null}
            {due.game.groupName} · Round {due.game.round}
          </>
        }
      >
        <Link
          to="/groups/$token"
          params={{ token: due.game.groupToken }}
          hash={FIXTURES_HASH}
          className={buttonClass({ variant: 'outline' })}
        >
          Open game
        </Link>
      </Bar>
    )
  if (due)
    return (
      <Bar title="Seal your list" detail={eventFullName(due.event)}>
        <Link {...eventLink(due.event)} className={buttonClass({ variant: 'outline' })}>
          Choose a roster
        </Link>
      </Bar>
    )
  const last = mine.find((candidate) => candidate.status === 'finished' && !candidate.playerDetails?.some(isPracticeSeat))
  if (last) return <LastResult battle={last} viewerId={me.id} />
  if (!mine.length && !rosters?.length) return null
  const started = mine.length > 0 || onboarding?.completedTasks.includes('battle')
  return (
    <Bar title={started ? 'No game under way' : 'Play your next game here'} detail={started ? null : TRACKER_PITCH} wraps>
      <NewBattleButton variant="outline" source="rosters" />
    </Bar>
  )
}

function Bar({ title, detail, wraps = false, children }: { title: ReactNode; detail: ReactNode; wraps?: boolean; children: ReactNode }) {
  return (
    <section data-battle-bar aria-label="Your battles" className="border-b border-edge bg-sunken">
      <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-3 px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base leading-tight">{title}</h2>
          {detail ? <p className={cn('mt-0.5 text-xs text-dim', !wraps && 'truncate')}>{detail}</p> : null}
        </div>
        <div className="shrink-0">{children}</div>
      </div>
    </section>
  )
}

function Resume({ battle, viewerId }: { battle: Battle; viewerId: string }) {
  const [ours, theirs] = readerSides(battle, viewerId)
  const { idle, when } = useBattleWhen(battle)
  const settingUp = battle.status === 'setup'
  return (
    <Bar
      title={
        <span className="flex min-w-0 items-baseline gap-2">
          <SideNames side={theirs} className="min-w-0" />
          {settingUp ? null : (
            <span className="figure shrink-0">
              {ours?.score ?? 0}–{theirs?.score ?? 0}
            </span>
          )}
        </span>
      }
      detail={
        settingUp ? (
          'Setting up'
        ) : idle ? (
          <>
            Round {battle.round} · {when}
          </>
        ) : (
          <span className="text-parchment">Live · Round {battle.round}</span>
        )
      }
    >
      <Link to="/battles/$token" params={{ token: battle.token }} className={buttonClass()}>
        {settingUp ? 'Finish setup' : 'Resume game'}
      </Link>
    </Bar>
  )
}

function LastResult({ battle, viewerId }: { battle: Battle; viewerId: string }) {
  const { when } = useBattleWhen(battle)
  const { text, score } = battleLine(battle, viewerId)
  return (
    <Bar title={[text, score].filter(Boolean).join(' ')} detail={<>Your last game · {when}</>}>
      <NewBattleButton variant="outline" source="rosters" />
    </Bar>
  )
}

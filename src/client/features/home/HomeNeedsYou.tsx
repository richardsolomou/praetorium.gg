import { Link } from '@tanstack/react-router'
import { Hourglass, ScrollText, Swords, UserPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import { SectionHeading } from '../../components/SectionHeading'
import { useMoment } from '../../dates'
import { countLabel } from '../../text'
import { eventFullName, eventLink } from '../sealedEvents/sealedEvent'
import { HOME_LIST, HOME_ROW, RowChevron } from './homeRow'

export type RosterDue = Parameters<typeof eventFullName>[0] & Parameters<typeof eventLink>[0]

export type LeagueGameDue = {
  groupToken: string
  groupName: string
  round: number
  opponent: string
  deadline: number | null
  overdue: boolean
}

export type Due = { game: LeagueGameDue; event?: undefined } | { event: RosterDue; game?: undefined }

/** Most pressing first: group games past their deadline, lists an event needs, then group games still to play. */
export function dueNow(leagueGames: readonly LeagueGameDue[], rostersDue: readonly RosterDue[]): Due[] {
  const games = (overdue: boolean) => leagueGames.filter((game) => game.overdue === overdue).map((game) => ({ game }))
  return [...games(true), ...rostersDue.map((event) => ({ event })), ...games(false)]
}

export function HomeNeedsYou({
  due,
  staleGames,
  friendRequests,
}: {
  /** Leaves out the one the band leads with. */
  due: readonly Due[]
  /** Unfinished games untouched long enough to leave the page, still waiting to be finished on the battles page. */
  staleGames: number
  friendRequests: number
}) {
  const moment = useMoment()
  const count = due.length + (staleGames ? 1 : 0) + (friendRequests ? 1 : 0)
  if (!count) return null
  return (
    <section data-home-needs-you>
      <SectionHeading title="Needs you" count={count} />
      <ul className={HOME_LIST}>
        {due.map(({ game, event }) =>
          game ? (
            <li key={`${game.groupToken}-${game.round}`}>
              <Link to="/groups/$token" params={{ token: game.groupToken }} hash={FIXTURES_HASH} className={HOME_ROW}>
                <Row
                  icon={<Swords className={`size-4 ${game.overdue ? 'text-discarded' : 'text-bone'}`} aria-hidden />}
                  detail={
                    <>
                      {/* Overdue leads, so a narrow row truncates the group's name rather than the warning. */}
                      {game.overdue ? <span className="font-semibold text-discarded">Overdue · </span> : null}
                      {game.groupName} · Round {game.round}
                      {!game.overdue && game.deadline !== null ? ` · due ${moment(game.deadline)}` : null}
                    </>
                  }
                >
                  Group game against <span className="font-bold text-bone">{game.opponent}</span>
                </Row>
              </Link>
            </li>
          ) : (
            <li key={event.token}>
              <Link {...eventLink(event)} className={HOME_ROW}>
                <Row icon={<ScrollText className="size-4 text-bone" aria-hidden />}>
                  <span className="font-bold text-bone">{eventFullName(event)}</span> needs your roster
                </Row>
              </Link>
            </li>
          ),
        )}
        {friendRequests ? (
          <li>
            <Link to="/friends" className={HOME_ROW}>
              <Row icon={<UserPlus className="size-4 text-bone" aria-hidden />}>
                {friendRequests === 1 ? 'A player wants to be your friend' : `${friendRequests} players want to be your friend`}
              </Row>
            </Link>
          </li>
        ) : null}
        {staleGames ? (
          <li>
            <Link to="/battles" className={HOME_ROW}>
              <Row icon={<Hourglass className="size-4 text-dim" aria-hidden />} detail="Untouched for two weeks or more">
                {countLabel(staleGames, 'unfinished game')} waiting
              </Row>
            </Link>
          </li>
        ) : null}
      </ul>
    </section>
  )
}

function Row({ icon, detail, children }: { icon: ReactNode; detail?: ReactNode; children: ReactNode }) {
  return (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-sm break-words text-bone/85">{children}</span>
        {detail ? <span className="block truncate text-xs text-dim">{detail}</span> : null}
      </span>
      <RowChevron />
    </>
  )
}

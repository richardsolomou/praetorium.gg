import { Link } from '@tanstack/react-router'
import { ChevronRight, FileDiff, ScrollText, Swords, UserPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import type { QueryData } from '../../queries'
import type { noticesQuery } from '../../queries'
import { useMoment } from '../../dates'
import { eventFullName, eventLink } from '../sealedEvents/sealedEvent'
import { aboutFriends, aboutGame, aboutLists, aboutSealing, type Outstanding } from './outstanding'

type Notice = QueryData<typeof noticesQuery>[number]

const ROW = 'flex items-center gap-2.5 bleed-px-3 py-2.5 transition-colors hover:bg-raised focus-visible:bg-raised'

type ToDo = { outstanding: Outstanding; onOpen: (about: (notice: Notice) => boolean) => void }

export const hasToDo = ({ due, friendRequests, changedRosters }: Outstanding) =>
  due.length > 0 || friendRequests.length > 0 || changedRosters > 0

export function ToDoList(props: ToDo) {
  if (!hasToDo(props.outstanding)) return null
  return (
    <section data-to-do aria-labelledby="to-do-heading" className="border-b border-edge">
      <h3 id="to-do-heading" className="px-3 pt-2.5 pb-1 text-xs font-bold text-dim">
        To do
      </h3>
      <ToDoRows {...props} />
    </section>
  )
}

/** Each stays until it is done: opening a row reads the notices that announced it, and only doing it takes the row away. */
export function ToDoRows({ outstanding: { due, friendRequests, changedRosters }, onOpen }: ToDo) {
  const moment = useMoment()
  const [asked] = friendRequests
  return (
    <ul className="divide-y divide-edge">
      {due.map(({ game, event }) =>
        game ? (
          <li key={`${game.groupToken}-${game.round}`}>
            <Link
              to="/groups/$token"
              params={{ token: game.groupToken }}
              hash={FIXTURES_HASH}
              onClickCapture={() => onOpen(aboutGame(game))}
              className={ROW}
            >
              <Row
                icon={<Swords className={cn('size-4', game.overdue ? 'text-discarded' : 'text-bone')} aria-hidden />}
                detail={
                  <>
                    {/* Overdue leads, so a narrow row truncates the group's name rather than the warning. */}
                    {game.overdue ? <span className="font-semibold text-discarded">Overdue · </span> : null}
                    {game.groupName} · Round {game.round}
                    {!game.overdue && game.deadline !== null ? ` · due ${moment(game.deadline)}` : null}
                  </>
                }
              >
                Play {game.opponent}
              </Row>
            </Link>
          </li>
        ) : (
          <li key={event.token}>
            <Link {...eventLink(event)} onClickCapture={() => onOpen(aboutSealing(event))} className={ROW}>
              <Row icon={<ScrollText className="size-4 text-bone" aria-hidden />} detail={eventFullName(event)}>
                Seal your list
              </Row>
            </Link>
          </li>
        ),
      )}
      {asked ? (
        <li>
          <Link to="/friends" onClickCapture={() => onOpen(aboutFriends)} className={ROW}>
            <Row icon={<UserPlus className="size-4 text-bone" aria-hidden />}>
              {friendRequests.length === 1
                ? `${asked.name} wants to be your friend`
                : `${friendRequests.length} players want to be your friend`}
            </Row>
          </Link>
        </li>
      ) : null}
      {changedRosters ? (
        <li>
          <Link to="/rosters" search={{ updates: 'changed' }} onClickCapture={() => onOpen(aboutLists)} className={ROW}>
            <Row icon={<FileDiff className="size-4 text-bone" aria-hidden />} detail="Check their points and options still hold">
              {changedRosters === 1 ? 'A data update changed one of your lists' : `A data update changed ${changedRosters} of your lists`}
            </Row>
          </Link>
        </li>
      ) : null}
    </ul>
  )
}

function Row({ icon, detail, children }: { icon: ReactNode; detail?: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold break-words text-bone">{children}</span>
        {detail ? <span className="block truncate text-sm text-dim">{detail}</span> : null}
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </>
  )
}

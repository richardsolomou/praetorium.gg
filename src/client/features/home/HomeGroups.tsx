import { Link } from '@tanstack/react-router'
import { ChevronRight, Trophy } from 'lucide-react'
import type { ReactNode } from 'react'
import { AvatarStack } from '../../components/AvatarStack'
import { ShelfLink } from '../../components/ShelfLink'
import { SectionHeading } from '../../components/SectionHeading'
import { useDateFormatting, useMoment } from '../../dates'
import { countLabel } from '../../text'

export type HomeGroup = {
  token: string
  name: string
  battles: number
  lastBattleAt: number | null
  pending: boolean
  /** Everyone else in it; absent while it loads. */
  people?: readonly { id: string; name: string; image?: string | null }[]
  /** The player's place on the group's table once they have played enough to be placed; absent while it loads. */
  place?: { place: number; of: number } | null
}

export type HomeTournament = { token: string; name: string; playsAt: number | null; status: { label: string; tint: string } }

/** Of each kind. Separate from `HOME_GROUPS_SHOWN`, which sets how many groups the page loads and the server accepts. */
const SHOWN = 2

export function HomeGroups({ groups, tournaments }: { groups: readonly HomeGroup[]; tournaments: readonly HomeTournament[] }) {
  const { date } = useDateFormatting()
  const moment = useMoment()
  return (
    <>
      {groups.length ? (
        <section data-home-groups>
          <SectionHeading title="Friends & groups" action={<ShelfLink to="/friends">All</ShelfLink>} />
          <ul className="phone-bleed divide-y divide-edge border-y border-edge">
            {groups.slice(0, SHOWN).map((group) => (
              <li key={group.token}>
                <Link to="/groups/$token" params={{ token: group.token }} className={ROW}>
                  <Row icon={<AvatarStack people={group.people ?? [{ id: group.token, name: group.name }]} />} name={group.name}>
                    {group.pending ? (
                      <span className="font-semibold text-discarded">Open it to join</span>
                    ) : (
                      <>
                        {group.place ? (
                          <span className="font-semibold text-bone">
                            #{group.place.place} of {group.place.of} ·{' '}
                          </span>
                        ) : null}
                        {countLabel(group.battles, 'battle')}
                        {group.lastBattleAt ? ` · last ${date(group.lastBattleAt)}` : ''}
                      </>
                    )}
                  </Row>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {tournaments.length ? (
        <section data-home-tournaments>
          <SectionHeading
            title="Your tournaments"
            action={tournaments.length > SHOWN ? <ShelfLink to="/tournaments">All</ShelfLink> : null}
          />
          <ul className="phone-bleed divide-y divide-edge border-y border-edge">
            {tournaments.slice(0, SHOWN).map((tournament) => (
              <li key={tournament.token}>
                <Link to="/tournaments/$token" params={{ token: tournament.token }} className={ROW}>
                  <Row icon={<Trophy className="size-4 text-parchment" aria-hidden />} name={tournament.name}>
                    <span className={`font-semibold ${tournament.status.tint}`}>{tournament.status.label}</span>
                    {tournament.playsAt === null ? null : ` · Played ${moment(tournament.playsAt)}`}
                  </Row>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

const ROW = 'group flex min-h-14 items-center gap-3 bleed-px-2 py-2.5 transition-colors hover:bg-raised'

function Row({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] leading-tight font-bold">{name}</span>
        <span className="mt-0.5 block truncate text-2xs text-faint">{children}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-dim group-hover:text-parchment" aria-hidden />
    </>
  )
}

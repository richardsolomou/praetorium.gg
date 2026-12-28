import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { AvatarStack } from '../../components/AvatarStack'
import { ShelfLink } from '../../components/ShelfLink'
import { SectionHeading } from '../../components/SectionHeading'
import { useDateFormatting } from '../../dates'
import { countLabel } from '../../text'

export type HomeGroup = {
  token: string
  name: string
  battles: number
  lastBattleAt: number | null
  /** Everyone else in it; absent while it loads. */
  people?: readonly { id: string; name: string; image?: string | null }[]
  /** The player's place on the group's table once they have played enough to be placed; absent while it loads. */
  place?: { place: number; of: number } | null
}

/** Separate from `HOME_GROUPS_SHOWN`, which sets how many groups the page loads and the server accepts. */
const SHOWN = 2

export function HomeGroups({ groups }: { groups: readonly HomeGroup[] }) {
  const { date } = useDateFormatting()
  if (!groups.length) return null
  return (
    <section data-home-groups>
      <SectionHeading title="Friends & groups" action={<ShelfLink to="/friends">All</ShelfLink>} />
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {groups.slice(0, SHOWN).map((group) => (
          <li key={group.token}>
            <Link to="/groups/$token" params={{ token: group.token }} className={ROW}>
              <Row icon={<AvatarStack people={group.people ?? [{ id: group.token, name: group.name }]} />} name={group.name}>
                {group.place ? (
                  <span className="font-semibold text-bone">
                    #{group.place.place} of {group.place.of} ·{' '}
                  </span>
                ) : null}
                {countLabel(group.battles, 'battle')}
                {group.lastBattleAt ? ` · last ${date(group.lastBattleAt)}` : ''}
              </Row>
            </Link>
          </li>
        ))}
      </ul>
    </section>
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

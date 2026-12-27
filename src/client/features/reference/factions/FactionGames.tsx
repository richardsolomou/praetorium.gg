import { useInfiniteQuery } from '@tanstack/react-query'
import type { BattleFilter } from '../../../../core/battleFilter'
import { routeSlug } from '../../../../core/slug'
import { SectionHeading } from '../../../components/SectionHeading'
import { ShelfLink } from '../../../components/ShelfLink'
import { battlesFrom, publicBattlesQuery } from '../../../queries'
import { BattleShelf } from '../../battles/BattleShelf'

const SHOWN = 3

/** The battles page asks for the same filter, so its link reuses the answer. */
export function FactionGames({ faction }: { faction: { displayName: string } }) {
  const army = routeSlug(faction.displayName)
  const filter: BattleFilter = { status: { in: ['finished'], out: [] }, faction: { in: [army], out: [] } }
  const { data } = useInfiniteQuery(publicBattlesQuery(filter))
  const battles = battlesFrom(data).slice(0, SHOWN)
  if (!battles.length) return null
  return (
    <div>
      {/* The heading stays on the gutter while the cards run to a phone's edges under it. */}
      <SectionHeading title={`Recent ${faction.displayName} games`} count={battles.length} />
      <div className="phone-bleed">
        <BattleShelf name={`Recent ${faction.displayName} games`} battles={battles} />
      </div>
      <ShelfLink to="/battles" search={{ view: 'public', status: 'finished', faction: army }} className="mt-2">
        All {faction.displayName} games
      </ShelfLink>
    </div>
  )
}

import { GuideHelp } from '../onboarding/GuideHelp'
import { ShelfLink } from '../../components/ShelfLink'
import type { Battle } from '../battles/battle'
import { BattleShelf } from '../battles/BattleShelf'
import { SectionHeading } from '../../components/SectionHeading'

/** Every battle a visitor may watch, most recently active first. */
export function PublicTables({ battles }: { battles: readonly Battle[] }) {
  if (!battles.length) {
    return (
      <section data-public-empty>
        <SectionHeading title="Public games" />
        <p className="part px-4 py-4 text-sm text-dim">No public battles yet. Create an account and start the first one.</p>
      </section>
    )
  }
  return (
    <div data-onboarding="home-public">
      {/* The heading stays on the gutter while the shelf's cards run to a phone's edges. */}
      <div>
        <SectionHeading title="Public games" count={battles.length} />
        <div className="phone-bleed">
          <BattleShelf name="Public games" battles={battles} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ShelfLink to="/battles" search={{ view: 'public' }} className="mt-3">
          All public games
        </ShelfLink>
        <GuideHelp task="community">Watching games</GuideHelp>
      </div>
    </div>
  )
}

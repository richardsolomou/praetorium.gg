import { Link } from '@tanstack/react-router'
import { pageLinkTabClass, PageLinkTabs } from '../../components/PageTabs'
import type { RosterAudience } from '../../../core/rosterDiscovery'

export type RosterView = 'mine' | 'discover' | RosterAudience | 'saved' | 'played' | 'tournament-lists'

const VIEWS: readonly [RosterView, string][] = [
  ['mine', 'Mine'],
  ['discover', 'Discover'],
  ['friends', 'Friends'],
  ['saved', 'Saved'],
]

/** The rosters page tabs, the same for a visitor, whose Friends and Saved tabs say what an account adds. */
export function RosterViews({ view }: { view: RosterView }) {
  const selected = view === 'mine' || view === 'friends' || view === 'saved' ? view : 'discover'
  return (
    <PageLinkTabs label="Rosters" onboarding="discover-views">
      {VIEWS.map(([section, label]) => (
        <Link
          key={section}
          to="/rosters"
          search={section === 'mine' ? {} : { view: section }}
          activeOptions={{ exact: true }}
          aria-current={selected === section ? 'page' : undefined}
          className={pageLinkTabClass(selected === section)}
        >
          {label}
        </Link>
      ))}
    </PageLinkTabs>
  )
}

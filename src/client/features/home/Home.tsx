import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { battlesFrom, meQuery, publicBattlesQuery, standingsQuery } from '../../queries'
import { ContinueGuestDraft } from '../rosters/ContinueGuestDraft'
import { HomeView } from './HomeView'
import { PlayerHome } from './PlayerHome'

/** The front page: a player's own overview, or the welcome page for a visitor. */
export function Home({ now }: { now: number }) {
  const { data: me } = useQuery(meQuery())
  return me ? <PlayerHome me={me} now={now} /> : <VisitorHome />
}

function VisitorHome() {
  const { data: open } = useInfiniteQuery(publicBattlesQuery())
  const { data: standings } = useQuery(standingsQuery())
  return (
    <HomeView
      open={battlesFrom(open)}
      leaders={standings ? { rows: standings.overall.rows } : null}
      guestDraft={<ContinueGuestDraft surface="home" className="mt-6 max-w-md" />}
    />
  )
}

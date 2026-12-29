import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Navigate } from '@tanstack/react-router'
import { battlesFrom, meQuery, publicBattlesQuery, standingsQuery } from '../../queries'
import { ContinueGuestDraft } from '../rosters/ContinueGuestDraft'
import { HomeView } from './HomeView'

export function Home() {
  const { data: me } = useQuery(meQuery())
  const { data: open } = useInfiniteQuery(publicBattlesQuery())
  const { data: standings } = useQuery(standingsQuery())
  // The route sends a player on before this draws, but one who signs in while it is open, such as in another tab, is still here.
  if (me) return <Navigate to="/battles" replace />
  return (
    <HomeView
      open={battlesFrom(open)}
      leaders={standings ? { rows: standings.overall.rows } : null}
      guestDraft={<ContinueGuestDraft surface="home" className="mt-6 max-w-md" />}
    />
  )
}

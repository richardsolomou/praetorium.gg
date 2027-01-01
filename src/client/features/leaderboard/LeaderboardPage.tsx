import { Medal } from 'lucide-react'
import { GuideHelp } from '../onboarding/GuideHelp'
import { useQuery } from '@tanstack/react-query'
import { PageContent, PageHeader } from '../../components/Page'
import { FactionFilter, Standings } from './Standings'
import { meQuery, standingsQuery } from '../../queries'

const EMPTY = { faction: null, players: 0, rows: [] }

/** The faction is a search parameter so a table has an address to send. */
export function LeaderboardPage({ faction }: { faction?: string }) {
  const { data } = useQuery(standingsQuery())
  const { data: me } = useQuery(meQuery())
  const chosen = data?.factions.find((table) => table.faction?.slug === faction)
  // An address that names a faction nobody has played falls back to everyone
  // rather than an empty page insisting the faction does not exist.
  const table = chosen ?? data?.overall ?? EMPTY
  return (
    <main className="w-full">
      <PageHeader
        icon={Medal}
        factions={chosen?.faction ? [chosen.faction] : undefined}
        // The tables come most played first.
        listed={chosen ? undefined : data?.factions.map((entry) => entry.faction)}
        title="Leaderboard"
        description="Everyone with a public battle, ranked by rating."
        actions={
          <div data-onboarding="leaderboard-faction">
            <FactionFilter factions={data?.factions.map((entry) => entry.faction) ?? []} selected={chosen?.faction?.slug} />
          </div>
        }
        help={<GuideHelp task="leaderboard">Leaderboard guide</GuideHelp>}
      />
      <PageContent className="space-y-6">
        <div data-onboarding="leaderboard-standings">
          <Standings table={table} viewerId={me?.id} />
        </div>
        <p data-onboarding="leaderboard-rules" className="max-w-3xl text-sm text-dim">
          Everyone starts at 1000, and beating a higher-rated player gains more. A rating counts every public battle and drifts down while
          you don't play. A concession is a loss, and allies share their side's result, rated on their average. Practice, guest, private and
          battles scored by hand do not count.
        </p>
      </PageContent>
    </main>
  )
}

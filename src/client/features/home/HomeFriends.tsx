import { SectionHeading } from '../../components/SectionHeading'
import { ShelfLink } from '../../components/ShelfLink'
import { PlayedRows, usePlayedWith } from '../friends/PlayedWith'

/** Of friends and of groups each: a group's games between others would otherwise keep pushing friends off the shelf. */
const SHOWN = 2

/** The friends and groups the player met last, as the Friends page shows them. */
export function HomeFriends() {
  const { played, unplayed } = usePlayedWith({ latestGroups: true })
  const everyone = [...played, ...unplayed]
  const rows = [
    ...everyone.filter(({ link }) => 'friend' in link).slice(0, SHOWN),
    ...everyone.filter(({ link }) => 'group' in link).slice(0, SHOWN),
  ]
  if (!rows.length) return null
  return (
    <section data-home-friends>
      <SectionHeading title="Friends" action={<ShelfLink to="/friends">All</ShelfLink>} />
      <PlayedRows rows={rows} className="border-t" />
    </section>
  )
}

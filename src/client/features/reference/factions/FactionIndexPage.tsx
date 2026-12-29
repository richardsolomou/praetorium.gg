import { GuideHelp } from '../../onboarding/GuideHelp'
import { FactionReferenceLink } from '../../../components/FactionReferenceLink'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Flag, Heart } from 'lucide-react'
import { useState } from 'react'
import { Toggle } from '@/components/ui/toggle'
import { factionIndexQuery, meQuery } from '../../../queries'
import { useFavouriteFactions } from '../../../favouriteFactions'
import type { FactionPresentation } from '../../../components/FactionMark'
import { FactionRowLabel, FactionShelf } from '../../../components/FactionShelf'
import { SearchField } from '../../../components/SearchField'
import { FullPageState, PageState } from '../../../components/PageState'
import { PageContent, PageHeader } from '../../../components/Page'
import { groupBy } from '../../../../core/collections'
import { byShelfOrder, factionShelfName } from '../../../../shared/factionNames'
import { countLabel, matchesSearch } from '../../../text'

const HEADER_FACTIONS = 3

export function FactionIndexPage() {
  const { data } = useQuery(factionIndexQuery())
  const { data: me } = useQuery(meQuery())
  const [factionQueryText, setFactionQueryText] = useState('')
  const { favourites, toggleFavourite } = useFavouriteFactions()
  if (!data)
    return (
      <FullPageState
        loading
        title="Getting army data ready"
        explanation="Faction rules, datasheets and points will be available shortly."
      />
    )

  const matching = data.factions.filter((entry) => entry.isDefault && matchesSearch(`${entry.displayName} ${entry.name}`, factionQueryText))
  const favouriteFactions = matching.filter((entry) => favourites.has(entry.id))
  const usual = data.factions.filter((entry) => entry.isDefault)
  const kept = usual.filter((entry) => favourites.has(entry.id))
  // One from each shelf for a reader with no favourites, so none of them stands for the page.
  const shown = kept.length ? kept : [...groupBy(usual, (entry) => factionShelfName(entry.name)).values()].flatMap(([entry]) => entry ?? [])
  const groups = groupBy(matching, (entry) => factionShelfName(entry.name))

  return (
    <main className="w-full">
      <PageHeader
        icon={Flag}
        factions={shown.slice(0, HEADER_FACTIONS)}
        title="Factions"
        introduction
        description="Browse faction rules, detachments, datasheets, loadouts and points."
        help={<GuideHelp task="reference">Search help</GuideHelp>}
      />
      <PageContent>
        <SearchField
          value={factionQueryText}
          onChange={setFactionQueryText}
          placeholder="Find a faction"
          label="Find a faction"
          clearLabel="Empty the faction filter"
        />
        {favouriteFactions.length ? (
          <FactionLinks
            title="Favourites"
            entries={favouriteFactions}
            favourites={favourites}
            onFavourite={me ? toggleFavourite : undefined}
          />
        ) : null}
        {matching.length ? (
          [...groups.entries()]
            .toSorted(([left], [right]) => left.localeCompare(right))
            .map(([title, entries]) => (
              <FactionLinks
                key={title}
                title={title}
                entries={entries.toSorted((left, right) => byShelfOrder(title)(left.displayName, right.displayName))}
                favourites={favourites}
                onFavourite={me ? toggleFavourite : undefined}
              />
            ))
        ) : (
          <PageState
            className="mt-6"
            headingLevel={2}
            title="No factions match"
            explanation="Try a broader faction name or clear the search."
          />
        )}
      </PageContent>
    </main>
  )
}

type Faction = {
  edition?: FactionPresentation['edition']
  rulesName?: string
  isDefault?: boolean
  id: string
  slug: string
  name: string
  displayName: string
  icon: string | null
  references: { id: string; name: string; datasheets: number; detachments: number }[]
}

function FactionLinks({
  title,
  entries,
  favourites,
  onFavourite,
}: {
  title: string
  entries: Faction[]
  favourites: Set<string>
  onFavourite?: (id: string) => void
}) {
  return (
    <FactionShelf title={title} count={entries.length}>
      {entries.map((entry) => (
        <div
          key={entry.id}
          data-faction={entry.displayName}
          className="flex min-h-14 items-center border-t border-edge pr-[max(--spacing(1),var(--phone-bleed,0px))] transition-colors hover:bg-raised"
        >
          <FactionReferenceLink
            to="/factions/$catalogueId"
            params={{ catalogueId: entry.slug }}
            className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 pr-1 pl-[max(--spacing(2),var(--phone-bleed,0px))]"
          >
            <FactionRowLabel faction={entry} facts={countLabel(entry.references[0]?.detachments ?? 0, 'detachment')} />
          </FactionReferenceLink>
          {onFavourite ? (
            <Toggle
              variant="default"
              size="sm"
              className="size-9 bg-transparent p-0 aria-pressed:bg-transparent hover:bg-transparent"
              aria-label={`${favourites.has(entry.id) ? 'Remove' : 'Add'} ${entry.displayName} ${favourites.has(entry.id) ? 'from' : 'to'} favourites`}
              pressed={favourites.has(entry.id)}
              onPressedChange={() => onFavourite(entry.id)}
            >
              <Heart className={`size-4 ${favourites.has(entry.id) ? 'fill-rust text-rust' : 'text-faint hover:text-dim'}`} />
            </Toggle>
          ) : (
            <Link
              to="/sign-in"
              search={{ next: '/factions' }}
              className="grid size-9 place-items-center"
              aria-label={`Sign in to add ${entry.displayName} to favourites`}
            >
              <Heart className="size-4 text-faint hover:text-dim" />
            </Link>
          )}
        </div>
      ))}
    </FactionShelf>
  )
}

import { useQuery } from '@tanstack/react-query'
import { factionIndexQuery } from '../../queries'
import { Link } from '@tanstack/react-router'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import type { CollectionGroup } from '../../../core/collection'
import { collectionPhotoPath } from '../../../contracts/collection'
import { countLabel } from '../../text'
import { ArmyHeader } from '../collection/ArmyHeader'
import { CollectionCard, CollectionCardGrid } from '../collection/CollectionCard'
import { usePhotoSteps } from '../collection/PhotoLightbox'
import { PhotoViewer, type SharedPhoto } from '../collection/PhotoViewer'
import { ShelfLine } from '../collection/ShelfLine'

export function PlayerCollection({
  owner,
  groups,
  wishlist,
  yourself,
}: {
  owner: SharedPhoto['owner']
  groups: readonly CollectionGroup[]
  wishlist: readonly CollectionGroup[]
  yourself: boolean
}) {
  const viewing = usePhotoSteps(
    groups.flatMap((group) =>
      group.entries.flatMap((entry) =>
        (entry.photoIds ?? []).map((photoId) => {
          const { entryId, name } = entry.photoShows?.[photoId] ?? entry
          return { photoId, owner, entryId, name }
        }),
      ),
    ),
  )
  const models = groups.reduce((total, group) => total + group.models, 0)
  const datasheets = groups.reduce((total, group) => total + group.entries.length, 0)
  return (
    <section data-player-collection className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-dim">
          <span className="figure text-xl text-bone">{models}</span> models · {countLabel(datasheets, 'datasheet')}
        </p>
        {yourself ? (
          <Link to="/collection" className="text-sm text-info hover:underline">
            Manage collection
          </Link>
        ) : null}
      </div>
      {groups.length ? null : (
        <p className="text-sm text-dim">
          {yourself ? 'Your shelf is empty. Add the models you own to your collection.' : 'Nothing is on this shelf yet.'}
        </p>
      )}
      <CollectionArmies groups={groups} wishlist={wishlist} onPhoto={viewing.open} />
      <PhotoViewer
        entryId={viewing.current?.entryId ?? ''}
        name={viewing.current?.name ?? ''}
        photo={viewing.current}
        onClose={viewing.close}
        onPrevious={viewing.previous}
        onNext={viewing.next}
      />
    </section>
  )
}

/**
 * Each army lists its shelf, then what the player wants for it in a fold under the shelf, as the collection page does. A
 * visitor has no device choice to remember, so every fold starts open.
 */
function CollectionArmies({
  groups,
  wishlist,
  onPhoto,
}: {
  groups: readonly CollectionGroup[]
  wishlist: readonly CollectionGroup[]
  onPhoto: (photoId: string) => void
}) {
  const factions = useQuery(factionIndexQuery())
  const wishes = new Map(wishlist.map((group) => [group.catalogueId, group]))
  const armies = [
    ...groups.map((group) => ({ key: group.catalogueId, name: group.name, owned: group, wanted: wishes.get(group.catalogueId) })),
    ...wishlist
      .filter((group) => !groups.some((owned) => owned.catalogueId === group.catalogueId))
      .map((group) => ({ key: group.catalogueId, name: group.name, owned: undefined, wanted: group })),
  ].toSorted((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="space-y-8">
      {armies.map(({ key, name, owned, wanted }) => {
        const icon = factions.data?.factions.find((entry) => entry.id === key)?.icon ?? null
        const onShelf = new Map(owned?.entries.map((entry) => [entry.entryId, entry.models]))
        const totals = {
          ...(owned
            ? owned.entries.reduce(
                (total, entry) => ({
                  owned: total.owned + entry.models,
                  built: total.built + (entry.built ?? 0),
                  painted: total.painted + (entry.painted ?? 0),
                }),
                { owned: 0, built: 0, painted: 0 },
              )
            : {}),
          ...(wanted ? { wanted: wanted.models } : {}),
        }
        return (
          <section key={key ?? 'retired'} aria-label={name} className="@container/army space-y-3">
            <ArmyHeader
              name={name}
              faction={key ? { slug: key, displayName: name, icon } : undefined}
              detail={
                owned ? countLabel(owned.entries.length, 'datasheet') : `${countLabel(wanted?.entries.length ?? 0, 'datasheet')} wanted`
              }
              totals={totals}
            />
            {owned ? (
              <CollectionCardGrid>
                {owned.entries.map((entry) => (
                  <CollectionCard
                    key={entry.entryId}
                    data-collection-unit={entry.name}
                    name={entry.name}
                    sheet={key && entry.slug ? { catalogueId: key, slug: entry.slug } : undefined}
                    photo={entry.photoIds ? <EntryPhotos name={entry.name} photoIds={entry.photoIds} onOpen={onPhoto} /> : null}
                  >
                    <ShelfLine owned={entry.models} built={entry.built ?? 0} painted={entry.painted ?? 0} />
                    <Counts label={entry.name} counts={{ owned: entry.models, built: entry.built ?? 0, painted: entry.painted ?? 0 }} />
                  </CollectionCard>
                ))}
              </CollectionCardGrid>
            ) : null}
            {wanted ? <Wishlist army={name} catalogueId={key} wanted={wanted} onShelf={onShelf} /> : null}
          </section>
        )
      })}
    </div>
  )
}

/** An army's wanted datasheets under its shelf, read-only: each name, how many are on the shelf and how many more are wanted. */
function Wishlist({
  army,
  catalogueId,
  wanted,
  onShelf,
}: {
  army: string
  catalogueId: string | null
  wanted: CollectionGroup
  onShelf: ReadonlyMap<string, number>
}) {
  return (
    <Collapsible defaultOpen render={<div data-player-wishlist />} className="border-t border-edge">
      <h3 className="text-sm font-semibold">
        <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-1 py-2 text-left text-bone">
          <span className="-ml-1.5 flex size-6 shrink-0 items-center justify-center">
            <DisclosureChevron />
          </span>
          <span className="mr-auto">Wishlist</span>
          <span className="ml-auto pl-3 text-xs font-normal text-dim">{wanted.models} wanted</span>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <ul
          aria-label={`${army} datasheets wanted`}
          className="phone-bleed grid grid-cols-1 gap-x-6 border-t border-edge @2xl/army:grid-cols-2"
        >
          {wanted.entries.map((entry) => {
            const shelf = onShelf.get(entry.entryId) ?? 0
            return (
              <li
                key={entry.entryId}
                data-wish={entry.name}
                className="flex items-center gap-x-3 border-b border-edge bleed-px-0 py-2 text-sm"
              >
                <span className="min-w-0 flex-1">
                  {catalogueId && entry.slug ? (
                    <FactionReferenceLink
                      to="/factions/$catalogueId/datasheets/$entryId"
                      params={{ catalogueId, entryId: entry.slug }}
                      className="block font-semibold break-words text-bone underline-offset-4 hover:text-info hover:underline"
                    >
                      {entry.name}
                    </FactionReferenceLink>
                  ) : (
                    <span className="block font-semibold break-words text-bone">{entry.name}</span>
                  )}
                  <span className="block text-xs text-dim">{shelf ? `${shelf} on the shelf` : 'None on the shelf yet'}</span>
                </span>
                <span className="flex items-baseline gap-x-1.5" aria-label={`${entry.name}: ${entry.models} wanted`}>
                  <span className="text-xs text-dim" aria-hidden>
                    Wanted
                  </span>
                  <span className="figure text-lg text-info" aria-hidden>
                    {entry.models}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Read-only counts in the collection page's caption-and-figure style, named for their datasheet. */
function Counts({ counts, label }: { counts: Record<string, number>; label: string }) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {Object.entries(counts).map(([caption, value]) => (
        <div key={caption} className="flex items-baseline gap-x-1.5">
          <dt className="text-xs text-dim capitalize">{caption}</dt>
          <dd className="figure text-base text-bone" aria-label={`${label}: ${value} ${caption}`}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** A collection row's first photo, with how many there are, opening them all. */
function EntryPhotos({ name, photoIds, onOpen }: { name: string; photoIds: readonly string[]; onOpen: (photoId: string) => void }) {
  const [first] = photoIds
  if (!first) return null
  return (
    <button
      type="button"
      className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-edge bg-sunken hover:border-info"
      aria-label={`Photos of ${name}`}
      onClick={() => onOpen(first)}
    >
      <img src={collectionPhotoPath(first, 'thumbnail')} alt="" loading="lazy" className="size-full object-cover" />
      {photoIds.length > 1 ? (
        <span className="readout absolute right-0 bottom-0 bg-sunken/90 px-1 text-xs text-bone">{photoIds.length}</span>
      ) : null}
    </button>
  )
}

import { useQuery } from '@tanstack/react-query'
import { EllipsisVertical, Shuffle, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import type { FactionPresentation } from '../../components/FactionMark'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { DropdownMenuItem } from '../../components/Menu'
import { ModelCounter } from '../../components/ModelCounter'
import type { SourceTaggedDatasheet } from '../../datasheetSources'
import { collectionCountsQuery, collectionProgressQuery, collectionWishesQuery } from '../../queries'
import { useCollectionWantedMutation } from '../../useCollection'
import { CollectionCountsAs } from './CollectionCountsAs'
import { CollectionEntryCounts } from './CollectionEntryCounts'
import { CollectionPhoto } from './CollectionPhoto'
import { ShelfLine } from './ShelfLine'
import { WishToCollection } from './WishToCollection'

export type Datasheet = SourceTaggedDatasheet & {
  id: string
  slug: string
  catalogueId: string
  faction: string
  presentation?: FactionPresentation
}

/**
 * One datasheet on the player's shelf, beside a square of their photo. More of it the player wants is a word at the end of
 * its shelf line, its counter a tap away, so wanting more never changes the card's height.
 */
export function CollectionEntry({
  sheet,
  army,
  onCountsAs,
  onRemove,
}: {
  sheet: Datasheet
  army: readonly Datasheet[]
  onCountsAs: () => void
  onRemove: () => void
}) {
  const counts = useQuery(collectionCountsQuery())
  const progress = useQuery(collectionProgressQuery())
  return (
    <li data-unit={sheet.name} className="@container/card flex flex-wrap items-start gap-3 border-b border-edge bleed-px-0 py-4">
      <div className="contents">
        <CollectionPhoto entryId={sheet.id} name={sheet.name} army={army} large />
      </div>
      <div className="flex min-w-0 grow basis-54 flex-col gap-2.5">
        <div className="flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <FactionReferenceLink
              to="/factions/$catalogueId/datasheets/$entryId"
              params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
              className="break-words text-base font-semibold text-bone underline-offset-4 hover:text-info hover:underline"
            >
              {sheet.name}
            </FactionReferenceLink>
          </span>
          <EntryMenu name={sheet.name} onCountsAs={onCountsAs} onRemove={onRemove} />
        </div>
        {/* Want more ends the shelf line rather than sharing the name's line, so a long name wraps less. */}
        <div className="-my-1 flex items-center gap-2">
          <span className="min-w-0 flex-1">
            {counts.isPending || progress.isPending ? (
              <div className="h-px bg-edge" />
            ) : (
              <ShelfLine owned={counts.data?.[sheet.id] ?? 1} {...(progress.data?.[sheet.id] ?? { built: 0, painted: 0 })} />
            )}
          </span>
          <WantMore entryId={sheet.id} name={sheet.name} onShelf={counts.isPending ? null : (counts.data?.[sheet.id] ?? 1)} />
        </div>
        <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
        <CollectionCountsAs entryId={sheet.id} candidates={army} />
      </div>
    </li>
  )
}

function EntryMenu({ name, onCountsAs, onRemove }: { name: string; onCountsAs: () => void; onRemove: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            data-onboarding="collection-menu"
            variant="ghost"
            size="icon-sm"
            className="text-faint"
            aria-label={`Actions for ${name}`}
          />
        }
      >
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={onCountsAs}>
          <Shuffle /> Can also be…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <Trash2 /> Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * More of a datasheet the player already has, wanted apart from those on the shelf: "Want more" until they want some, then
 * how many. The counter and the move to the shelf open from it, as the same rows the army's wishlist shows.
 */
function WantMore({ entryId, name, onShelf }: { entryId: string; name: string; onShelf: number | null }) {
  const wishes = useQuery(collectionWishesQuery())
  const mutation = useCollectionWantedMutation()
  const wanted = wishes.data?.[entryId] ?? 0
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm" className={`h-6 shrink-0 px-2 text-xs ${wanted ? 'text-info' : 'text-dim hover:text-bone'}`} />
        }
      >
        {/* The name is read with the visible words, so a screen reader hears which card the button belongs to. */}
        {wanted ? (
          <span>
            {wanted}
            <span className="sr-only"> more {name}</span> wanted
          </span>
        ) : (
          <span>
            Want more<span className="sr-only"> {name}</span>
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-auto max-w-[calc(100vw-2rem)] space-y-3 p-3 text-bone">
        <PopoverTitle className="text-sm">{name} you want</PopoverTitle>
        <p className="text-xs text-dim">Counted apart from those on your shelf.</p>
        <div className="flex flex-wrap items-center gap-2">
          <ModelCounter
            count={wishes.isPending ? null : wanted}
            label={`wanted ${name}`}
            inputLabel={`${name} models wanted`}
            min={0}
            max={MAX_COLLECTION_MODELS}
            blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
            onChange={(next) => mutation.mutateAsync({ entryId, wanted: next })}
          />
          {wanted ? <WishToCollection entryId={entryId} name={name} wanted={wanted} onShelf={onShelf} labelled /> : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}

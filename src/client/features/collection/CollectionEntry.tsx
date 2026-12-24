import { EllipsisVertical, Shuffle, Trash2 } from 'lucide-react'
import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import type { FactionPresentation } from '../../components/FactionMark'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { DropdownMenuItem } from '../../components/Menu'
import { ModelCounter } from '../../components/ModelCounter'
import type { SourceTaggedDatasheet } from '../../datasheetSources'
import { useCollectionWantedMutation } from '../../useCollection'
import { CollectionCountsAs } from './CollectionCountsAs'
import { CollectionEntryCounts, EntryCountsText } from './CollectionEntryCounts'
import { CollectionPhoto, PhotoSquare } from './CollectionPhoto'
import { ShelfLine } from './ShelfLine'
import { useDrawnControls } from './useDrawnControls'
import { WishToCollection } from './WishToCollection'

export type Datasheet = SourceTaggedDatasheet & {
  id: string
  slug: string
  catalogueId: string
  faction: string
  presentation?: FactionPresentation
}

/** What the player holds of one datasheet; a count is null while it is loading. */
type Holding = {
  models: number | null
  built: number | null
  painted: number | null
  wanted: number | null
  photos?: readonly string[]
  countsAs?: readonly string[]
}

/**
 * One datasheet on the player's shelf, beside a square of their photo. More of it the player wants is a word at the end of
 * its shelf line, its counter a tap away, so wanting more never changes the card's height.
 *
 * A row past the `first` ones starts without its controls: the same name, link, counts and height, at a fraction of the page.
 * It takes what it shows as props and is memoized, so a change to one datasheet redraws that row alone.
 */
export const CollectionEntry = memo(function CollectionEntry({
  sheet,
  army,
  first,
  models,
  built,
  painted,
  wanted,
  photos,
  countsAs,
  onCountsAs,
  onRemove,
}: Holding & {
  sheet: Datasheet
  army: readonly Datasheet[]
  first: boolean
  onCountsAs: (sheet: Datasheet) => void
  onRemove: (sheet: Datasheet) => void
}) {
  const [row, controls] = useDrawnControls<HTMLLIElement>(first)
  return (
    <li ref={row} data-unit={sheet.name} className="@container/card flex flex-wrap items-start gap-3 border-b border-edge bleed-px-0 py-4">
      {controls ? (
        <CollectionPhoto entryId={sheet.id} name={sheet.name} army={army} photos={photos} countsAs={countsAs} />
      ) : (
        <PhotoSquare photo={photos?.[0]} />
      )}
      <div className="flex min-w-0 grow basis-54 flex-col gap-2.5">
        {/* The name's link stays the same element when the controls arrive, so focus on it is kept. */}
        <div className={controls ? 'flex items-start gap-2' : 'flex min-h-7 pr-9'}>
          <span className="min-w-0 flex-1">
            <FactionReferenceLink
              to="/factions/$catalogueId/datasheets/$entryId"
              params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
              className="break-words text-base font-semibold text-bone underline-offset-4 hover:text-info hover:underline"
            >
              {sheet.name}
            </FactionReferenceLink>
          </span>
          {controls ? <EntryMenu name={sheet.name} onCountsAs={() => onCountsAs(sheet)} onRemove={() => onRemove(sheet)} /> : null}
        </div>
        {/* Want more ends the shelf line rather than sharing the name's line, so a long name wraps less. */}
        <div className="-my-1 flex items-center gap-2">
          <span className="min-w-0 flex-1">
            {models === null || built === null || painted === null ? (
              <div className="h-px bg-edge" />
            ) : (
              <ShelfLine owned={models} built={built} painted={painted} ticked={controls} />
            )}
          </span>
          {controls ? (
            <WantMore entryId={sheet.id} name={sheet.name} wanted={wanted} onShelf={models} />
          ) : (
            <span className="flex h-6 items-center px-2 text-xs text-dim">{wanted ? `${wanted} wanted` : 'Want more'}</span>
          )}
        </div>
        {controls ? (
          <CollectionEntryCounts entryId={sheet.id} name={sheet.name} models={models} built={built} painted={painted} />
        ) : (
          <EntryCountsText models={models} built={built} painted={painted} />
        )}
        <CollectionCountsAs saved={countsAs} candidates={army} />
      </div>
    </li>
  )
})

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
function WantMore({ entryId, name, wanted, onShelf }: { entryId: string; name: string; wanted: number | null; onShelf: number | null }) {
  const mutation = useCollectionWantedMutation()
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
            count={wanted}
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

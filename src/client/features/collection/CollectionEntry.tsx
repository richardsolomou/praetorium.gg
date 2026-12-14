import { useQuery } from '@tanstack/react-query'
import { EllipsisVertical, Shuffle, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { DropdownMenuItem } from '../../components/Menu'
import type { SourceTaggedDatasheet } from '../../datasheetSources'
import { collectionCountsQuery, collectionProgressQuery } from '../../queries'
import { CollectionCountsAs } from './CollectionCountsAs'
import { CollectionEntryCounts } from './CollectionEntryCounts'
import { CollectionPhoto } from './CollectionPhoto'
import { ShelfLine } from './ShelfLine'

export type Datasheet = SourceTaggedDatasheet & {
  id: string
  slug: string
  catalogueId: string
  faction: string
  presentation?: FactionPresentation
}

/**
 * One datasheet in an army, beside a square of the player's photo. A datasheet only wanted takes the same card, its army's
 * mark in place of the photo, so the counters read the same down the shelf.
 */
export function CollectionEntry({
  sheet,
  owned,
  army,
  onCountsAs,
  onRemove,
}: {
  sheet: Datasheet
  owned: boolean
  army: readonly Datasheet[]
  onCountsAs: () => void
  onRemove: () => void
}) {
  const counts = useQuery(collectionCountsQuery())
  const progress = useQuery(collectionProgressQuery())
  return (
    <li data-unit={sheet.name} className="@container/card flex flex-wrap items-start gap-3 border-b border-edge bleed-px-0 py-4">
      <div className="contents">
        {owned ? (
          <CollectionPhoto entryId={sheet.id} name={sheet.name} army={army} large />
        ) : (
          <span className="grid aspect-square w-20 shrink-0 place-items-center rounded-xl border border-edge bg-sunken @[22rem]/card:w-24">
            {sheet.presentation ? <FactionMark faction={sheet.presentation} size="md" /> : null}
          </span>
        )}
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
            {owned ? null : <span className="mt-0.5 block text-xs text-dim">Not on your shelf yet</span>}
          </span>
          {owned ? <EntryMenu name={sheet.name} onCountsAs={onCountsAs} onRemove={onRemove} /> : null}
        </div>
        {!owned || counts.isPending || progress.isPending ? (
          <div className="h-px bg-edge" />
        ) : (
          <ShelfLine owned={counts.data?.[sheet.id] ?? 1} {...(progress.data?.[sheet.id] ?? { built: 0, painted: 0 })} />
        )}
        <CollectionEntryCounts entryId={sheet.id} name={sheet.name} owned={owned} />
        {owned ? <CollectionCountsAs entryId={sheet.id} candidates={army} /> : null}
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

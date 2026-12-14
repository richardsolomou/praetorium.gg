import { useQuery } from '@tanstack/react-query'
import { Star } from 'lucide-react'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import { ModelCounter } from '../../components/ModelCounter'
import { collectionCountsQuery, collectionProgressQuery, collectionWishesQuery } from '../../queries'
import {
  useCollectionCountMutation,
  useCollectionMutation,
  useCollectionProgressMutation,
  useCollectionWantedMutation,
} from '../../useCollection'
import { CollectionCount } from './CollectionCount'
import { WishToCollection } from './WishToCollection'

/**
 * Built models are some of those owned, and painted models some of those built, so each counter is bounded by the one before.
 * Wanted models are counted apart from those owned, under a rule, so a datasheet the player has and wants more of stays one card.
 * The rows share one grid, so their buttons line up; too narrow for that, as with large text, each row wraps.
 * A datasheet only wanted shows the same rows at none owned: raising Owned puts it on the shelf.
 */
export function CollectionEntryCounts({ entryId, name, owned }: { entryId: string; name: string; owned: boolean }) {
  const counts = useQuery(collectionCountsQuery())
  const { data: progress, isPending } = useQuery(collectionProgressQuery())
  const wishes = useQuery(collectionWishesQuery())
  const mutation = useCollectionProgressMutation()
  const models = !owned ? 0 : counts.isPending ? null : (counts.data?.[entryId] ?? 1)
  const built = !owned ? 0 : isPending || models === null ? null : (progress?.[entryId]?.built ?? 0)
  const painted = !owned ? 0 : built === null ? null : (progress?.[entryId]?.painted ?? 0)
  return (
    <span data-onboarding="collection-counts" className="@container block">
      <span className="grid grid-cols-1 items-center justify-start gap-x-2 gap-y-1.5 @[13.5rem]:grid-cols-[auto_auto_auto]">
        {owned ? <CollectionCount entryId={entryId} name={name} row caption="Owned" /> : <FirstModels entryId={entryId} name={name} />}
        <ModelCounter
          count={built}
          label={`built ${name}`}
          inputLabel={`${name} models built`}
          min={0}
          max={models ?? 0}
          blocked={models ? `Only ${models} owned` : 'None owned yet'}
          row
          caption="Built"
          maxAction={owned}
          onChange={(next) => mutation.mutateAsync({ entryId, built: next, painted: Math.min(painted ?? 0, next) })}
        />
        <ModelCounter
          count={painted}
          label={`painted ${name}`}
          inputLabel={`${name} models painted`}
          min={0}
          max={built ?? 0}
          blocked={built ? `Only ${built} built` : 'None built yet'}
          row
          caption="Painted"
          maxAction={owned}
          onChange={(next) => mutation.mutateAsync({ entryId, built: built ?? 0, painted: next })}
        />
        <Wanted entryId={entryId} name={name} wanted={wishes.isPending ? null : (wishes.data?.[entryId] ?? 0)} onShelf={models} />
      </span>
    </span>
  )
}

/** Owned at none: the first models put the datasheet on the shelf. */
function FirstModels({ entryId, name }: { entryId: string; name: string }) {
  const add = useCollectionMutation()
  const count = useCollectionCountMutation()
  return (
    <ModelCounter
      count={0}
      label={name}
      inputLabel={`${name} models owned`}
      max={MAX_COLLECTION_MODELS}
      blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
      row
      caption="Owned"
      onChange={async (models) => {
        if (!models) return
        await add.mutateAsync({ entryId, owned: true })
        if (models > 1) await count.mutateAsync({ entryId, models })
      }}
    />
  )
}

function Wanted({ entryId, name, wanted, onShelf }: { entryId: string; name: string; wanted: number | null; onShelf: number | null }) {
  const mutation = useCollectionWantedMutation()
  return (
    <span className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-dashed border-edge pt-1.5 @[13.5rem]:grid @[13.5rem]:grid-cols-subgrid">
      <span className="flex items-center gap-1 text-xs text-info">
        <Star aria-hidden className="size-3" /> Wanted
      </span>
      <ModelCounter
        count={wanted}
        label={`wanted ${name}`}
        inputLabel={`${name} models wanted`}
        min={0}
        max={MAX_COLLECTION_MODELS}
        blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
        onChange={(next) => mutation.mutateAsync({ entryId, wanted: next })}
      />
      <span>{wanted ? <WishToCollection entryId={entryId} name={name} wanted={wanted} onShelf={onShelf} /> : null}</span>
    </span>
  )
}

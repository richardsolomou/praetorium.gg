import { useQuery } from '@tanstack/react-query'
import { ModelCounter } from '../../components/ModelCounter'
import { collectionCountsQuery, collectionProgressQuery } from '../../queries'
import { useCollectionProgressMutation } from '../../useCollection'
import { CollectionCount } from './CollectionCount'

/**
 * Built models are some of those owned, and painted models some of those built, so each counter is bounded by the one before.
 * The three stack as rows of one grid, so their buttons line up; too narrow for that, as with large text, each row wraps.
 */
export function CollectionEntryCounts({ entryId, name }: { entryId: string; name: string }) {
  const counts = useQuery(collectionCountsQuery())
  const { data: progress, isPending } = useQuery(collectionProgressQuery())
  const mutation = useCollectionProgressMutation()
  const models = counts.isPending ? null : (counts.data?.[entryId] ?? 1)
  const built = isPending || models === null ? null : (progress?.[entryId]?.built ?? 0)
  const painted = built === null ? null : (progress?.[entryId]?.painted ?? 0)
  return (
    <span data-onboarding="collection-counts" className="@container block">
      <span className="grid grid-cols-1 items-center justify-start gap-x-2 gap-y-1.5 @[12.5rem]:grid-cols-[auto_auto_auto]">
        <CollectionCount entryId={entryId} name={name} row caption="Owned" />
        <ModelCounter
          count={built}
          label={`built ${name}`}
          inputLabel={`${name} models built`}
          min={0}
          max={models ?? 0}
          blocked={`Only ${models ?? 0} owned`}
          row
          caption="Built"
          maxAction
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
          maxAction
          onChange={(next) => mutation.mutateAsync({ entryId, built: built ?? 0, painted: next })}
        />
      </span>
    </span>
  )
}

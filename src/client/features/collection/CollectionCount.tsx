import { useQuery } from '@tanstack/react-query'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import { ModelCounter } from '../../components/ModelCounter'
import { collectionCountsQuery } from '../../queries'
import { useCollectionCountMutation } from '../../useCollection'

export function CollectionCount({
  entryId,
  name,
  compact = false,
  row = false,
  caption,
}: {
  entryId: string
  name: string
  compact?: boolean
  row?: boolean
  caption?: string
}) {
  // This datasheet's count alone, so a change to another leaves this counter as it is.
  const { data: models = 1, isPending } = useQuery({ ...collectionCountsQuery(), select: (counts) => counts[entryId] })
  const mutation = useCollectionCountMutation()
  return (
    <ModelCounter
      count={isPending ? null : models}
      label={name}
      inputLabel={`${name} models owned`}
      max={MAX_COLLECTION_MODELS}
      blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
      compact={compact}
      row={row}
      caption={caption}
      onChange={(next) => mutation.mutateAsync({ entryId, models: next })}
    />
  )
}

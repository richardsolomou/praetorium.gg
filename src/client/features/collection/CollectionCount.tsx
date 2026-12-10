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
  const { data: counts, isPending } = useQuery(collectionCountsQuery())
  const mutation = useCollectionCountMutation()
  return (
    <ModelCounter
      count={isPending ? null : (counts?.[entryId] ?? 1)}
      label={name}
      inputLabel={`${name} models owned`}
      max={MAX_COLLECTION_MODELS}
      blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
      compact={compact}
      row={row}
      caption={caption}
      onChange={(models) => mutation.mutateAsync({ entryId, models })}
    />
  )
}

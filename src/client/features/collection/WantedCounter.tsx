import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import { ModelCounter } from '../../components/ModelCounter'
import { useCollectionWantedMutation } from '../../useCollection'

/** How many models of a datasheet the player wants, saved as it changes. */
export function WantedCounter({
  entryId,
  wanted,
  label,
  inputLabel,
}: {
  entryId: string
  wanted: number | null
  label: string
  inputLabel: string
}) {
  const mutation = useCollectionWantedMutation()
  return (
    <ModelCounter
      count={wanted}
      label={label}
      inputLabel={inputLabel}
      min={0}
      max={MAX_COLLECTION_MODELS}
      blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
      onChange={(next) => mutation.mutateAsync({ entryId, wanted: next })}
    />
  )
}

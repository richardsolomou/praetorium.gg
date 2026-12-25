import { queryResource, type LocalOperation } from '../../contracts/localState'
import { collectionCountsAsKey, collectionCountsKey, collectionKey, collectionProgressKey } from '../queries/queryKeys'

const owned = queryResource(collectionKey())
const counts = queryResource(collectionCountsKey())
const progress = queryResource(collectionProgressKey())
const countsAs = queryResource(collectionCountsAsKey())

/**
 * The saved queue lists these, but an older installed mobile shell reads it back with a schema that drops that list, so
 * they are named from fields every shell keeps.
 */
export function changedBeside(operation: LocalOperation): readonly string[] {
  if (operation.related) return operation.related
  switch (operation.kind) {
    case 'moveCollectionWishes':
      return [owned, counts]
    case 'setCollectionModels':
      return [progress]
    case 'setOwned':
      return (operation.input as { input?: { owned?: boolean } } | undefined)?.input?.owned === false ? [counts, progress, countsAs] : []
    default:
      return []
  }
}

import { queryResource, type LocalOperation } from '../../contracts/localState'
import { collectionCountsAsKey, collectionCountsKey, collectionKey, collectionProgressKey } from '../queries/queryKeys'

const owned = queryResource(collectionKey())
const counts = queryResource(collectionCountsKey())
const progress = queryResource(collectionProgressKey())
const countsAs = queryResource(collectionCountsAsKey())

/**
 * Documents an action changed on this device beside its own. The saved queue lists them, but an older installed mobile
 * shell reads the queue back with a schema that drops that list, so the actions that change other documents (see
 * `actionFunctions`) are named here too, read from fields every shell keeps.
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

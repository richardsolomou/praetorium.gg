import { catalogueEditionLoaders } from '../../src/server/catalogueEditions'
import { loadSnapshot } from './catalogueSnapshotLoad'

/** The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at. */
export function snapshotEditions(directory: string) {
  const { catalogue, rules } = loadSnapshot(directory)
  return catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
  )
}

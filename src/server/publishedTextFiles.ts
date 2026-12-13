import { app } from './app'
import type { TextLocations } from '../core/sourceText'
import { readCatalogueComposition } from './catalogueComposition'
import { catalogueDirectory } from './catalogueIndex'
import { memoUntilSnapshotChanges } from './snapshotMemo'
import { textHomesSteps, textSourceFiles } from './sourceTexts'
import { completeStepsCooperatively } from './canonicalCatalogue'

/** Where each file a rules-text token names lives upstream, for answers that find the summary of a token's rule. */
export const publishedTextLocations = () => app().textLocations()

/** `publishedTextLocations` for one catalogue directory, which its loader reads once. */
export const textLocationsIn = (directory: string): TextLocations => ({
  files: textSourceFiles(directory, readCatalogueComposition(directory)),
})

/** The current file holding a string, by hash, for a token that names a file the active snapshot replaced; null where none does. */
export const textHomeOf = () =>
  memoUntilSnapshotChanges('text-homes', null, async () => {
    const directory = catalogueDirectory()
    return completeStepsCooperatively(textHomesSteps(directory, readCatalogueComposition(directory)))
  })

import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { calculateRosterPrice } from '../shared/pricing'
import { savedVersionsRead } from '../shared/vsDataBuild'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { savedVersionSteps } from './catalogueIndex'

/** Reads take turns: two at once would make a request in between wait for a step of each. */
let reading: Promise<unknown> = Promise.resolve()

/**
 * Reads the earlier rules versions `list` prices in, giving way between steps; pricing would otherwise read one
 * synchronously, with the same result, and hold every other request.
 */
export async function loadSavedVersions(
  loaded: LoadedCatalogue | null,
  list: Pick<Parameters<typeof calculateRosterPrice>[0], 'catalogueId' | 'detachmentIds' | 'units'>,
) {
  if (!loaded) return
  const versions = savedVersionsRead(loaded, list, list.units)
  const steps = savedVersionSteps(loaded, versions)
  if (steps.next().done) return
  const read = reading.then(() => completeStepsCooperatively(steps))
  reading = read.catch(() => undefined)
  await read
}

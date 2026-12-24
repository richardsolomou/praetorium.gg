import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { calculateRosterPrice } from '../shared/pricing'
import { savedVersionsRead } from '../shared/vsDataBuild'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { savedVersionSteps } from './catalogueIndex'

/** The read under way: two at once would take turns, and a request in between would wait for a step of each. */
let reading: Promise<unknown> = Promise.resolve()

/**
 * Reads the earlier rules versions pricing `list` needs, between other requests, before it is priced. Pricing reads one
 * nothing has read yet at once, which holds every other request, so this only saves them the wait: a list priced without
 * it, or while another read of the version is under way, prices the same.
 */
export async function loadSavedVersions(
  loaded: LoadedCatalogue | null,
  list: Pick<Parameters<typeof calculateRosterPrice>[0], 'catalogueId' | 'detachmentIds' | 'units'>,
) {
  if (!loaded) return
  const versions = savedVersionsRead(loaded, list, list.units)
  // One already read has no step left, and waits for no other.
  const steps = savedVersionSteps(loaded, versions)
  if (steps.next().done) return
  const read = reading.then(() => completeStepsCooperatively(steps))
  reading = read.catch(() => undefined)
  await read
}

import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { calculateRosterPrice } from '../shared/pricing'
import { savedVersionsRead } from '../shared/vsDataBuild'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { savedVersionSteps } from './catalogueIndex'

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
  if (versions.size) await completeStepsCooperatively(savedVersionSteps(loaded, versions))
}

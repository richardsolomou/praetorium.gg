import { pickerSteps } from '../shared/pickerUnits'
import { app } from './app'
import { completeStepsCooperatively, UNHURRIED } from './canonicalCatalogue'
import { pickersOpened } from './recentPickers'
import { reportServerFailure } from './serverTelemetry'

type PickerRequest = {
  catalogueId: string
  battleSize?: number
  waivedRules?: readonly string[]
  detachmentIds?: readonly string[]
}

/**
 * Each new battle size, detachment or waived rule prices every datasheet the book offers, so it gives way to other
 * requests.
 */
export async function preparePicker({ catalogueId, battleSize, waivedRules, detachmentIds }: PickerRequest, pace?: typeof UNHURRIED) {
  const instance = app()
  const loaded = await instance.catalogueFor(catalogueId)
  if (!loaded) return null
  const rules = await instance.rulesFor(catalogueId)
  await completeStepsCooperatively(pickerSteps(loaded, catalogueId, battleSize, waivedRules, detachmentIds), pace)
  return { loaded, rules }
}

/**
 * Every start and catalogue swap begins with no picker built, so the most recently opened are built again, until
 * `current` says a newer catalogue replaced the one they are for.
 */
export async function prepareRecentPickers(current: () => boolean) {
  const from = performance.now()
  let built = 0
  for (const picker of [...pickersOpened().list()]) {
    if (!current()) return
    if (app().loadsOnDemand(picker.catalogueId)) continue
    try {
      await preparePicker(picker, UNHURRIED)
      built++
    } catch (error) {
      reportServerFailure({ event: 'recent_picker_build_failed', error }, 'warn')
    }
  }
  if (built) console.log(`Built ${built} recent pickers in ${Math.round(performance.now() - from)}ms`)
}

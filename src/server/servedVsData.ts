import { app } from './app'
import { catalogueEditionId } from '../core/catalogueEdition'
import { type TextLocations, textTokensIn } from '../core/sourceText'
import { textHomeOf } from './publishedTextFiles'
import { printedRuleSummary, ruleSummaryFinder } from './referenceSummaries'
import { unitsInBook } from '../shared/vsDataAbilities'
import type { VsDataSummaries } from './vsDataSummaries'

/** The pinned VS Data releases the current catalogue serves. */
export const servedVsDataSummaries = () => app().vsDataSummaries()

/** What `summaries` say of the units of a catalogue's rules version, as datasheets and combatants read it. */
export const vsDataUnitsOf = (summaries: VsDataSummaries | null, catalogueId: string) => {
  const units = summaries?.unitsIn(catalogueEditionId(catalogueId))
  return units && unitsInBook(units, catalogueId)
}

/** `vsDataUnitsOf` the summaries the current catalogue serves. */
export const servedVsDataUnits = async (catalogueId: string) => vsDataUnitsOf(await servedVsDataSummaries(), catalogueId)

/**
 * `printedRuleSummary` for one answer, which reads where strings live now only when the answer names a file the snapshot
 * replaced, as only a battle or reminder saved before a data update does, so no other answer waits for that index.
 */
export async function answerRuleSummary(answer: unknown, locations: TextLocations) {
  const replaced = textTokensIn(JSON.stringify(answer) ?? '').some((token) => !(token.file in locations.files))
  const [summaries, homeOf] = await Promise.all([servedVsDataSummaries(), replaced ? textHomeOf() : null])
  return printedRuleSummary(ruleSummaryFinder(summaries, homeOf ? { homeOf, files: locations.files } : undefined))
}

import { app } from './app'
import { catalogueEditionId } from '../core/catalogueEdition'
import { type TextLocations, textTokensIn } from '../core/sourceText'
import type { BattleView } from '../core/battleView'
import { publishedTextLocations, textHomeOf } from './publishedTextFiles'
import { printedRuleSummary, reminderSummary, ruleSummaryFinder, servedRuleSummary } from './referenceSummaries'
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
export const answerRuleSummary = async (answer: unknown, locations: TextLocations) =>
  printedRuleSummary(await answerSummaryFinder(answer, locations))

/** The `ruleSummaryFinder` for one answer, as `answerRuleSummary` reads it. */
async function answerSummaryFinder(answer: unknown, locations: TextLocations) {
  const replaced = textTokensIn(JSON.stringify(answer) ?? '').some((token) => !(token.file in locations.files))
  const [summaries, homeOf] = await Promise.all([servedVsDataSummaries(), replaced ? textHomeOf() : null])
  return ruleSummaryFinder(summaries, homeOf ? { homeOf, files: locations.files } : undefined)
}

/**
 * A battle with each alert of the seat's own roster carrying the summary its battle screen shows (`reminderSummary`),
 * naming its VS Data record, as the words it prints alone mostly find none; null where the screen shows it by its name
 * alone, so the answer points at where its words are instead.
 */
export async function withReminderSummaries<T extends { view: BattleView }>(screen: T): Promise<T> {
  const { players } = screen.view
  if (!players.some(({ roster }) => roster?.reminders?.length)) return screen
  const finder = await answerSummaryFinder(screen, await publishedTextLocations())
  const withSummaries = players.map((player) => {
    const { roster } = player
    if (!roster?.reminders?.length) return player
    const reminders = roster.reminders.map((reminder) => {
      const summary = reminderSummary(finder, reminder, roster.built)
      return { ...reminder, ruleSummary: summary && servedRuleSummary(summary) }
    })
    return { ...player, roster: { ...roster, reminders } }
  })
  return { ...screen, view: { ...screen.view, players: withSummaries } }
}

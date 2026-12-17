import { app } from './app'
import { catalogueEditionId } from '../core/catalogueEdition'
import type { BattleView } from '../core/battleView'
import { reminderSummary, ruleSummaryFinder, servedRuleSummary } from './referenceSummaries'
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
 * A battle with each alert of the seat's own roster carrying the summary its battle screen shows (`reminderSummary`),
 * naming its VS Data record, as the words it prints alone mostly find none; null where the screen shows it by its name
 * alone.
 */
export async function withReminderSummaries<T extends { view: BattleView }>(screen: T): Promise<T> {
  const { players } = screen.view
  if (!players.some(({ roster }) => roster?.reminders?.length)) return screen
  const finder = ruleSummaryFinder(await servedVsDataSummaries())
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

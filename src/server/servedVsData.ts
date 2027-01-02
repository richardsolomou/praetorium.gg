import { app } from './app'
import { catalogueEditionId } from '../core/catalogueEdition'
import type { BattleView } from '../core/battleView'
import { reminderSummary, ruleSummaryFinder, servedRuleSummary } from './referenceSummaries'
import { RecentlyUsed, remember } from '../core/collections'
import type { VsDataUnits } from '../shared/vsData'
import { unitsInBook } from '../shared/vsDataAbilities'
import type { VsDataSummaries } from './vsDataSummaries'

/** Readers send the book, so made-up IDs must not fill memory. */
const BOOKS_HELD = 128
const unitsByBook = new WeakMap<VsDataUnits, RecentlyUsed<string, VsDataUnits>>()

export const servedVsDataSummaries = () => app().vsDataSummaries()

/** As datasheets and combatants read a catalogue's units. */
export const vsDataUnitsOf = (summaries: VsDataSummaries | null, catalogueId: string) => {
  const units = summaries?.unitsIn(catalogueEditionId(catalogueId))
  if (!units) return units
  const books = remember(unitsByBook, units, () => new RecentlyUsed<string, VsDataUnits>(BOOKS_HELD))
  return remember(books, catalogueId, () => unitsInBook(units, catalogueId))
}

export const servedVsDataUnits = async (catalogueId: string) => vsDataUnitsOf(await servedVsDataSummaries(), catalogueId)

/**
 * Each alert of the seat's own roster carries the summary its battle screen shows (`reminderSummary`); null where the
 * screen shows none.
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

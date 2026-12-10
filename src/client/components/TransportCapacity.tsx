import { bold, line } from '../../shared/vsDataUnitLines'
import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useUnitAbilitySummary, useVsDataSummaries, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary, and VS Data's Firing Deck where none of the sheet's `abilities` states that number,
 * as a rules version without VS Data's construction keeps the catalogue's. Where the abilities show a Transport card by its
 * VS Data summary (`vsDataId`, as a card with no printed text does), that card states the capacity, so the typed one is
 * left out once the summary answers, and kept where it has none.
 * Null where there is none of these, so its section can be left out.
 */
export function useTransportCapacity(
  catalogueId: string,
  entryId: string,
  rule: boolean,
  abilities: readonly { name: string; description?: string | null; vsDataId?: string }[],
  /** The sheet's own VS Data unit (`Datasheet.vsUnitId`), read where its entry names none. */
  vsUnitId?: string,
) {
  const unit = useVsDataUnit(catalogueId, entryId, true, vsUnitId)
  const summary = useUnitAbilitySummary('Transport', rule)
  const card = abilities.find((ability) => ability.name.trim().toUpperCase() === 'TRANSPORT' && !ability.description)?.vsDataId
  // Undefined while the card's summary is asked for, so the capacity does not show and then vanish.
  const carded = useVsDataSummaries(catalogueId, [card])(card ?? '')
  const statedByCard = Boolean(card) && carded !== null
  const deck = unit?.transport?.firingDeck
  const lines = [
    ...(summary || statedByCard || !unit ? [] : unitTransport(unit)),
    ...(deck !== undefined && !abilities.some((ability) => ability.name.trim().toLowerCase() === `firing deck ${deck}`)
      ? [line(bold(`Firing Deck ${deck}`), '.')]
      : []),
  ]
  if (!summary && !lines.length) return null
  return (
    <>
      {summary ? <RuleSummaryText summary={summary} className="mt-0" /> : null}
      {lines.map((runs) => (
        <p key={textOf(runs)} className="text-sm text-dim">
          <Runs runs={runs} />
        </p>
      ))}
    </>
  )
}

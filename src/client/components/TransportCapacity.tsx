import { bold, line } from '../../shared/vsDataUnitLines'
import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useUnitAbilitySummary, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary, and VS Data's Firing Deck where none of the sheet's `abilities` states that number,
 * as a rules version without VS Data's construction keeps the catalogue's. Where the abilities already print a Transport
 * ability, its card shows the summary, so the section neither repeats it nor adds typed lines; where VS Data has no summary
 * for it, as an older downloaded rules copy may not, the card shows nothing and the typed lines stay.
 * Null where there is none of these, so its section can be left out.
 */
export function useTransportCapacity(catalogueId: string, entryId: string, rule: boolean, abilities: readonly { name: string }[]) {
  const unit = useVsDataUnit(catalogueId, entryId)
  const printed = abilities.some((ability) => ability.name.trim().toUpperCase() === 'TRANSPORT')
  const summary = useUnitAbilitySummary('Transport', rule || printed)
  const shown = printed ? null : summary
  const deck = unit?.transport?.firingDeck
  const lines = [
    ...(summary || !unit ? [] : unitTransport(unit)),
    ...(deck !== undefined && !abilities.some((ability) => ability.name.trim().toLowerCase() === `firing deck ${deck}`)
      ? [line(bold(`Firing Deck ${deck}`), '.')]
      : []),
  ]
  if (!shown && !lines.length) return null
  return (
    <>
      {shown ? <RuleSummaryText summary={shown} className="mt-0" /> : null}
      {lines.map((runs) => (
        <p key={textOf(runs)} className="text-sm text-dim">
          <Runs runs={runs} />
        </p>
      ))}
    </>
  )
}

import { bold, line } from '../../shared/vsDataUnitLines'
import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useUnitAbilitySummary, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary, and VS Data's Firing Deck where none of the sheet's `abilities` states one.
 * Null where there is none of these, so its section can be left out.
 */
export function useTransportCapacity(catalogueId: string, entryId: string, rule: boolean, abilities: readonly { name: string }[]) {
  const unit = useVsDataUnit(catalogueId, entryId)
  const summary = useUnitAbilitySummary('Transport', rule)
  const deck = unit?.transport?.firingDeck
  const lines = [
    ...(summary || !unit ? [] : unitTransport(unit)),
    ...(deck !== undefined && !abilities.some((ability) => /^firing deck\b/i.test(ability.name.trim()))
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

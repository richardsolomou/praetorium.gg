import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useUnitAbilitySummary, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary. Null where there is neither, so its section can be left out.
 */
export function useTransportCapacity(catalogueId: string, entryId: string, rule: boolean) {
  const unit = useVsDataUnit(catalogueId, entryId)
  const summary = useUnitAbilitySummary('Transport', rule)
  if (summary) return <RuleSummaryText summary={summary} className="mt-0" />
  const facts = unit ? unitTransport(unit) : []
  return facts.length
    ? facts.map((line) => (
        <p key={textOf(line)} className="text-sm text-dim">
          <Runs runs={line} />
        </p>
      ))
    : null
}

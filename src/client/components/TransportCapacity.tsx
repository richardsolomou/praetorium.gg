import { ruleSummaryBlocks } from '../../contracts/rules'
import { escapeRegExp } from '../../core/text'
import { bold, line, type Line } from '../../shared/vsDataUnitLines'
import { blocksText, RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useUnitAbilitySummary, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary or the summary misses one of the typed passenger keywords (as one spelling
 * BEAST SNAGGA as BEAST SNAGGAS), and VS Data's Firing Deck where none of the sheet's `abilities` states that number, as a
 * rules version without VS Data's construction keeps the catalogue's.
 * Null where there is none of these, so its section can be left out.
 */
export function useTransportCapacity(catalogueId: string, entryId: string, rule: boolean, abilities: readonly { name: string }[]) {
  const unit = useVsDataUnit(catalogueId, entryId)
  const summary = useUnitAbilitySummary('Transport', rule)
  const deck = unit?.transport?.firingDeck
  const typed = unit ? unitTransport(unit) : []
  const lines = [
    ...(summary && namesEveryKeyword(blocksText(ruleSummaryBlocks(summary)), typed) ? [] : typed),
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

/** Whether `text` names every keyword the typed capacity lines print in bold, each whole, digits counting as part of a word. */
function namesEveryKeyword(text: string, typed: readonly Line[]) {
  const said = text.toUpperCase()
  const whole = (keyword: string) => new RegExp(`(?<![A-Z0-9])${escapeRegExp(keyword.toUpperCase())}(?![A-Z0-9])`).test(said)
  return typed.every((runs) => runs.every((run) => !run.bold || whole(run.text)))
}

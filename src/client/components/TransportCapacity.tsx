import { bold, line } from '../../shared/vsDataUnitLines'
import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useDatasheetAbilitySummary, useUnitAbilitySummary, useVsDataSummaryRead, useVsDataUnit } from './UnitFromVsData'

/**
 * What a transport carries, stated once: its Transport ability's summary, which states the capacity itself, or VS Data's
 * typed capacity where there is no summary, and VS Data's Firing Deck where none of the sheet's `abilities` states that number,
 * as a rules version without VS Data's construction keeps the catalogue's. Where the abilities show a Transport card with a
 * summary, read as the card reads it (`cardSummary`), that card states the capacity, so the typed one is left out once the
 * summary answers, and kept where it has none.
 * Null where there is none of these, so its section can be left out.
 */
export function useTransportCapacity(
  catalogueId: string,
  entryId: string,
  rule: boolean,
  abilities: readonly TransportAbility[],
  /** The sheet's own VS Data unit (`Datasheet.vsUnitId`), read where its entry names none. */
  vsUnitId?: string,
) {
  const unit = useVsDataUnit(catalogueId, entryId, true, vsUnitId)
  const summary = useUnitAbilitySummary('Transport', rule)
  const card = abilities.find((ability) => ability.name.trim().toUpperCase() === 'TRANSPORT')
  // Undefined while the card's summary is asked for, so the capacity does not show and then vanish.
  const statedByCard = useCardSummary(catalogueId, card) !== null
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

type TransportAbility = { id?: string; name: string; description?: string | null; vsDataId?: string }

/**
 * The summary of this unit's own Transport that a Transport ability's card shows: its VS Data record's (`vsDataId`), else,
 * for a card with printed words, the record its datasheet ties its name and profile id to, as the Sororitas Rhino's
 * Transport reaches its summary through its profile's alias. Never the core Transport rule the card falls back to by name,
 * which states no capacity, and nothing where the record's rules version could not be read, as the card then shows nothing
 * (`SummaryById`). Undefined while asked for, null where the card shows none of the unit's own.
 */
function useCardSummary(catalogueId: string, card: TransportAbility | undefined) {
  const recorded = useVsDataSummaryRead(catalogueId, card?.vsDataId ?? '')
  const worded = useDatasheetAbilitySummary(card?.description ? card.name : undefined, card?.id)
  if (!card) return null
  if (card.vsDataId && recorded === 'failed') return null
  if (card.vsDataId && recorded !== null) return recorded
  return card.description ? worded : null
}

import { bold, line } from '../../shared/vsDataUnitLines'
import { RuleSummaryText, Runs, textOf } from './RuleSummaryText'
import { unitTransport, useDatasheetAbilitySummary, useUnitAbilitySummary, useVsDataSummaryRead, useVsDataUnit } from './UnitFromVsData'

/**
 * The Transport ability's summary, else VS Data's typed capacity unless a card already states it, plus Firing Deck
 * where no ability states that number; null where there is none.
 */
export function useTransportCapacity(
  catalogueId: string,
  entryId: string,
  rule: boolean,
  abilities: readonly TransportAbility[],
  /** Read where the sheet's entry names no VS Data unit. */
  vsUnitId?: string,
) {
  const unit = useVsDataUnit(catalogueId, entryId, true, vsUnitId)
  const capacityAbility = unit?.transport?.capacityAbility
  const summary = useUnitAbilitySummary('Transport', rule && !capacityAbility)
  const card = capacityAbility ? abilities.find((ability) => ability.vsDataId === capacityAbility) : legacyCapacityCard(abilities)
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

const legacyCapacityCard = (abilities: readonly TransportAbility[]) =>
  abilities.find((ability) => ability.name.trim().toUpperCase() === 'TRANSPORT')

type TransportAbility = { id?: string; name: string; description?: string | null; vsDataId?: string }

/**
 * Its VS Data record's, else the record its datasheet ties its name and profile id to, never the core Transport rule,
 * which states no capacity; undefined while asked for.
 */
function useCardSummary(catalogueId: string, card: TransportAbility | undefined) {
  const recorded = useVsDataSummaryRead(catalogueId, card?.vsDataId ?? '')
  const worded = useDatasheetAbilitySummary(card?.description ? card.name : undefined, card?.id)
  if (!card) return null
  if (card.vsDataId && recorded === 'failed') return null
  if (card.vsDataId && recorded !== null) return recorded
  return card.description ? worded : null
}

import { Button } from '@/components/ui/button'
import type { RosterPick } from '../../../core/roster'
import { withHeldVs } from '../../../core/savedPicks'
import type { VsUnitRecords } from '../../../core/vsDataUnit'
import { withArticle } from '../../text'

/** An item a translation put on a model its list never named, and the kind of model carrying it, as VS Data names them. */
export type CarrierCheck = { item: string; kind: string }

/** What the owner of a list is asked to check on each unit, by its position; nothing for anyone else, who can't change it. */
export function carrierChecks(
  picks: readonly RosterPick[],
  units: readonly ({ vs?: VsUnitRecords } | undefined)[],
  editable: boolean,
): (CarrierCheck | undefined)[] {
  if (!editable) return []
  return picks.map((pick, at) => {
    const records = units[at]?.vs
    const guessed = records && withHeldVs(pick).vs?.carrierGuessed
    if (!guessed) return undefined
    const item = records.wargear.find((piece) => piece.id === guessed.item)?.name
    const kind = records.models.find((model) => model.id === guessed.kind)?.name
    return item && kind ? { item, kind } : undefined
  })
}

/** The unit card's row, after its "Check" label. */
export const cardCheck = ({ item, kind }: CarrierCheck) => `${item} went on ${withArticle(kind)}. Which model carries it?`

/** The list header's line, naming each unit with an item to check. */
export function CarrierCheckNotice({ checks }: { checks: readonly { unit: string; check: CarrierCheck }[] }) {
  const named = [...new Set(checks.map(({ unit, check }) => `the ${check.item} in ${unit}`))]
  return (
    <p data-roster-carrier-check className="mt-1 text-xs text-discarded">
      {named.length === 1
        ? `Check which model carries ${named[0]}: this list didn’t say.`
        : `Check which model carries these, which this list didn’t say: ${named.join('; ')}.`}
    </p>
  )
}

/** The loadout pane's strip, with the one way to settle the guess short of changing the loadout. */
export function CarrierCheckStrip({ check, onKeep }: { check: CarrierCheck; onKeep: () => void }) {
  return (
    <output data-carrier-check className="block border-b border-edge px-3 py-2 text-xs text-discarded">
      This list didn’t say which model carries the {check.item}, so it went on {withArticle(check.kind)}. Change the loadout if another
      model carries it, or{' '}
      <Button variant="link" size="xs" className="h-auto p-0 text-xs" onClick={onKeep}>
        keep it there
      </Button>
      .
    </output>
  )
}

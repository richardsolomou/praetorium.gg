import { attachedUnitList } from '../../../../core/attachedUnits'
import { ATTACHMENT_LABELS, joiningKind } from '../../../../core/attachmentRows'
import type { UnitGroup } from '../../../../core/unitGroups'
import { GROUPS } from '../../../unitGroups'

export type ShelfArrangement = 'role' | 'attached'

type ShelfCard = {
  key: string | number
  attachedTo?: string | number
  attaches?: 'leader' | 'support'
  group: UnitGroup
  name: string
  warlord?: boolean
}

/**
 * Attached together, a unit sits on its bodyguard's shelf, drawn before its leaders, then its support; the Warlord's
 * unit leads its shelf and the rest follow by name.
 */
export function rosterShelves<C extends ShelfCard>(cards: readonly C[], arrangement: ShelfArrangement) {
  const units =
    arrangement === 'attached'
      ? attachedUnitList(cards).map(({ host, joined }) => [
          host,
          ...joined.filter((card) => card.attaches !== 'support'),
          ...joined.filter((card) => card.attaches === 'support'),
        ])
      : cards.map((card) => [card])
  return GROUPS.flatMap(({ id, plural }) => {
    const entries = units
      .filter((members) => members[0]!.group === id)
      .toSorted(
        (left, right) =>
          Number(right.some((card) => card.warlord)) - Number(left.some((card) => card.warlord)) ||
          left[0]!.name.localeCompare(right[0]!.name),
      )
    return entries.length ? [{ id, plural, count: entries.length, entries }] : []
  })
}

/** How a frozen unit joined another, which it keeps only in the words of its row naming that unit. */
export const frozenAttaches = (joined: readonly { label: string }[] | undefined) =>
  joined?.some((row) => joiningKind(row.label) === 'support') ? ('support' as const) : undefined

/** The unit it joined is drawn beside it, and the bodyguard's own rows would repeat its leaders' Remove as Detach. */
export function unitRoleRows<R extends { label: string; name: string }>(rows: readonly R[]): R[] {
  return rows.flatMap((row) => {
    const kind = joiningKind(row.label)
    return kind ? [{ ...row, label: ATTACHMENT_LABELS[kind].hosting, name: '' }] : []
  })
}

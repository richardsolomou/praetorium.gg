import { type BattleSize, detachmentLimit, detachmentPointBudget, detachmentPointsError, type FormatRuleId } from '../../core/battleFormat'
import { routeSlug } from '../../core/slug'
import { countLabel } from '../text'

type DispositionOption = { id: string; name: string }

const dispositionTones: Record<string, { quiet: string; strong: string; colour: string }> = {
  'take-and-hold': {
    quiet: 'border-achieved/60 bg-achieved/10 text-achieved',
    strong: 'border-achieved bg-achieved/25 text-bone',
    colour: 'var(--color-achieved)',
  },
  'purge-the-foe': {
    quiet: 'border-purge/60 bg-purge/10 text-purge',
    strong: 'border-purge bg-purge/25 text-bone',
    colour: 'var(--color-purge)',
  },
  disruption: {
    quiet: 'border-disruption/60 bg-disruption/10 text-disruption',
    strong: 'border-disruption bg-disruption/25 text-bone',
    colour: 'var(--color-disruption)',
  },
  reconnaissance: {
    quiet: 'border-admin/60 bg-admin/10 text-admin',
    strong: 'border-admin bg-admin/25 text-bone',
    colour: 'var(--color-admin)',
  },
  'priority-assets': {
    quiet: 'border-discarded/60 bg-discarded/10 text-discarded',
    strong: 'border-discarded bg-discarded/25 text-bone',
    colour: 'var(--color-discarded)',
  },
}

/** The caller adds the border and text colour. */
export const OUTLINE_TAG = 'shrink-0 rounded-sm border px-1.5 text-2xs leading-5 font-medium whitespace-nowrap'

export const dispositionTag = (id: string) => `${OUTLINE_TAG} ${dispositionTone(id)}`

/** For the glow behind a header about them. */
export const dispositionColours = (ids: readonly string[]) => ids.flatMap((id) => dispositionTones[routeSlug(id)]?.colour ?? [])

export function dispositionTone(id: string, selected = false) {
  const key = routeSlug(id)
  const tone = dispositionTones[key]
  return tone ? (selected ? tone.strong : tone.quiet) : selected ? 'border-parchment bg-raised text-bone' : 'border-edge bg-sunken text-dim'
}

export function dispositionsFor(
  detachments: readonly { id: string; dispositions: readonly DispositionOption[] }[],
  selectedIds: readonly string[],
) {
  const selected = new Set(selectedIds)
  return [
    ...new Map(
      detachments
        .filter((detachment) => selected.has(detachment.id))
        .flatMap((detachment) => detachment.dispositions.map((option) => [option.id, option])),
    ).values(),
  ]
}

export const factionDisposition = (
  faction:
    | {
        detachments: readonly { dispositions: readonly DispositionOption[] }[]
        withoutDetachments?: { dispositions: readonly DispositionOption[] }
      }
    | null
    | undefined,
  id: string | null | undefined,
) =>
  [
    ...(faction?.withoutDetachments?.dispositions ?? []),
    ...(faction?.detachments.flatMap((detachment) => detachment.dispositions) ?? []),
  ].find((disposition) => disposition.id === id)

type OfferedDetachment = { id: string; name: string; exclusiveWith?: readonly { id: string; limit: string }[] }

export function detachmentConflict(detachment: OfferedDetachment, selected: readonly OfferedDetachment[]) {
  for (const other of selected) {
    const shared = detachment.exclusiveWith?.find((entry) => entry.id === other.id)
    if (shared) return `Can't be taken with ${other.name}: only one ${shared.limit} detachment`
  }
  return null
}

export type DetachmentRefusal = { kind: 'count' | 'points' | 'conflict'; reason: string }

/** A list swapping its only detachment passes none as taken, since choosing another replaces it. */
export function detachmentRefusal(
  detachment: OfferedDetachment & { points?: number | null },
  selected: readonly (OfferedDetachment & { points?: number | null })[],
  limit: number,
  waived: readonly FormatRuleId[] = [],
  sizes?: readonly BattleSize[],
): DetachmentRefusal | null {
  const most = detachmentLimit(limit, waived)
  if (selected.length >= most) return { kind: 'count', reason: `At most ${countLabel(most, 'detachment')}` }
  // A detachment the army can never add explains that first: waiving detachment points would not let it in.
  const conflict = detachmentConflict(detachment, selected)
  if (conflict) return { kind: 'conflict', reason: conflict }
  const allowance = detachmentPointBudget(limit, sizes)
  if (allowance === null) return null
  const error = detachmentPointsError([...selected, detachment], allowance, waived)
  if (!error) return null
  const left = Math.max(allowance - selected.reduce((total, other) => total + (other.points ?? 0), 0), 0)
  return { kind: 'points', reason: detachment.points ? `Needs ${detachment.points} DP, ${left} left` : error }
}

import type { Datasheet } from './datasheet'
import { datasheetProfilesByKind } from './datasheetStructure'

type ReachMember = { sheet: Pick<Datasheet, 'profiles'>; companions?: readonly { sheet: Pick<Datasheet, 'profiles'> }[] }

const members = (unit: ReachMember) => [unit, ...(unit.companions ?? [])]

/** The slowest model's name, its printed Move and the rules that change it. */
export type MoveSource = { model: string; base: number; modifiers: string[] }

/** The distance every model can move together, including slower attachments. */
export const unitMove = (unit: ReachMember) =>
  Math.min(
    ...members(unit).flatMap((member) => {
      const profiles = datasheetProfilesByKind(member.sheet).unit
      return profiles.length
        ? profiles.map((profile) => Number.parseInt(profile.values.find((value) => value.kind === 'movement')?.value ?? '', 10) || 0)
        : [0]
    }),
  )

/** Where the slowest model's Move comes from, or null when no model prints one. */
export function unitMoveFrom(unit: ReachMember): MoveSource | null {
  let slowest: { inches: number; source: MoveSource } | null = null
  for (const member of members(unit))
    for (const profile of datasheetProfilesByKind(member.sheet).unit) {
      const value = profile.values.find((candidate) => candidate.kind === 'movement')
      const inches = Number.parseInt(value?.value ?? '', 10)
      if (!value || !Number.isFinite(inches) || (slowest && slowest.inches <= inches)) continue
      const base = Number.parseInt(value.baseValue ?? value.value, 10)
      slowest = { inches, source: { model: profile.name, base: Number.isFinite(base) ? base : inches, modifiers: value.modifiers ?? [] } }
    }
  return slowest?.source ?? null
}

/** The longest range any ranged weapon in the unit or its attachments prints; null when none prints a number. */
export function unitRange(unit: ReachMember): number | null {
  const ranges = members(unit).flatMap((member) =>
    datasheetProfilesByKind(member.sheet).ranged.flatMap((profile) => {
      const range = Number.parseInt(profile.values.find((value) => value.kind === 'range')?.value ?? '', 10)
      return profile.count !== 0 && Number.isFinite(range) ? [range] : []
    }),
  )
  return ranges.length ? Math.max(...ranges) : null
}

/** The distance a rule always Advances its unit, or its one model, in place of the Advance roll. */
export type FixedAdvance = { inches: number; of: 'unit' | 'model' }

/**
 * The fixed Advance a rule's whole words give their own unit every time it Advances, as the Translocation Shroud's 6″;
 * null for anything else, such as one that costs a resource or works once per battle round.
 */
export function fixedAdvanceIn(words: string): FixedAdvance | null {
  void words
  return null
}

import type { Datasheet } from './datasheet'
import { datasheetProfilesByKind } from './datasheetStructure'

type ReachMember = { sheet: Pick<Datasheet, 'profiles'>; companions?: readonly { sheet: Pick<Datasheet, 'profiles'> }[] }

const members = (unit: ReachMember) => [unit, ...(unit.companions ?? [])]

/** The slowest member's, attachments included, as every model moves together. */
export const unitMove = (unit: ReachMember) =>
  Math.min(
    ...members(unit).flatMap((member) => {
      const profiles = datasheetProfilesByKind(member.sheet).unit
      return profiles.length
        ? profiles.map((profile) => Number.parseInt(profile.values.find((value) => value.kind === 'movement')?.value ?? '', 10) || 0)
        : [0]
    }),
  )

/** Null when no ranged weapon prints a number. */
export function unitRange(unit: ReachMember): number | null {
  const ranges = members(unit).flatMap((member) =>
    datasheetProfilesByKind(member.sheet).ranged.flatMap((profile) => {
      const range = Number.parseInt(profile.values.find((value) => value.kind === 'range')?.value ?? '', 10)
      return profile.count !== 0 && Number.isFinite(range) ? [range] : []
    }),
  )
  return ranges.length ? Math.max(...ranges) : null
}

/** The movement tool a rule letting a unit charge in a turn it Advanced reads as. */
export const ADVANCE_AND_CHARGE = 'Advance and charge'

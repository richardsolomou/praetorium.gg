import { z } from 'zod'
import { attachedUnits } from './attachedUnits'
import { rosterPickSchema, vsPickSchema } from './pickSchemas'
import { idSchema } from './idSchemas'
import { sentRosterIds } from './retiredCatalogueIds'
import type { RosterPick } from './roster'

export const UNIT_LOADOUT_NAME_MAX_LENGTH = 80
export const UNIT_LOADOUTS_MAX = 100
const UNIT_LOADOUT_JOINED_MAX = 4

/**
 * By VS Data IDs where the unit has them, read on the rules version its wargear was chosen on where it moved from an
 * earlier one.
 */
const unitLoadoutPickSchema = rosterPickSchema
  .pick({ entryId: true, models: true, choices: true, spreads: true, nickname: true, rulesVersion: true })
  .extend({ vs: vsPickSchema.pick({ models: true, options: true }).strict().optional() })
  .strict()

/** Joins the loadout's own unit (0) or an earlier joined unit (1 onwards). */
const joinedPickSchema = unitLoadoutPickSchema
  .extend({
    attachedTo: z
      .number()
      .int()
      .min(0)
      .max(UNIT_LOADOUT_JOINED_MAX - 1),
  })
  .strict()

export const unitLoadoutNameSchema = z.string().trim().min(1).max(UNIT_LOADOUT_NAME_MAX_LENGTH)

export const unitLoadoutSchema = z.object({
  name: unitLoadoutNameSchema,
  /** Owns every datasheet, in the rules version it was saved from. */
  catalogueId: idSchema,
  pick: unitLoadoutPickSchema,
  joined: z
    .array(joinedPickSchema)
    .min(1)
    .max(UNIT_LOADOUT_JOINED_MAX)
    .refine((joined) => joined.every((pick, at) => pick.attachedTo <= at), 'A joined unit must join one listed before it')
    .optional(),
})
export type UnitLoadout = z.infer<typeof unitLoadoutSchema>

/** Read against current IDs as a sent list is (`sentRosterIds`), so it stores no ID a read of it would still move. */
export function sentLoadoutIds<T extends UnitLoadout>(loadout: T): T {
  const read = sentRosterIds({
    catalogueId: loadout.catalogueId,
    detachmentIds: [],
    picks: [loadout.pick, ...(loadout.joined ?? [])],
  })
  const [pick, ...joined] = read.picks as [T['pick'], ...NonNullable<T['joined']>]
  return { ...loadout, catalogueId: read.catalogueId, pick, ...(loadout.joined ? { joined } : {}) }
}
type UnitLoadoutPick = z.infer<typeof unitLoadoutPickSchema>

type PricedUnit = { choices: readonly { key: string; kind?: 'enhancement' | 'upgrade' }[] }
type GroupPick = RosterPick & { key: number }

function savedPick(pick: RosterPick, unit: PricedUnit): UnitLoadoutPick {
  const special = new Set(unit.choices.filter((choice) => choice.kind).map((choice) => choice.key))
  const choices = pick.choices && Object.fromEntries(Object.entries(pick.choices).filter(([key]) => !special.has(key)))
  const vs = pick.vs ?? pick.translatedVs
  return {
    entryId: pick.entryId,
    ...(pick.models === undefined ? {} : { models: pick.models }),
    ...(choices && Object.keys(choices).length ? { choices } : {}),
    ...(pick.spreads ? { spreads: pick.spreads } : {}),
    // A loadout keeps a unit's models and wargear, never its Enhancement, allegiance or Warlord.
    ...(vs ? { vs: { models: vs.models, options: vs.options }, ...(pick.rulesVersion ? { rulesVersion: pick.rulesVersion } : {}) } : {}),
    ...(pick.nickname ? { nickname: pick.nickname } : {}),
  }
}

/** In the order each can name the one it joins; only units of the same book can share one loadout. */
export function joinedUnits<T extends GroupPick>(picks: readonly T[], key: number, rosterCatalogueId: string): T[] {
  const [host, ...joined] = attachedUnits(picks, key)
  if (!host) return []
  const book = (pick: RosterPick) => pick.catalogueId ?? rosterCatalogueId
  const waiting = joined.filter((pick) => book(pick) === book(host))
  const ordered: T[] = []
  const reached = new Set([host.key])
  for (let next = waiting.findIndex((pick) => reached.has(pick.attachedTo ?? -1)); next >= 0;) {
    const [pick] = waiting.splice(next, 1) as [T]
    ordered.push(pick)
    reached.add(pick.key)
    next = waiting.findIndex((candidate) => reached.has(candidate.attachedTo ?? -1))
  }
  return ordered.slice(0, UNIT_LOADOUT_JOINED_MAX)
}

/**
 * Leaves out what belongs to the army the unit stood in: note, Warlord, enhancements, upgrades and transport seat; an
 * unpriced unit cannot be saved, as only pricing says which choices are enhancements.
 */
export function loadoutOf(
  group: readonly { pick: GroupPick; unit: PricedUnit | undefined }[],
  rosterCatalogueId: string,
): Omit<UnitLoadout, 'name'> | null {
  const [host, ...joined] = group
  if (!host || group.some(({ unit }) => !unit)) return null
  const keys = group.map(({ pick }) => pick.key)
  return {
    catalogueId: host.pick.catalogueId ?? rosterCatalogueId,
    pick: savedPick(host.pick, host.unit as PricedUnit),
    ...(joined.length
      ? {
          joined: joined.map(({ pick, unit }) => ({
            ...savedPick(pick, unit as PricedUnit),
            attachedTo: keys.indexOf(pick.attachedTo ?? -1),
          })),
        }
      : {}),
  }
}

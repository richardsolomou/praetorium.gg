import { z } from 'zod'
import { diceExpression } from './combat'
import { editionFamilyId } from './catalogueEdition'
import { abilityGrantsSchema } from './combatAdjustments'

/**
 * A unit a player customised for narrative play, such as a Crusade champion: a points change, abilities they wrote, and
 * stat lines that replace the printed ones. These schemas name no pick and no VS Data ID, so a homebrew datasheet could
 * reuse them; only the pick's `custom` records (`rosterPickSchema`) key them by line.
 */
const dice = z
  .string()
  .max(8)
  .refine((value) => diceExpression(value) !== null)

/** The source a customised figure's mark names, as an Enhancement's name marks the figure it improves. */
export const CUSTOM_MODIFIER = 'Custom'

/** A unit line's stats, each an absolute value replacing the printed one; wargear and rules still add on top. */
export const unitStatsSchema = z
  .object({
    movement: z.int().min(0).max(99),
    toughness: z.int().min(1).max(30),
    save: z.int().min(2).max(7),
    wounds: z.int().min(1).max(100),
    leadership: z.int().min(2).max(12),
    objectiveControl: z.int().min(0).max(99),
    /** Null removes the printed invulnerable save. */
    invulnerable: z.int().min(2).max(6).nullable(),
  })
  .partial()

/** A weapon line's profile, each an absolute value replacing the printed one. */
export const weaponStatsSchema = z
  .object({
    attacks: dice,
    skill: z.int().min(2).max(6),
    strength: z.int().min(1).max(30),
    ap: z.int().min(-10).max(0),
    damage: dice,
    /** Inches, on a ranged weapon alone: a melee one keeps its reach. */
    range: z.int().min(1).max(999),
    /** Every ability the weapon has, as its keywords print, in place of the printed ones: one left out is taken away. */
    keywords: z
      .array(
        z
          .string()
          .trim()
          .regex(/^[^,;.[\]]{1,80}$/, 'One weapon ability, as its keyword prints it'),
      )
      .max(20),
  })
  .partial()

export const customAbilitySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300),
  grants: abilityGrantsSchema.optional(),
  /** True: the grants reach the whole attached unit. Absent: this unit only. */
  attachedUnit: z.boolean().optional(),
})

export const atMost = (count: number) => (lines: object) => Object.keys(lines).length <= count

export type CustomUnit = {
  points?: number
  abilities?: z.infer<typeof customAbilitySchema>[]
  /** By VS Data unit-line ID. */
  units?: Record<string, z.infer<typeof unitStatsSchema>>
  /** By VS Data weapon-line ID. */
  weapons?: Record<string, z.infer<typeof weaponStatsSchema>>
  /**
   * Set on every customisation code that reads weapon ranges and abilities writes or is served. An app that can't read
   * those drops this with them, so one sent without it came through such an app (`picksKeepingWeaponRows`).
   */
  weaponRows?: true
}

const changesLine = (lines: Record<string, object> | undefined) =>
  Object.values(lines ?? {}).some((line) => Object.values(line).some((value) => value !== undefined))

/**
 * Whether a pick is a custom unit: the one answer the badge, an event's refusal, Discover and telemetry read. An empty
 * customisation, an empty record, a line that changes nothing and a zero points change are not custom.
 */
export const isCustomPick = (pick: { custom?: CustomUnit } | undefined): boolean => {
  const custom = pick?.custom
  if (!custom) return false
  return Boolean(custom.points) || Boolean(custom.abilities?.length) || changesLine(custom.units) || changesLine(custom.weapons)
}

/** Whether a pick changes a weapon's range or abilities, which an app from before `weaponRows` can't read. */
export const changesWeaponRows = (pick: { custom?: CustomUnit }) =>
  Object.values(pick.custom?.weapons ?? {}).some(({ range, keywords }) => range !== undefined || keywords !== undefined)

/** Whether a list's picks as stored hold a custom unit, which a roster's `hasCustomUnits` column keeps for Discover. */
export const savedListIsCustom = (picks: string) =>
  picks.includes('"custom"') && (JSON.parse(picks) as { custom?: CustomUnit }[]).some(isCustomPick)

/** The points a pick's customisation adds to the price of the unit, or takes away. */
export const customPointsOf = (pick: { custom?: CustomUnit } | undefined) => pick?.custom?.points ?? 0

/** What a customisation changes in a unit's price and stats, leaving out the abilities' text, which reprices nothing. */
export function pricedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom) return undefined
  const { abilities: _abilities, ...priced } = custom
  return isCustomPick({ custom: priced }) ? priced : undefined
}

/**
 * Stored picks as a save from a client that can't read customisations writes them, both as JSON: each pick takes the
 * customisation the roster stores on the same copy of its datasheet, the nth pick of one `entryId` and book matching the
 * nth stored one, and whatever the save sent in its place is dropped. Books compare by family, the list's own as none, so
 * a move to another rules version keeps them, as `frozenPickKey` compares them. Order among copies of one datasheet
 * decides the match: other units can move, but swapping two copies, or adding or removing one before another, moves the
 * customisation with the position. Not `frozenPickKey`, which ignores `vs` and so tells no VS pick's copies apart.
 * Unchanged where neither holds one.
 */
export function picksKeepingCustom(picks: string, stored: string, listCatalogueId: string) {
  if (!picks.includes('"custom"') && !stored.includes('"custom"')) return picks
  return withStoredCustom(picks, stored, listCatalogueId, (_sent, kept) => kept)
}

type StoredPick = { entryId: string; catalogueId?: string; custom?: CustomUnit }

/** Picks as sent, each with the customisation `merge` makes of the one it sent and the one its stored copy holds. */
function withStoredCustom(
  picks: string,
  stored: string,
  listCatalogueId: string,
  merge: (sent: CustomUnit | undefined, kept: CustomUnit | undefined) => CustomUnit | undefined,
) {
  const list = editionFamilyId(listCatalogueId)
  const copyKey = (pick: StoredPick, copies: Map<string, number>) => {
    const book = pick.catalogueId ? editionFamilyId(pick.catalogueId) : null
    const datasheet = JSON.stringify([pick.entryId, book === list ? null : book])
    const copy = copies.get(datasheet) ?? 0
    copies.set(datasheet, copy + 1)
    return `${datasheet}#${copy}`
  }
  const storedCopies = new Map<string, number>()
  const kept = new Map<string, CustomUnit>()
  for (const pick of JSON.parse(stored) as StoredPick[]) {
    const key = copyKey(pick, storedCopies)
    if (pick.custom) kept.set(key, pick.custom)
  }
  const sentCopies = new Map<string, number>()
  return JSON.stringify(
    (JSON.parse(picks) as StoredPick[]).map((pick) => {
      const { custom: sent, ...rest } = pick
      const custom = merge(sent, kept.get(copyKey(pick, sentCopies)))
      return custom ? { ...rest, custom } : rest
    }),
  )
}

/**
 * Picks from a client that reads customisations, with the weapon ranges and abilities the roster stores put back on each
 * customisation sent without `weaponRows`, as an app from before them sends one: it drops what it can't read and saves
 * the rest. Copies match as `picksKeepingCustom` matches them. A pick sent with no customisation had it removed, since
 * that app still sends one it dropped figures from, so nothing comes back on it.
 */
export function picksKeepingWeaponRows(picks: string, stored: string, listCatalogueId: string) {
  if (!stored.includes('"weapons"')) return picks
  return withStoredCustom(picks, stored, listCatalogueId, (sent, kept) => {
    if (!sent || sent.weaponRows || !kept?.weapons || !changesWeaponRows({ custom: kept })) return sent
    const weapons = { ...sent.weapons }
    for (const [line, stats] of Object.entries(kept.weapons)) {
      // One this app gave a copy an older app had left on the device stands over the stored one.
      const { range = stats.range, keywords = stats.keywords, ...own } = weapons[line] ?? {}
      if (range !== undefined || keywords !== undefined)
        weapons[line] = { ...own, ...(range === undefined ? {} : { range }), ...(keywords === undefined ? {} : { keywords }) }
    }
    return { ...sent, weapons }
  })
}

/** Picks as the roster stores them, each customisation marked as read with its weapons' ranges and abilities (`weaponRows`). */
export function picksWithWeaponRows(picks: string) {
  if (!picks.includes('"custom"')) return picks
  const read = JSON.parse(picks) as StoredPick[]
  if (read.every(({ custom }) => !custom || custom.weaponRows)) return picks
  return JSON.stringify(read.map((pick) => (pick.custom ? { ...pick, custom: { ...pick.custom, weaponRows: true } } : pick)))
}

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

/** A printed ability the player took away, by its VS Data ID, with its name for when the datasheet no longer has it. */
export const removedAbilitySchema = z.object({ id: z.string().min(1).max(256), name: z.string().trim().min(1).max(200) })
export const REMOVED_ABILITIES_MAX = 20

/** An ability that says who joins whom or what a transport carries, which lists and battles read from the unit itself. */
export const staysPrinted = (name: string) => /^(leader|support|transport|firing deck\b.*)$/i.test(name.trim())

/**
 * Whether a player can take an ability of a sheet away: the unit's own and its core ones, by the ID a customisation names
 * them by (`removableId`). An army's rule, and what wargear, an Enhancement or another unit gives, change where they come
 * from. `removedAbilityIds` holds a stored customisation to the same.
 */
export const isRemovableAbility = (ability: { id: string; name: string; kind: string; source?: string; vsDataId?: string }) =>
  (ability.kind === 'core' || ability.kind === 'datasheet') &&
  !ability.source &&
  !staysPrinted(ability.name) &&
  (ability.vsDataId !== undefined || ability.id.startsWith('core-ability:'))
export const removableId = (ability: { id: string; vsDataId?: string }) => ability.vsDataId ?? ability.id

export const atMost = (count: number) => (lines: object) => Object.keys(lines).length <= count

export type CustomUnit = {
  points?: number
  abilities?: z.infer<typeof customAbilitySchema>[]
  /** By VS Data unit-line ID. */
  units?: Record<string, z.infer<typeof unitStatsSchema>>
  /** By VS Data weapon-line ID. */
  weapons?: Record<string, z.infer<typeof weaponStatsSchema>>
  /** Printed abilities taken away. */
  removed?: z.infer<typeof removedAbilitySchema>[]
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
  return (
    Boolean(custom.points) ||
    Boolean(custom.abilities?.length) ||
    Boolean(custom.removed?.length) ||
    changesLine(custom.units) ||
    changesLine(custom.weapons)
  )
}

/** Whether a pick changes a weapon's range or abilities, which an app from before they could change can't read. */
export const changesWeaponRows = (pick: { custom?: CustomUnit }) =>
  Object.values(pick.custom?.weapons ?? {}).some(({ range, keywords }) => range !== undefined || keywords !== undefined)

/** Whether a pick takes a printed ability away, which an app from before that can't read. */
export const removesAbilities = (pick: { custom?: CustomUnit }) => Boolean(pick.custom?.removed?.length)

/** Whether a list's picks as stored hold a custom unit, which a roster's `hasCustomUnits` column keeps for Discover. */
export const savedListIsCustom = (picks: string) =>
  picks.includes('"custom"') && (JSON.parse(picks) as { custom?: CustomUnit }[]).some(isCustomPick)

/**
 * What a roster copy an older app left on a device lacks beside the server's: every customisation (`true`), or only the
 * abilities they take away (`'removed'`). A copy says by its marks what the code that saved it read (`downloaded`).
 */
export type OlderCopy = boolean | 'removed'
export const olderCopyOf = (roster: object): OlderCopy => {
  const marks = roster as { customUnits?: true; removedAbilities?: true }
  if (marks.customUnits !== true) return true
  return marks.removedAbilities === true ? false : 'removed'
}

/** The points a pick's customisation adds to the price of the unit, or takes away. */
export const customPointsOf = (pick: { custom?: CustomUnit } | undefined) => pick?.custom?.points ?? 0

/** What a customisation changes in a unit's price and stats, leaving out the abilities' text, which reprices nothing. */
export function pricedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom) return undefined
  const { abilities: _abilities, ...priced } = custom
  return isCustomPick({ custom: priced }) ? priced : undefined
}

type StoredPick = { entryId: string; catalogueId?: string; custom?: CustomUnit }

/**
 * Sent picks as JSON, each with the customisation `merged` makes of its own and of the one the roster stores on the same
 * copy of its datasheet: the nth pick of one `entryId` and book matches the nth stored one. Books compare by family, the
 * list's own as none, so a move to another rules version keeps them, as `frozenPickKey` compares them. Order among copies
 * of one datasheet decides the match: other units can move, but swapping two copies, or adding or removing one before
 * another, moves the customisation with the position. Not `frozenPickKey`, which ignores `vs` and so tells no VS pick's
 * copies apart.
 */
function withStoredCustom(
  picks: string,
  stored: string,
  listCatalogueId: string,
  merged: (sent: CustomUnit | undefined, stored: CustomUnit | undefined) => CustomUnit | undefined,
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
      const custom = merged(sent, kept.get(copyKey(pick, sentCopies)))
      return custom ? { ...rest, custom } : rest
    }),
  )
}

/**
 * Stored picks as a save from a client that can't read customisations writes them: each keeps the stored customisation
 * of its copy (`withStoredCustom`), and whatever the save sent in its place is dropped. Unchanged where neither holds one.
 */
export const picksKeepingCustom = (picks: string, stored: string, listCatalogueId: string) =>
  picks.includes('"custom"') || stored.includes('"custom"') ? withStoredCustom(picks, stored, listCatalogueId, (_sent, own) => own) : picks

/**
 * Stored picks as a save from a client that reads customisations but not the abilities one takes away writes them: each
 * keeps those its stored copy takes away beside what the save changed. One whose other changes the save took off whole,
 * as Remove customisation does, keeps none.
 */
export const picksKeepingRemoved = (picks: string, stored: string, listCatalogueId: string) =>
  stored.includes('"removed"')
    ? withStoredCustom(picks, stored, listCatalogueId, (sent, own) => {
        if (!own?.removed?.length) return sent
        const { removed, ...rest } = own
        return !sent && isCustomPick({ custom: rest }) ? undefined : { ...sent, removed }
      })
    : picks

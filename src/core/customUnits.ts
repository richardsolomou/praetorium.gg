import { z } from 'zod'
import { diceExpression } from './combat'
import { editionFamilyId } from './catalogueEdition'
import { abilityGrantsSchema } from './combatAdjustments'

/**
 * These schemas name no pick and no VS Data ID, so a homebrew datasheet could reuse them; only `rosterPickSchema` keys them
 * by line.
 */
const dice = z
  .string()
  .max(8)
  .refine((value) => diceExpression(value) !== null)

/** Named as an Enhancement's name marks the figure it improves. */
export const CUSTOM_MODIFIER = 'Custom'

/** Each an absolute value replacing the printed one; wargear and rules still add on top. */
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

/** Each an absolute value replacing the printed one. */
export const weaponStatsSchema = z
  .object({
    attacks: dice,
    skill: z.int().min(2).max(6),
    strength: z.int().min(1).max(30),
    ap: z.int().min(-10).max(0),
    damage: dice,
    /** Inches, on a ranged weapon alone: a melee one keeps its reach. */
    range: z.int().min(1).max(999),
    /** Replaces every printed keyword, so one left out is taken away. */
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

/** The name is kept for when the datasheet no longer has the ability. */
export const removedAbilitySchema = z.object({ id: z.string().min(1).max(256), name: z.string().trim().min(1).max(200) })
export const REMOVED_ABILITIES_MAX = 20

/** Lists and battles read these from the unit itself, so a customisation can't change them. */
export const staysPrinted = (name: string) => /^(leader|support|transport|firing deck\b.*)$/i.test(name.trim())

/**
 * Only the unit's own and core abilities: an army's rule, and what wargear, an Enhancement or another unit gives, change
 * where they come from.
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
  removed?: z.infer<typeof removedAbilitySchema>[]
}

const changesLine = (lines: Record<string, object> | undefined) =>
  Object.values(lines ?? {}).some((line) => Object.values(line).some((value) => value !== undefined))

/**
 * The one answer the badge, an event's refusal, Discover and telemetry read; an empty record, a line that changes nothing
 * and a zero points change are not custom.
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

/** An app from before weapon ranges and abilities could change can't read such a pick. */
export const changesWeaponRows = (pick: { custom?: CustomUnit }) =>
  Object.values(pick.custom?.weapons ?? {}).some(({ range, keywords }) => range !== undefined || keywords !== undefined)

/** An app from before removals can't read such a pick. */
export const removesAbilities = (pick: { custom?: CustomUnit }) => Boolean(pick.custom?.removed?.length)

/** Takes the stored JSON; the roster's `hasCustomUnits` column keeps the answer for Discover. */
export const savedListIsCustom = (picks: string) =>
  picks.includes('"custom"') && (JSON.parse(picks) as { custom?: CustomUnit }[]).some(isCustomPick)

export const customPointsOf = (pick: { custom?: CustomUnit } | undefined) => pick?.custom?.points ?? 0

/** Leaves out the abilities' text, which reprices nothing. */
export function pricedCustom(custom: CustomUnit | undefined): CustomUnit | undefined {
  if (!custom) return undefined
  const { abilities: _abilities, ...priced } = custom
  return isCustomPick({ custom: priced }) ? priced : undefined
}

type MatchedPick = { entryId: string; catalogueId?: string }
type StoredPick = MatchedPick & { custom?: CustomUnit }

/**
 * For a save from a client that can't read part of a pick, which gets it back from the stored copy. The nth pick of one `entryId` and book
 * family matches the nth stored one, so swapping two copies of a datasheet moves what is kept with the position; not `frozenPickKey`,
 * which ignores `vs` and so tells no VS pick's copies apart.
 */
export function withStoredCopies<T extends MatchedPick>(
  picks: string,
  stored: string,
  listCatalogueId: string,
  merged: (sent: T, stored: T | undefined) => T,
) {
  const list = editionFamilyId(listCatalogueId)
  const copyKey = (pick: MatchedPick, copies: Map<string, number>) => {
    const book = pick.catalogueId ? editionFamilyId(pick.catalogueId) : null
    const datasheet = JSON.stringify([pick.entryId, book === list ? null : book])
    const copy = copies.get(datasheet) ?? 0
    copies.set(datasheet, copy + 1)
    return `${datasheet}#${copy}`
  }
  const storedCopies = new Map<string, number>()
  const kept = new Map((JSON.parse(stored) as T[]).map((pick) => [copyKey(pick, storedCopies), pick]))
  const sentCopies = new Map<string, number>()
  return JSON.stringify((JSON.parse(picks) as T[]).map((pick) => merged(pick, kept.get(copyKey(pick, sentCopies)))))
}

const withStoredCustom = (
  picks: string,
  stored: string,
  listCatalogueId: string,
  merged: (sent: CustomUnit | undefined, stored: CustomUnit | undefined) => CustomUnit | undefined,
) =>
  withStoredCopies<StoredPick>(picks, stored, listCatalogueId, (pick, own) => {
    const { custom: sent, ...rest } = pick
    const custom = merged(sent, own?.custom)
    return custom ? { ...rest, custom } : rest
  })

/**
 * For a save from a client that can't read customisations: each pick keeps its stored copy's, and whatever the save sent in
 * its place is dropped.
 */
export const picksKeepingCustom = (picks: string, stored: string, listCatalogueId: string) =>
  picks.includes('"custom"') || stored.includes('"custom"') ? withStoredCustom(picks, stored, listCatalogueId, (_sent, own) => own) : picks

/**
 * For a save from an app that can't read removals, or a page opened on a copy one left: each pick keeps its stored removals
 * beside what the save changed, unless the save took the customisation off whole.
 */
export const picksKeepingRemoved = (picks: string, stored: string, listCatalogueId: string) =>
  stored.includes('"removed"')
    ? withStoredCustom(picks, stored, listCatalogueId, (sent, own) => {
        if (!own?.removed?.length) return sent
        const { removed, ...rest } = own
        if (!sent && isCustomPick({ custom: rest })) return undefined
        const added = (sent?.removed ?? []).filter(({ id }) => !removed.some((held) => held.id === id))
        return { ...sent, removed: [...removed, ...added].slice(0, REMOVED_ABILITIES_MAX) }
      })
    : picks

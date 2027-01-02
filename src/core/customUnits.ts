import { z } from 'zod'
import { groupBy } from './collections'
import { diceExpression } from './combat'
import { editionFamilyId } from './catalogueEdition'
import { abilityGrantsSchema } from './combatAdjustments'
import { canonicalJson } from './text'
import type { CoreAbility } from './vsDataConstruction'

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

type AbilityIdentity = { id: string; core?: Pick<CoreAbility, 'ability'>; vsDataId?: string }
const PROTECTED_ROLES = ['leader', 'support', 'transport', 'firing-deck']

/** Lists and battles read these from the unit itself, so a customisation can't change them. */
export const staysPrinted = ({ id, core, vsDataId }: AbilityIdentity, unit?: string) =>
  PROTECTED_ROLES.some(
    (role) => core?.ability === role || id === `core-ability:${role}` || (unit !== undefined && vsDataId === `${unit}.${role}`),
  )

/**
 * Only the unit's own and core abilities: an army's rule, and what wargear, an Enhancement or another unit gives, change
 * where they come from.
 */
export const isRemovableAbility = (ability: AbilityIdentity & { kind: string; source?: string }, unit?: string) =>
  (ability.kind === 'core' || ability.kind === 'datasheet') &&
  !ability.source &&
  !staysPrinted(ability, unit) &&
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

type MatchedPick = {
  entryId: string
  catalogueId?: string
  nickname?: string
  attachedTo?: number
  embarkedIn?: number
  startsIn?: string
  redeploys?: true
  custom?: CustomUnit
}

/**
 * What tells two copies of a datasheet apart, the surest first. It leaves out what names places in the list (`attachedTo`, `embarkedIn`),
 * which a deleted unit moves, and what an older app drops (`startsIn`, `redeploys`, `custom`).
 */
const COPY_TELLS: readonly ((pick: MatchedPick) => string | null)[] = [
  ({ attachedTo: _host, embarkedIn: _transport, startsIn: _reserves, redeploys: _redeploys, custom: _custom, ...told }) =>
    canonicalJson(told),
  ({ nickname }) => nickname ?? null,
]

/**
 * For a save from a client that can't read part of a pick, which gets it back from the stored copy. Copies of one `entryId` and book
 * family match by what tells them apart (`COPY_TELLS`) where the save holds as many alike as the stored list, so a deleted or moved unit
 * leaves the others theirs; the rest match in order, so swapping two alike moves what is kept with the position. Not `frozenPickKey`,
 * which ignores `vs` and so tells no VS pick's copies apart.
 */
export function withStoredCopies<T extends MatchedPick>(
  picks: string,
  stored: string,
  listCatalogueId: string,
  merged: (sent: T, stored: T | undefined) => T,
) {
  const list = editionFamilyId(listCatalogueId)
  const datasheetOf = (pick: MatchedPick) => {
    const book = pick.catalogueId ? editionFamilyId(pick.catalogueId) : null
    return JSON.stringify([pick.entryId, book === list ? null : book])
  }
  const sent = JSON.parse(picks) as T[]
  const kept = groupBy(JSON.parse(stored) as T[], datasheetOf)
  const own = new Map<T, T>()
  for (const [datasheet, copies] of groupBy(sent, datasheetOf)) {
    let left = copies
    let held = kept.get(datasheet) ?? []
    for (const tell of COPY_TELLS) {
      const alike = groupBy(held, tell)
      for (const [told, same] of groupBy(left, tell)) {
        const matches = alike.get(told)
        if (told !== null && matches?.length === same.length) same.forEach((pick, at) => own.set(pick, matches[at]!))
      }
      const taken = new Set(own.values())
      left = left.filter((pick) => !own.has(pick))
      held = held.filter((pick) => !taken.has(pick))
    }
    left.forEach((pick, at) => held[at] && own.set(pick, held[at]))
  }
  return JSON.stringify(sent.map((pick) => merged(pick, own.get(pick))))
}

const withStoredCustom = (
  picks: string,
  stored: string,
  listCatalogueId: string,
  merged: (sent: CustomUnit | undefined, stored: CustomUnit | undefined) => CustomUnit | undefined,
) =>
  withStoredCopies<MatchedPick>(picks, stored, listCatalogueId, (pick, own) => {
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

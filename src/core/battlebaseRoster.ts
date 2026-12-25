import { z } from 'zod'
import { ROSTER_NAME_MAX_LENGTH, type Roster } from './battle'
import { catalogueEditionId } from './catalogueEdition'
import { routeSlug } from './slug'
import { capitalised } from './text'
import type { TextRoster, TextRosterUnit } from './textRoster'

const ref = z.string().max(200)
const rows = <T extends z.ZodType>(row: T) =>
  z
    .array(row)
    .max(2_000)
    .nullish()
    .transform((value) => value ?? [])

/** Only what an import reads; every name in it is an id into BattleBase's own army data. */
export const battlebaseRosterSchema = z.object({
  title: z.string().max(500).nullish(),
  battleSizeId: ref.nullish(),
  factionId: ref,
  detachmentId: ref.nullish(),
  detachmentIds: z.array(ref).max(8).nullish(),
  forceDispositionId: ref.nullish(),
  units: z.array(z.object({ id: ref, datasheetId: ref })).max(200),
  unitModels: rows(
    z.object({ id: ref, unitId: ref, count: z.number().int().nonnegative(), modelId: ref, isWarlord: z.boolean().nullish() }),
  ),
  unitWargear: rows(z.object({ unitId: ref, count: z.number().int().nonnegative(), wargearEditSetWargearItemId: ref })),
  unitModelWargear: rows(z.object({ unitModelId: ref, count: z.number().int().nonnegative(), wargearEditSetWargearItemId: ref })),
  unitEnhancements: rows(z.object({ unitId: ref, enhancementId: ref })),
  unitModelEnhancements: rows(z.object({ unitModelId: ref, enhancementId: ref })),
  unitAttachments: rows(z.object({ attachedUnitId: ref, targetUnitId: ref })),
})

export type BattlebaseRoster = z.infer<typeof battlebaseRosterSchema>

/** Each keyed by BattleBase's id. */
export type BattlebaseNames = {
  factions: Record<string, string>
  datasheets: Record<string, string>
  models: Record<string, string>
  /** Keyed by the wargear choice a roster records. */
  wargear: Record<string, string>
  /** How many of a wargear choice each model carries before any swap, keyed `datasheet/model/choice`. */
  defaults: Record<string, number>
  enhancements: Record<string, string>
  detachments: Record<string, string>
  forceDispositions: Record<string, string>
  stratagems: string[]
}

/** By the id its rosters and battles record. */
export const BATTLEBASE_SIZES: Record<string, number> = {
  'battle-size-king-of-the-colosseum': 600,
  'battle-size-incursion': 1000,
  'battle-size-strike-force': 2000,
  'battle-size-onslaught': 3000,
}

/** Null when any id in it has no name in the data, since an import never drops or guesses what a list contained. */
export function battlebaseTextRoster(
  roster: BattlebaseRoster,
  names: BattlebaseNames,
  limit: number | null = BATTLEBASE_SIZES[roster.battleSizeId ?? ''] ?? null,
): TextRoster | null {
  const named = (table: Record<string, string>, key: string | null | undefined) => (key ? table[key] : undefined)
  const faction = named(names.factions, roster.factionId)
  const detachmentIds = roster.detachmentIds ?? (roster.detachmentId ? [roster.detachmentId] : [])
  const detachments = detachmentIds.map((key) => named(names.detachments, key))
  if (!faction || detachments.some((name) => !name)) return null
  const entries = new Map(roster.units.map((unit, at) => [unit.id, at + 1]))
  const units: TextRosterUnit[] = []
  for (const unit of roster.units) {
    const name = named(names.datasheets, unit.datasheetId)
    if (!name) return null
    const models = roster.unitModels.filter((model) => model.unitId === unit.id && model.count > 0)
    const selections: TextRosterUnit['selections'] = []
    for (const model of models) {
      const modelName = named(names.models, model.modelId)
      if (!modelName) return null
      for (const choice of roster.unitModelWargear.filter((wargear) => wargear.unitModelId === model.id && wargear.count > 0)) {
        // Standard wargear is left for the datasheet to fill in, since the catalogue can name it differently, as "Knives and Fists" for
        // "Close combat weapon".
        const standard = names.defaults[`${unit.datasheetId}/${model.modelId}/${choice.wargearEditSetWargearItemId}`]
        if (standard !== undefined && standard * model.count >= choice.count) continue
        const item = named(names.wargear, choice.wargearEditSetWargearItemId)
        if (!item) return null
        selections.push({ name: item, count: choice.count, model: modelName })
      }
      for (const choice of roster.unitModelEnhancements.filter((enhancement) => enhancement.unitModelId === model.id)) {
        const enhancement = named(names.enhancements, choice.enhancementId)
        if (!enhancement) return null
        selections.push({ name: enhancement, count: 1 })
      }
    }
    for (const choice of roster.unitWargear.filter((wargear) => wargear.unitId === unit.id && wargear.count > 0)) {
      const item = named(names.wargear, choice.wargearEditSetWargearItemId)
      if (!item) return null
      selections.push({ name: item, count: choice.count })
    }
    for (const choice of roster.unitEnhancements.filter((enhancement) => enhancement.unitId === unit.id)) {
      const enhancement = named(names.enhancements, choice.enhancementId)
      if (!enhancement) return null
      selections.push({ name: enhancement, count: 1 })
    }
    const target = roster.unitAttachments.find((attachment) => attachment.attachedUnitId === unit.id)?.targetUnitId
    units.push({
      name,
      selections,
      leading: null,
      models: models.reduce((total, model) => total + model.count, 0),
      entry: entries.get(unit.id),
      ...(target && entries.has(target) ? { attachedToEntry: entries.get(target) } : {}),
      warlord: models.some((model) => model.isWarlord),
    })
  }
  return {
    name: roster.title?.trim() || faction,
    faction,
    detachment: detachments.join(', ') || null,
    disposition: named(names.forceDispositions, roster.forceDispositionId) ?? null,
    limit,
    units,
  }
}

/** For a list the catalogue cannot rebuild. */
export function textRosterLines(roster: TextRoster): string[] {
  return [
    roster.faction,
    ...(roster.detachment ? [roster.detachment] : []),
    '',
    ...roster.units.flatMap((unit) => [
      `${unit.name}${unit.models && unit.models > 1 ? ` (${unit.models})` : ''}${unit.warlord ? ' · Warlord' : ''}`,
      ...unit.selections.map((selection) => `  ${selection.count > 1 ? `${selection.count}x ` : ''}${selection.name}`),
    ]),
  ]
}

export type ImportFaction = {
  id: string
  slug: string
  displayName: string
  vsFaction?: { id: string; name: string } | null
  detachments?: readonly { name: string; vsId?: string | null }[]
}

/** Its VS Data ID and its VS Data name's, else the catalogue's slugs. */
const factionKeys = (faction: ImportFaction) =>
  faction.vsFaction ? [faction.vsFaction.id, routeSlug(faction.vsFaction.name)] : [faction.slug, routeSlug(faction.displayName)]

/** Its VS Data ID's, else its name's. */
const detachmentKey = (detachment: { name: string; vsId?: string | null }) =>
  detachment.vsId ? detachment.vsId.slice(detachment.vsId.indexOf('.') + 1) : routeSlug(detachment.name)

const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to'])

/** For names BattleBase records only as an id, as "dawn-of-war". */
export function titled(slug: string) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word, index) => (index && SMALL_WORDS.has(word) ? word : capitalised(word)))
    .join(' ')
}

/** Prefers the base catalogue, since BattleBase names no rules version. */
export function importFaction(id: string | null | undefined, factions: readonly ImportFaction[]) {
  const wanted = id?.replace(/^faction-/, '')
  if (!wanted) return { name: null, faction: null }
  const faction =
    factions
      .filter((candidate) => factionKeys(candidate).includes(wanted))
      .sort((left, right) => Number(catalogueEditionId(left.id) !== null) - Number(catalogueEditionId(right.id) !== null))[0] ?? null
  return { name: faction?.displayName ?? titled(wanted), faction }
}

/**
 * Matched by the id's words, since BattleBase prefixes a faction it sometimes misspells and suffixes promotional versions, as
 * `detachment-necons-cursed-legion`; one the catalogue does not list is named from its id.
 */
export function importDetachment(id: string, faction: ImportFaction | null, factions: readonly ImportFaction[]) {
  const bare = `-${id.replace(/^detachment-/, '')}-`
  const listed = (faction?.detachments ?? [])
    .filter((detachment) => bare.includes(`-${detachmentKey(detachment)}-`))
    .sort((left, right) => detachmentKey(right).length - detachmentKey(left).length)[0]
  if (listed) return listed.name
  const filedUnder = factions
    .flatMap((candidate) => factionKeys(candidate).map((key) => `-${key}-`))
    .filter((prefix) => bare.startsWith(prefix) && bare.length > prefix.length)
    .sort((left, right) => right.length - left.length)[0]
  return filedUnder ? titled(bare.slice(filedUnder.length, -1)) : null
}

/** For an army the catalogue cannot rebuild unit by unit. */
export function namedArmy(
  ids: { faction: string | null | undefined; detachments: readonly string[] },
  list: TextRoster | null,
  factions: readonly ImportFaction[],
  limit: number | null,
  revision: string,
): Roster {
  const { name, faction } = importFaction(ids.faction, factions)
  const detachments = ids.detachments.flatMap((id) => importDetachment(id, faction, factions) ?? [])
  const label = name ?? 'Unknown army'
  return {
    name: list?.name.slice(0, ROSTER_NAME_MAX_LENGTH) || label,
    text: (list
      ? textRosterLines({ ...list, faction: label, detachment: detachments.join(', ') || list.detachment })
      : [label, ...detachments]
    ).join('\n'),
    ...(faction && limit !== null
      ? {
          built: {
            catalogueId: faction.id,
            revision,
            limit,
            detachment: detachments[0] ?? null,
            detachments: detachments.map((detachment) => ({ name: detachment, points: null })),
            disposition: null,
            units: [],
          },
        }
      : {}),
  }
}

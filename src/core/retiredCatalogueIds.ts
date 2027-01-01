import { z } from 'zod'
import rawRetired from '../../catalogue/retired-ids.json' with { type: 'json' }
import rawMigrations from '../../catalogue/roster-migrations.json' with { type: 'json' }
import type { RosterPick } from './roster'
import { catalogueEditionId, editionCatalogueId, editionFamilyId, picksForCatalogueEdition } from './catalogueEdition'
import { migratedEditionId, migratedEditionPick, onFoldedEdition } from './editionMigrations'

const replacementSchema = z.object({ id: z.string() })
/**
 * `count` turns a saved single choice into that many of the option, for a group that now holds several; `with` holds the
 * choices its new key sits under, which the saved pick never made.
 */
const optionSchema = z.object({
  key: z.string(),
  id: z.string(),
  count: z.number().int().positive().optional(),
  with: z.record(z.string(), z.string()).optional(),
})
const retiredSourceSchema = z.object({
  catalogues: z.record(z.string(), replacementSchema),
  detachments: z.record(z.string(), replacementSchema),
  datasheets: z.record(
    z.string(),
    replacementSchema.extend({
      choices: z.record(z.string(), z.record(z.string(), optionSchema)).optional(),
      toggles: z.record(z.string(), z.string()).optional(),
      fixedChoices: z.record(z.string(), z.array(z.string())).optional(),
    }),
  ),
})

const retired = Object.values(z.record(z.string(), retiredSourceSchema).parse(rawRetired))
const migrations = Object.values(
  z
    .record(
      z.string(),
      retiredSourceSchema.extend({
        fromSnapshot: z.string().regex(/^[a-f0-9]{64}$/),
        toSnapshot: z.string().regex(/^[a-f0-9]{64}$/),
        reason: z.string().min(1),
      }),
    )
    .parse(rawMigrations),
)
const migrationDatasheets = migrations.map((migration) => new Map(Object.entries(migration.datasheets)))
const migrationCatalogues = migrations.map((migration) => new Map(Object.entries(migration.catalogues)))
const migrationDetachments = migrations.map((migration) => new Map(Object.entries(migration.detachments)))

export const migratedDatasheetIds: ReadonlySet<string> = new Set(migrations.flatMap((migration) => Object.keys(migration.datasheets)))

const catalogues = new Map(retired.flatMap((source) => Object.entries(source.catalogues)))
const detachments = new Map(retired.flatMap((source) => Object.entries(source.detachments)))
const datasheets = new Map(retired.flatMap((source) => Object.entries(source.datasheets)))

/** Any id not from a retired source is kept. */
export const currentCatalogueId = (id: string) =>
  migrationCatalogues.reduce((current, map) => map.get(current)?.id ?? current, catalogues.get(id)?.id ?? id)
export const currentCatalogueFamilyId = (id: string) => currentCatalogueId(editionFamilyId(id))
/** The one read that gives a frozen book's family as the current one while keeping its version; a served book is unchanged. */
export function withCurrentFamily(catalogueId: string) {
  const edition = catalogueEditionId(catalogueId)
  const family = currentCatalogueId(editionFamilyId(catalogueId))
  return edition ? editionCatalogueId(edition, family) : family
}

/**
 * A pick's `vs` moves with it, to be checked against that version's VS Data (`vsPickIn`), and it keeps the version it came
 * from as `rulesVersion`, which its new list's book ID no longer says.
 */
export function picksForRulesVersion<T extends RosterPick>(picks: readonly T[], catalogueId: string, from?: string): T[] {
  const saved = from ? catalogueEditionId(from) : null
  const stamped =
    saved && saved !== catalogueEditionId(catalogueId)
      ? picks.map((pick) => ((pick.vs ?? pick.translatedVs) && !pick.rulesVersion ? { ...pick, rulesVersion: saved } : pick))
      : picks
  return movedPicks(stamped, catalogueId)
}

function movedPicks<T extends RosterPick>(picks: readonly T[], catalogueId: string): T[] {
  const current = picks.map((pick) => ({
    ...pick,
    ...currentPick({
      ...pick,
      ...(pick.catalogueId ? { catalogueId: currentCatalogueFamilyId(pick.catalogueId) } : {}),
    }),
  }))
  return picksForCatalogueEdition(current, catalogueId)
}
export const currentDetachmentId = (id: string, catalogueId = '') =>
  catalogueEditionId(catalogueId)
    ? id
    : migrationDetachments.reduce((current, map) => map.get(current)?.id ?? current, detachments.get(id)?.id ?? id)
export const currentEntryId = (id: string, catalogueId = '') =>
  catalogueEditionId(catalogueId)
    ? id
    : migrationDatasheets.reduce((current, map) => map.get(current)?.id ?? current, datasheets.get(id)?.id ?? id)

/** A saved option moves only with a one-to-one match on its datasheet; the rest keep their keys for pricing to report. */
export function currentPick(pick: RosterPick, catalogueId = ''): RosterPick {
  // An ID qualified by its rules version is that version's own, which no retired source replaced.
  if (catalogueEditionId(catalogueId) || (pick.catalogueId && catalogueEditionId(pick.catalogueId))) return pick
  return migrationDatasheets.reduce((current, sheets) => mappedPick(current, sheets), mappedPick(pick, datasheets))
}

/** Whatever book the pick names; only the history reader calls this (`historyList`). */
export const retiredPick = <T extends RosterPick>(pick: T): T => mappedPick(pick, datasheets) as T

function mappedPick(pick: RosterPick, sheets: typeof datasheets): RosterPick {
  const allied = pick.catalogueId ? { catalogueId: currentCatalogueId(pick.catalogueId) } : {}
  const sheet = sheets.get(pick.entryId)
  if (!sheet) return { ...pick, ...allied }
  const option = (key: string, id: string) => sheet.choices?.[key]?.[id] ?? { key, id }
  const spreads: NonNullable<RosterPick['spreads']> = {}
  const spread = (key: string, id: string, count: number) => {
    spreads[key] = { ...spreads[key], [id]: (spreads[key]?.[id] ?? 0) + count }
  }
  for (const [key, counts] of Object.entries(pick.spreads ?? {})) {
    for (const [id, count] of Object.entries(counts)) {
      const current = option(key, id)
      spread(current.key, current.id, count)
    }
  }
  const counted = Object.entries(pick.choices ?? {}).filter(([key, id]) => option(key, id).count)
  for (const [key, id] of counted) spread(option(key, id).key, option(key, id).id, option(key, id).count!)
  const parents: Record<string, string> = Object.assign({}, ...Object.entries(pick.choices ?? {}).map(([key, id]) => option(key, id).with))
  return {
    ...pick,
    ...allied,
    entryId: sheet.id,
    ...(pick.choices
      ? {
          choices: Object.fromEntries(
            [...Object.entries(parents).filter(([key]) => !pick.choices?.[key]), ...Object.entries(pick.choices)]
              .filter(([key, id]) => !sheet.fixedChoices?.[key]?.includes(id) && !option(key, id).count)
              .map(([key, id]) => {
                const current = option(key, id)
                const existing = pick.choices?.[current.key]
                return existing && current.key !== key && option(current.key, existing).id !== current.id
                  ? [key, id]
                  : [current.key, current.id]
              }),
          ),
        }
      : {}),
    ...(pick.spreads || counted.length ? { spreads } : {}),
    ...(pick.toggles
      ? { toggles: Object.fromEntries(Object.entries(pick.toggles).map(([key, on]) => [sheet.toggles?.[key] ?? key, on])) }
      : {}),
  }
}

/**
 * True for a roster `scripts/rewriteRosterIds.ts` has not reached since a release changed the maps: it reads as stored, so
 * its book may no longer name a unit it holds.
 */
export function holdsMovedIds(roster: {
  catalogueId: string
  detachmentIds: readonly string[]
  borrowedDetachmentId?: string | null
  picks: readonly RosterPick[]
}) {
  const ids = (read: typeof roster) =>
    JSON.stringify([
      read.catalogueId,
      read.detachmentIds,
      read.borrowedDetachmentId ?? null,
      read.picks.map((pick) => [pick.catalogueId ?? null, pick.entryId, pick.choices ?? null, pick.spreads ?? null, pick.toggles ?? null]),
    ])
  return ids(currentRosterIds(roster)) !== ids(roster)
}

/** A list on a folded rules version reads on the version it folded into. */
export function currentRosterIds<
  T extends {
    catalogueId: string
    detachmentIds: readonly string[]
    borrowedDetachmentId?: string | null
    picks?: readonly RosterPick[]
    units?: readonly RosterPick[]
    updatedAt?: number
  },
>(roster: T): T {
  if (!onFoldedEdition(roster.catalogueId)) return idsWithinRulesVersion(roster)
  return idsWithinRulesVersion({
    ...roster,
    catalogueId: migratedEditionId(roster.catalogueId),
    ...(roster.picks ? { picks: roster.picks.map((pick) => migratedEditionPick(pick, roster.catalogueId)) } : {}),
    ...(roster.units ? { units: roster.units.map((pick) => migratedEditionPick(pick, roster.catalogueId)) } : {}),
  })
}

type RosterIds = Parameters<typeof currentRosterIds>[0]

/**
 * A list sent or shared on a folded rules version keeps its ID, which nothing serves, so its reader refuses it rather than
 * guess where its picks moved.
 */
export const sentRosterIds = <T extends RosterIds>(roster: T): T =>
  onFoldedEdition(roster.catalogueId) ? roster : currentRosterIds(roster)

/** Older battle logs may contain only the names of the Detachments bought. */
export function purchasedBattleDetachmentIds(built: { detachments?: readonly { id?: string }[] }) {
  const purchased = built.detachments
  return purchased?.every((detachment) => detachment.id !== undefined) ? purchased.map((detachment) => detachment.id!) : undefined
}

/**
 * The one read of a battle army's Detachments before its Stratagem pool is matched, shared by the browser, offline read,
 * MCP `sidePool` and retirement freezer; an ID qualified by its rules version is that version's own and stays.
 */
export function currentBattleDetachmentIds(built: { catalogueId: string; detachmentIds?: readonly string[] }) {
  const { catalogueId, detachmentIds } = idsWithinRulesVersion({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [] })
  return { catalogueId, detachmentIds: [...detachmentIds] }
}

function idsWithinRulesVersion<T extends RosterIds>(roster: T): T {
  return {
    ...roster,
    catalogueId: currentCatalogueId(roster.catalogueId),
    detachmentIds: roster.detachmentIds.map((id) => currentDetachmentId(id, roster.catalogueId)),
    ...(roster.borrowedDetachmentId ? { borrowedDetachmentId: currentDetachmentId(roster.borrowedDetachmentId, roster.catalogueId) } : {}),
    ...(roster.picks ? { picks: roster.picks.map((pick) => currentPick(pick, roster.catalogueId)) } : {}),
    ...(roster.units ? { units: roster.units.map((pick) => currentPick(pick, roster.catalogueId)) } : {}),
  }
}

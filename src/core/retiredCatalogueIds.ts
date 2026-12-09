import { z } from 'zod'
import rawRetired from '../../catalogue/retired-ids.json' with { type: 'json' }
import rawMigrations from '../../catalogue/roster-migrations.json' with { type: 'json' }
import type { RosterPick } from './roster'
import { catalogueEditionId, editionCatalogueId, editionFamilyId, picksForCatalogueEdition } from './catalogueEdition'
import { migratedEditionId, migratedEditionPick, onFoldedEdition } from './editionMigrations'

const replacementSchema = z.object({ id: z.string() })
/**
 * `count` turns a saved single choice into that many of the option, for a group that now holds several;
 * `with` holds the choices a saved single choice's new key sits under, which the saved pick never made.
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

/** Every saved datasheet ID a roster migration reads as another datasheet. */
export const migratedDatasheetIds: ReadonlySet<string> = new Set(migrations.flatMap((migration) => Object.keys(migration.datasheets)))

/**
 * Every saved ID one of the maps reads as something else: a book, detachment or datasheet, a saved option, or
 * a segment of a saved choice or toggle key. A snapshot that drops one of these has already been handled.
 */
export function migratedCatalogueIds() {
  const ids = new Set<string>()
  const addPath = (key: string) => key.split('/').forEach((segment) => ids.add(segment))
  const sources = [...retired, ...migrations]
  for (const source of sources) {
    for (const id of [...Object.keys(source.catalogues), ...Object.keys(source.detachments)]) ids.add(id)
  }
  for (const [entryId, sheet] of sources.flatMap((source) => Object.entries(source.datasheets))) {
    ids.add(entryId)
    for (const [key, options] of Object.entries(sheet.choices ?? {})) {
      addPath(key)
      for (const id of Object.keys(options)) ids.add(id)
    }
    for (const key of Object.keys(sheet.toggles ?? {})) addPath(key)
    for (const [key, options] of Object.entries(sheet.fixedChoices ?? {})) {
      addPath(key)
      options.forEach((id) => ids.add(id))
    }
  }
  return ids
}

const catalogues = new Map(retired.flatMap((source) => Object.entries(source.catalogues)))
const detachments = new Map(retired.flatMap((source) => Object.entries(source.detachments)))
const datasheets = new Map(retired.flatMap((source) => Object.entries(source.datasheets)))

/** Saved ids from a retired source move to the current record verified by name and faction; any other id is kept. */
export const currentCatalogueId = (id: string) =>
  migrationCatalogues.reduce((current, map) => map.get(current)?.id ?? current, catalogues.get(id)?.id ?? id)
export const currentCatalogueFamilyId = (id: string) => currentCatalogueId(editionFamilyId(id))
/**
 * A book with its family read through the retired-book map, under the rules version it names. A frozen book ID (a retired
 * rules version no fold covers, as `catalogue/legacy-ids/book-names.json` names them) keeps its version, so this is the
 * one read that gives its family as the current one; a served book is unchanged.
 */
export function withCurrentFamily(catalogueId: string) {
  const edition = catalogueEditionId(catalogueId)
  const family = currentCatalogueId(editionFamilyId(catalogueId))
  return edition ? editionCatalogueId(edition, family) : family
}

/**
 * Picks moved to the rules version of `catalogueId` from the list of `from`. A pick's `vs` moves with it: whoever reads
 * the list checks it against that version's VS Data (`vsPickIn`), and a pick it no longer holds reads as its catalogue
 * choices. One moved from another rules version keeps that version as its `rulesVersion`, which its new list's book ID
 * no longer says.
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

/** A pick read through the retired-ID map alone, whatever book it names; only the history reader calls this (`historyList`). */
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
 * Whether the maps still move an ID a stored roster holds: one `scripts/rewriteRosterIds.ts` has not reached since a release
 * changed them. It reads as stored, so its book may no longer name a unit it holds.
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

/** A saved list read against current IDs: a list on a folded rules version reads on the version it folded into. */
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
 * A list sent to the server or shared by code, read against current IDs. One on a rules version that folded into
 * another keeps its ID, which nothing serves now, so its reader refuses it rather than guess where its picks moved.
 */
export const sentRosterIds = <T extends RosterIds>(roster: T): T =>
  onFoldedEdition(roster.catalogueId) ? roster : currentRosterIds(roster)

/**
 * A battle army's book and stored Detachment selections under current IDs, the one read every reader of its Stratagem
 * pool takes before it picks a catalogue and matches records: the browser's request, the offline read, MCP `sidePool`
 * and the retirement freezer. A plain ID moves through the retired-ID maps; one qualified by its rules version is that
 * version's own and stays. An edition fold never moves a Detachment ID, so the freezer's history read agrees on them.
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

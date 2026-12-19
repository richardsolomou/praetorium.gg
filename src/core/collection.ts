import { withEntry } from './collections'
import type { NonMatchedPlayKind } from './name'

/** A player's own count of a datasheet's physical models: everything in a collection has at least one, and a typo cannot store an absurd number. */
export const MAX_COLLECTION_MODELS = 10_000

export const MAX_COLLECTION_DATASHEETS = 5_000

/** How many other datasheets one entry's models can count as, enough for every variant of a magnetised hull. */
export const MAX_COUNTS_AS = 32

/** Owned models, how many of them are built and painted, and how many more the player wants; zero models means not owned. */
type CollectionCounts = { models: number; built: number; painted: number; wanted: number }

export type CollectionProgress = { built: number; painted: number }

/** Counts with the other datasheets the owned models also count as, which a row without links leaves out. */
export type CollectionEntry = CollectionCounts & { countsAs?: string[] }

export type CollectionImportRow = { entryId: string } & CollectionEntry

/** Painted models are built and built models are owned, so lowering one count lowers the counts it bounds rather than refusing an edit another device may have made stale. */
export function boundedProgress(models: number, progress: CollectionProgress): CollectionProgress {
  const built = Math.min(progress.built, models)
  return { built, painted: Math.min(progress.painted, built) }
}

/** Owned datasheets and every datasheet their models also count as; the player declares those links, Praetorium never infers them. */
export function usableDatasheets(owned: Iterable<string>, countsAs: Readonly<Record<string, readonly string[]>>) {
  const usable = new Set<string>()
  for (const entryId of owned) {
    usable.add(entryId)
    for (const other of countsAs[entryId] ?? []) usable.add(other)
  }
  return usable
}

/** A datasheet's links without itself or repeats, in a stable order so equal choices compare equal. */
export function countsAsList(entryId: string, countsAs: readonly string[]) {
  return [...new Set(countsAs)].filter((id) => id !== entryId).toSorted()
}

/** The saved built and painted counts after one datasheet's change; nothing built keeps no entry. */
export const withProgress = (
  saved: Readonly<Record<string, CollectionProgress>>,
  { entryId, built, painted }: { entryId: string } & CollectionProgress,
) => withEntry(saved, entryId, built ? { built, painted } : undefined)

/** The saved counts-as links after one datasheet's change; no links keeps no entry. */
export function withCountsAs(
  saved: Readonly<Record<string, string[]>>,
  { entryId, countsAs }: { entryId: string; countsAs: readonly string[] },
) {
  const links = countsAsList(entryId, countsAs)
  return withEntry(saved, entryId, links.length ? links : undefined)
}

/**
 * Moving `models` wanted models of a datasheet onto the shelf: the counts after the move, or why it can't happen. It never
 * moves more than are wanted, and never past the shelf's cap, so no model leaves the wishlist without reaching the shelf.
 */
export function wishMove(
  { onShelf, wanted }: { onShelf: number; wanted: number },
  models: number,
): { onShelf: number; wanted: number } | { refusal: string } {
  if (models > wanted) return { refusal: `Only ${wanted} ${wanted === 1 ? 'model is' : 'models are'} on your wishlist.` }
  const room = MAX_COLLECTION_MODELS - onShelf
  const cap = MAX_COLLECTION_MODELS.toLocaleString('en')
  if (models > room)
    return {
      refusal:
        room > 0
          ? `Only ${room} more ${room === 1 ? 'model fits' : 'models fit'} on your shelf, which counts up to ${cap} of a datasheet.`
          : `Your shelf already counts ${cap} of these models, the most it holds.`,
    }
  return { onShelf: onShelf + models, wanted: wanted - models }
}

/** The saved wishes after one datasheet's change; wanting none keeps no entry. */
export const withWanted = (saved: Readonly<Record<string, number>>, { entryId, wanted }: { entryId: string; wanted: number }) =>
  withEntry(saved, entryId, wanted || undefined)

type CollectionUnit = { id: string; slug: string; name: string; appName?: string; nonMatchedPlay?: NonMatchedPlayKind; vs?: unknown }

type CollectionFaction = {
  catalogueId: string
  name: string
  units: readonly CollectionUnit[]
}

/**
 * The datasheets a collection can hold, each by its entry ID under the first book offering it. A unit only VS Data defines
 * (`vs`) is the simulator's alone, so it is no datasheet to own, suggest or count as.
 */
export function collectionDatasheets(factions: readonly CollectionFaction[]) {
  const sheets = new Map<string, CollectionUnit & { catalogueId: string; faction: string }>()
  for (const faction of factions)
    for (const unit of faction.units)
      if (!unit.vs && !sheets.has(unit.id)) sheets.set(unit.id, { ...unit, catalogueId: faction.catalogueId, faction: faction.name })
  return sheets
}

export function groupCollection(
  entries: readonly {
    entryId: string
    models: number
    built?: number
    painted?: number
    photoIds?: string[]
    photoShows?: Record<string, string>
  }[],
  factions: readonly CollectionFaction[],
) {
  const sheets = collectionDatasheets(factions)
  const groups = new Map<
    string | null,
    {
      catalogueId: string | null
      name: string
      models: number
      entries: {
        entryId: string
        slug: string | null
        name: string
        models: number
        built?: number
        painted?: number
        photoIds?: string[]
        /** The datasheet each photo of another build shows, by photo id. */
        photoShows?: Record<string, { entryId: string; name: string }>
      }[]
    }
  >()
  for (const entry of entries) {
    const sheet = sheets.get(entry.entryId)
    const id = sheet?.catalogueId ?? null
    const group = groups.get(id) ?? { catalogueId: id, name: sheet?.faction ?? 'Earlier rules', models: 0, entries: [] }
    group.models += entry.models
    const { photoShows, ...rest } = entry
    group.entries.push({
      ...rest,
      slug: sheet?.slug ?? null,
      name: sheet?.name ?? 'A datasheet from earlier rules',
      ...(photoShows && {
        photoShows: Object.fromEntries(
          Object.entries(photoShows).map(([photoId, shown]) => [
            photoId,
            { entryId: shown, name: sheets.get(shown)?.name ?? 'A datasheet from earlier rules' },
          ]),
        ),
      }),
    })
    groups.set(id, group)
  }
  return [...groups.values()]
    .map((group) => ({ ...group, entries: group.entries.toSorted((a, b) => a.name.localeCompare(b.name)) }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

export type CollectionGroup = ReturnType<typeof groupCollection>[number]

import type { VsDataNames } from './vsData'

/**
 * By the ID a saved roster stores: the official app's names in any of its languages, from VS Data,
 * and BSData's own, which New Recruit prints; each list starts with the English one.
 */
export type ImportNames = {
  /** By stored entry ID, or `<book>/<ID>` where it is another unit in that book. */
  datasheets: ReadonlyMap<string, readonly string[]>
  /** Keyed as `datasheets`. */
  pieces: ReadonlyMap<string, readonly (readonly string[])[]>
  /** By stored ID, with BSData's names of every stored ID standing for the Detachment. */
  detachments: ReadonlyMap<string, readonly string[]>
  /** BSData's, by stored entry ID. */
  datasheetNames: ReadonlyMap<string, readonly string[]>
  /** BSData's, by stored ID. */
  detachmentNames: ReadonlyMap<string, readonly string[]>
  /**
   * BSData's for every other entry a list can name, as a model, a piece of wargear or an
   * Enhancement.
   */
  entryNames: ReadonlyMap<string, readonly string[]>
  /** New Recruit prints these as a list's faction; by stored ID. */
  bookNames: ReadonlyMap<string, readonly string[]>
}

export const NO_IMPORT_NAMES: ImportNames = {
  datasheets: new Map(),
  pieces: new Map(),
  detachments: new Map(),
  datasheetNames: new Map(),
  detachmentNames: new Map(),
  entryNames: new Map(),
  bookNames: new Map(),
}

/** An earlier rules version keeps the names it gave under its own key. */
export const storedNames = (names: ReadonlyMap<string, readonly string[]>, loaded: { edition?: { id: string } }, id: string) =>
  names.get(`${loaded.edition?.id}~${id}`) ?? names.get(id)

/**
 * Rules carrying none, as a download from an earlier release or a list read without rules, read the
 * catalogue's own names.
 */
export const frozenNames = (
  frozen: ReadonlyMap<string, readonly string[]>,
  loaded: { edition?: { id: string } },
  id: string,
  own: () => readonly string[],
) => (frozen.size ? (storedNames(frozen, loaded, id) ?? []) : own())

/**
 * Newest last, by a book ID that can carry a rules version's prefix; rules carrying none read the
 * catalogue's own names.
 */
export const frozenBookNames = (frozen: ReadonlyMap<string, readonly string[]>, catalogueId: string, own: () => readonly string[]) =>
  frozen.size ? (frozen.get(catalogueId) ?? frozen.get(catalogueId.slice(catalogueId.indexOf('~') + 1)) ?? []) : own()

/** Each starts with its English spelling. */
export const spellingGroups = (names: VsDataNames | undefined): readonly (readonly string[])[] =>
  names
    ? [
        ...names.factions,
        ...Object.values(names.detachments),
        ...names.enhancements,
        ...names.dispositions,
        ...Object.values(names.units).flatMap((unit) => [unit.name, ...unit.pieces]),
      ]
    : []

export type LegacyImportIds = {
  units: Readonly<Record<string, string>>
  detachments: Readonly<Record<string, string>>
  datasheetNames: ReadonlyMap<string, readonly string[]>
  detachmentNames: ReadonlyMap<string, readonly string[]>
  entryNames: ReadonlyMap<string, readonly string[]>
  bookNames: ReadonlyMap<string, readonly string[]>
}

/** A rules version's own `<rules version>~<ID>` keys stand for that ID there. */
const storedBy = (ids: Readonly<Record<string, string>>, rulesVersion: string | undefined) => {
  const stored = new Map<string, string[]>()
  for (const [key, current] of Object.entries(ids)) {
    const [version, id] = key.includes('~') ? key.split('~') : [undefined, key]
    if (version === rulesVersion || version === undefined) stored.set(current, [...(stored.get(current) ?? []), id])
  }
  return stored
}

/** If so, its names join to other IDs than the base's do. */
export const freezesOwnIds = (legacy: Pick<LegacyImportIds, 'units' | 'detachments'>, rulesVersion: string) =>
  [legacy.units, legacy.detachments].some((ids) => Object.keys(ids).some((key) => key.startsWith(`${rulesVersion}~`)))

/**
 * A unit joins through the frozen map or its `bsdata.*` aliases in `entries`, and a Detachment
 * through the frozen map, which also gives it BSData's names.
 */
export function importNamesOf(
  names: VsDataNames | undefined,
  entries: Readonly<Record<string, readonly string[]>>,
  legacy: LegacyImportIds,
  rulesVersion?: string,
): ImportNames {
  const datasheets = new Map<string, readonly string[]>()
  const pieces = new Map<string, readonly (readonly string[])[]>()
  const unitEntries = storedBy(legacy.units, rulesVersion)
  for (const [unit, spelled] of Object.entries(names?.units ?? {})) {
    const aliased = (entries[`unit:${unit}`] ?? []).flatMap((alias) =>
      alias.startsWith('bsdata.') ? [alias.slice('bsdata.'.length).replaceAll('.', '-')] : [],
    )
    for (const entryId of new Set([...(unitEntries.get(unit) ?? []), ...aliased])) {
      datasheets.set(entryId, spelled.name)
      if (spelled.pieces.length) pieces.set(entryId, spelled.pieces)
    }
  }
  const detachments = new Map<string, readonly string[]>()
  const detachmentEntries = storedBy(legacy.detachments, rulesVersion)
  for (const [detachment, spelled] of Object.entries(names?.detachments ?? {})) {
    const stored = detachmentEntries.get(detachment) ?? []
    const group = [...new Set([...spelled, ...stored.flatMap((id) => legacy.detachmentNames.get(id) ?? [])])]
    for (const id of stored) detachments.set(id, group)
  }
  return {
    datasheets,
    pieces,
    detachments,
    datasheetNames: legacy.datasheetNames,
    detachmentNames: legacy.detachmentNames,
    entryNames: legacy.entryNames,
    bookNames: legacy.bookNames,
  }
}

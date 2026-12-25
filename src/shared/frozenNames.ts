import rawDatasheetNames from '../../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }

/** By ID, newest last, frozen in `catalogue/legacy-ids/{datasheet,entry}-names.json`. */
export type FrozenNames = Record<'datasheetNames' | 'entryNames', ReadonlyMap<string, readonly string[]>>

/**
 * Its own spelling where the freeze keyed one under `rulesVersion`, otherwise the base version's
 * newest, and only for entries it defines; pricing and the prices revision both read names here,
 * and it is in `materializeFiles`, so a change to it composes the catalogue again.
 */
export function frozenNameOf(names: FrozenNames, defined: ReadonlySet<string> | undefined, rulesVersion: string | undefined) {
  const newest = (key: string) => (names.datasheetNames.get(key) ?? names.entryNames.get(key))?.at(-1)
  return (entryId: string) => (defined?.has(entryId) ? (newest(`${rulesVersion}~${entryId}`) ?? newest(entryId)) : undefined)
}

const datasheetNames: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries((rawDatasheetNames as { names: Record<string, readonly string[]> }).names),
)

/**
 * The name BSData last gave it, by the same rule; a catalogue with no tree slugs its datasheets by
 * it, so an address saved while the tree named them still names them.
 */
export const frozenDatasheetName = (rulesVersion: string | undefined, entryId: string) =>
  (datasheetNames.get(`${rulesVersion}~${entryId}`) ?? datasheetNames.get(entryId))?.at(-1)

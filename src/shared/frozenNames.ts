/** The names BSData gave each entry, by ID, newest last, frozen in `catalogue/legacy-ids/{datasheet,entry}-names.json`. */
export type FrozenNames = Record<'datasheetNames' | 'entryNames', ReadonlyMap<string, readonly string[]>>

/**
 * A BSData entry's frozen name in the rules version `rulesVersion`, for the entries it defines (`defined`) alone: its own
 * spelling where the freeze keyed one under it, otherwise the base version's, in its newest spelling. Pricing reads
 * datasheets and Enhancement options by it, and the prices revision hashes it, so both read the maps alike; it is in
 * `materializeFiles`, so a change to it composes the catalogue again.
 */
export function frozenNameOf(names: FrozenNames, defined: ReadonlySet<string> | undefined, rulesVersion: string | undefined) {
  const newest = (key: string) => (names.datasheetNames.get(key) ?? names.entryNames.get(key))?.at(-1)
  return (entryId: string) => (defined?.has(entryId) ? (newest(`${rulesVersion}~${entryId}`) ?? newest(entryId)) : undefined)
}

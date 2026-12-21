import { nameOf } from '../../src/core/catalogue'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { holdsCatalogueTree, loadCatalogue } from '../../src/server/catalogueIndex'
import { namedByVsLoaders } from '../../src/server/legacyNames'
import { type EntryName, frozenNameIn } from '../../src/server/vsDataPoints'

/** An entry VS Data's loaders name that a rules version's catalogue and its frozen names disagree on. */
export type StaleName = { version: string; id: string; catalogue: string | null; frozen: string | null }

const REFREEZE = 'pnpm catalogue:sync to it, then pnpm exec tsx scripts/freezeImportNames.ts catalogue-data, through a pinned batch'

export class CatalogueNamesStale extends Error {
  readonly code = 'catalogue_names_stale'

  constructor(readonly stale: readonly StaleName[]) {
    super(
      `catalogue_names_stale: ${stale.length} entries VS Data's loaders name differ from the frozen names; the live catalogue keeps its last good revision. Re-freeze: ${REFREEZE}.\n${stale
        .map(
          ({ version, id, catalogue, frozen }) =>
            `${version} ${id}: catalogue ${JSON.stringify(catalogue)}, frozen ${JSON.stringify(frozen)}`,
        )
        .join('\n')}`,
    )
  }

  /** The refusal as Markdown, for a release's job summary. */
  summary() {
    const rows = this.stale.map(
      ({ version, id, catalogue, frozen }) => `| ${version} | \`${id}\` | ${catalogue ?? '(none)'} | ${frozen ?? '(none)'} |`,
    )
    return [
      '## Live catalogue refresh refused: frozen names are stale',
      '',
      `The live catalogue keeps its last good revision. Re-freeze: ${REFREEZE}.`,
      '',
      '| Rules version | Entry | Catalogue name | Frozen name |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
    ].join('\n')
  }
}

/**
 * The entries of `named` that a rules version's catalogue and its frozen names disagree on: one the catalogue defines and
 * the freeze doesn't list, one the freeze lists and the catalogue no longer defines, or one spelled otherwise. VS Data's
 * loaders name entries only by the frozen names, so each would point a datasheet or Enhancement at no unit or price.
 */
export function staleNames(version: string, catalogueName: EntryName, frozenName: EntryName, named: Iterable<string>): StaleName[] {
  return [...named].flatMap((id) => {
    const catalogue = catalogueName(id) ?? null
    const frozen = frozenName(id) ?? null
    return catalogue === frozen ? [] : [{ version, id, catalogue, frozen }]
  })
}

/** Refuses a catalogue directory any of whose rules versions names an entry VS Data's loaders name otherwise than the freeze. */
export function checkFrozenNames(directory: string) {
  const stale = (readCatalogueComposition(directory)?.editions ?? []).flatMap((entry) => {
    // A rules version with no BSData tree names its entries only by the frozen names, so none can differ from them.
    if (!holdsCatalogueTree(editionDirectory(directory, entry))) return []
    const loaded = loadCatalogue(editionDirectory(directory, entry), entry.base ? undefined : entry.edition, {
      snapshotDirectory: directory,
    })
    if (!loaded) throw new Error(`${entry.edition.id} has no catalogue to check its frozen names against`)
    const { definitions } = loaded.index
    const catalogueName: EntryName = (id) => {
      const definition = definitions.get(id)
      return definition && nameOf(definition, definitions)
    }
    return staleNames(entry.edition.id, catalogueName, frozenNameIn(entry.edition.id), namedByVsLoaders)
  })
  if (stale.length) throw new CatalogueNamesStale(stale)
}

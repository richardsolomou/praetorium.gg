import { hash } from 'node:crypto'
import { compactReleaseIn } from './absentAbilities'
import { vsRuleRecordsIn } from './vsDataEffects'
import fs from 'node:fs'
import path from 'node:path'
import type { CatalogueEdition } from '../core/catalogueEdition'
import { remember } from '../core/collections'
import {
  baseRulesVersionIn,
  constructionReader,
  frozenNameIn,
  legacyUnitIds,
  loadedEditionIn,
  vsPointsIn,
  vsProfilesIn,
  vsRosterDefinitionsIn,
  vsRosterDefinitionsSteps,
} from './vsDataPoints'
import { baseSizesByEntry } from '../shared/vsDataBaseSizes'
import { freezesOwnIds } from '../shared/importNames'
import { legacyImportIds } from './legacyNames'
import { idsIn } from '../shared/vsDataPoints'
import { type LoadedCatalogue, treelessCatalogue } from '../shared/catalogueIndex'
import type { VsRosterData } from '../shared/vsDataLegality'
import { completeSteps, type Steps, type Stepwise, stepThrough, stepwise } from '../shared/steps'
import { liveCatalogueRevision } from './liveCatalogue'
import { readRevisions } from './catalogueSources'

export function catalogueDirectory(dataDirectory = process.env.DATA_DIR ?? '/data') {
  const live = liveCatalogueRevision()
  return live ? path.join(live.directory, 'catalogue') : (process.env.CATALOGUE_DIR ?? path.join(path.resolve(dataDirectory), 'catalogue'))
}
/**
 * Whether a snapshot directory holds BSData's tree, pinned in its revision and present, as one published before the
 * catalogue went does. Nothing loads the tree any more (`loadCatalogue`).
 */
export function holdsCatalogueTree(directory: string) {
  return (
    fs.existsSync(path.join(directory, 'revision.json')) &&
    Boolean(readRevisions(directory).definitions) &&
    fs.existsSync(path.join(directory, 'definitions'))
  )
}

export function loadCatalogue(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  options?: { snapshotDirectory?: string; base?: LoadedCatalogue },
): LoadedCatalogue | null {
  return completeSteps(loadCatalogueSteps(directory, edition, options))
}

/**
 * A rules version read from its VS Data release alone (`treelessCatalogue`): its books, Detachments, roster definitions,
 * points, stat lines and what each rule record does, with the keywords and base sizes its compacted release keeps. Null
 * where the snapshot holds no release for it. A snapshot that still holds BSData's tree, as one published before the
 * catalogue went, is read the same way: nothing reads the tree any more.
 */
export function* loadCatalogueSteps(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  {
    /** The snapshot holding every rules version's VS Data release, which a rules version's own folder does not. */
    snapshotDirectory = directory,
    /** The base catalogue, for the rules version that is the base's own: it reads the same release, so it shares what was read. */
    base,
  }: { snapshotDirectory?: string; base?: LoadedCatalogue } = {},
): Steps<LoadedCatalogue | null> {
  if (!fs.existsSync(path.join(directory, 'revision.json'))) return null
  const revision = readRevisions(directory)
  const named = catalogueRevision({ ...revision, ...(edition ? { edition: edition.id } : {}) })
  if (base && edition && !freezesOwnIds(legacyImportIds, edition.id)) {
    const { vsRoster, keywords, vsPoints, vsProfiles, baseSizes, vsRosterIn } = base
    return treelessCatalogue(
      {
        ...loadedEditionIn(snapshotDirectory, edition),
        vsRoster,
        keywords,
        ...(vsPoints ? { vsPoints } : {}),
        ...(vsProfiles ? { vsProfiles } : {}),
        ...(baseSizes ? { baseSizes } : {}),
        ...(vsRosterIn ? { vsRosterIn } : {}),
      },
      named,
    )
  }
  const current = baseRulesVersionIn(snapshotDirectory)
  const names = frozenNameIn(edition?.id ?? current)
  // One parse of the release's construction file, which each of these reads.
  const constructions = constructionReader()
  const vsRoster = vsRosterDefinitionsIn(directory, names, edition?.id, constructions)
  if (!vsRoster) return null
  yield
  // What every rule record does, from VS Data's effect blocks where the snapshot keeps them.
  const rules = vsRuleRecordsIn(snapshotDirectory, edition?.id)
  if (rules) Object.assign(vsRoster, rules)
  const release = compactReleaseIn(directory, edition?.id)
  const keywords = Object.values(release?.keywords ?? {})
  yield
  const vsPoints = vsPointsIn(directory, names, edition?.id, constructions)
  const vsProfiles = vsProfilesIn(directory, names, keywords, edition?.id, constructions)
  yield
  return treelessCatalogue(
    {
      ...loadedEditionIn(snapshotDirectory, edition),
      vsRoster,
      keywords,
      ...(vsPoints ? { vsPoints } : {}),
      ...(vsProfiles ? { vsProfiles } : {}),
      // Each datasheet's base is its VS Data unit's, joined as its stat lines are, by the frozen units map too.
      ...(release?.units
        ? { baseSizes: baseSizesByEntry({ units: release.units, entries: release.entries }, idsIn(legacyUnitIds, edition?.id ?? null)) }
        : {}),
      // The current rules, under their plain book IDs or their version's own, read a pick saved in an earlier rules
      // version there, by that version's own release.
      ...(!edition || edition.id === current ? { vsRosterIn: savedVersionsIn(snapshotDirectory) } : {}),
    },
    named,
  )
}

type SavedVersions = NonNullable<LoadedCatalogue['vsRosterIn']>
/** What each lookup of earlier versions has read, or is reading a step at a time (`savedVersionSteps`). */
const savedVersionReads = new WeakMap<SavedVersions, (rulesVersion: string) => Stepwise<VsRosterData | null>>()

/**
 * Each rules version's roster definitions and points from the snapshot's releases, read once when first asked for. Asking
 * always answers whole: it finishes at once what `savedVersionSteps` has begun.
 */
function savedVersionsIn(directory: string): SavedVersions {
  const reads = new Map<string, Stepwise<VsRosterData | null>>()
  // Named as the current rules version names its entries, which a saved pick is read against.
  const names = frozenNameIn(baseRulesVersionIn(directory))
  const readOf = (rulesVersion: string) =>
    remember(reads, rulesVersion, () => stepwise(() => vsRosterDefinitionsSteps(directory, names, rulesVersion)))
  const savedIn: SavedVersions = (rulesVersion) => readOf(rulesVersion).get()
  savedVersionReads.set(savedIn, readOf)
  return savedIn
}

/** Reads these earlier rules versions a step at a time, for `loaded` to read picks saved in them by. */
export function* savedVersionSteps(loaded: LoadedCatalogue, rulesVersions: Iterable<string>): Steps<void> {
  const readOf = loaded.vsRosterIn && savedVersionReads.get(loaded.vsRosterIn)
  if (!readOf) return
  for (const rulesVersion of rulesVersions) {
    const read = readOf(rulesVersion)
    if (read.step()) continue
    yield
    yield* stepThrough(read)
    // What reads the version next starts a turn of its own.
    yield
  }
}

export function catalogueRevision(revisions: Record<string, string>) {
  return hash('sha256', JSON.stringify(Object.entries(revisions).sort(([left], [right]) => left.localeCompare(right))))
}

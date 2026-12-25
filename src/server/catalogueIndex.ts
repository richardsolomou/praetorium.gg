import { hash } from 'node:crypto'
import { compactReleaseIn } from './absentAbilities'
import { vsRuleRecordsSteps } from './vsDataEffects'
import fs from 'node:fs'
import path from 'node:path'
import type { CatalogueEdition } from '../core/catalogueEdition'
import { remember } from '../core/collections'
import {
  baseRulesVersionIn,
  constructionReaderSteps,
  frozenNameIn,
  legacyUnitIds,
  loadedEditionIn,
  vsPointsIn,
  vsProfilesIn,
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

export const catalogueInstalled = (directory: string) => fs.existsSync(path.join(directory, 'revision.json'))

export function loadCatalogue(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  options?: { snapshotDirectory?: string; base?: LoadedCatalogue },
): LoadedCatalogue | null {
  return completeSteps(loadCatalogueSteps(directory, edition, options))
}

/**
 * Null where the snapshot holds no VS Data release for the rules version; one that still holds BSData's tree is read
 * the same way, since nothing reads the tree any more.
 */
export function* loadCatalogueSteps(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  {
    /** Holds every rules version's VS Data release, which a rules version's own folder does not. */
    snapshotDirectory = directory,
    /** Passed for the rules version that is the base's own, which reads the same release. */
    base,
  }: { snapshotDirectory?: string; base?: LoadedCatalogue } = {},
): Steps<LoadedCatalogue | null> {
  if (!catalogueInstalled(directory)) return null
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
  // Read once for everything below that reads it.
  const constructions = yield* constructionReaderSteps(directory, edition?.id)
  const vsRoster = yield* vsRosterDefinitionsSteps(directory, names, edition?.id, constructions)
  if (!vsRoster) return null
  yield
  const rules = yield* vsRuleRecordsSteps(snapshotDirectory, edition?.id)
  if (rules) Object.assign(vsRoster, rules)
  yield
  const release = compactReleaseIn(directory, edition?.id)
  const keywords = Object.values(release?.keywords ?? {})
  yield
  const vsPoints = vsPointsIn(directory, names, edition?.id, constructions)
  yield
  const vsProfiles = vsProfilesIn(directory, names, keywords, edition?.id, constructions)
  yield
  return treelessCatalogue(
    {
      ...loadedEditionIn(snapshotDirectory, edition),
      vsRoster,
      keywords,
      ...(vsPoints ? { vsPoints } : {}),
      ...(vsProfiles ? { vsProfiles } : {}),
      // Joined as the stat lines are, by the frozen units map too.
      ...(release?.units
        ? { baseSizes: baseSizesByEntry({ units: release.units, entries: release.entries }, idsIn(legacyUnitIds, edition?.id ?? null)) }
        : {}),
      // The current rules read a pick saved in an earlier rules version there, by that version's own release.
      ...(!edition || edition.id === current ? { vsRosterIn: savedVersionsIn(snapshotDirectory) } : {}),
    },
    named,
  )
}

type SavedVersions = NonNullable<LoadedCatalogue['vsRosterIn']>
/** What each lookup of earlier versions has read, or is reading a step at a time (`savedVersionSteps`). */
const savedVersionReads = new WeakMap<SavedVersions, (rulesVersion: string) => Stepwise<VsRosterData | null>>()

/**
 * Each version is read once when first asked for; asking always answers whole, finishing at once what
 * `savedVersionSteps` has begun.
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

export function* savedVersionSteps(loaded: LoadedCatalogue, rulesVersions: Iterable<string>): Steps<void> {
  const readOf = loaded.vsRosterIn && savedVersionReads.get(loaded.vsRosterIn)
  if (!readOf) return
  for (const rulesVersion of rulesVersions) {
    const read = readOf(rulesVersion)
    if (read.step()) continue
    yield
    yield* stepThrough(read)
    yield
  }
}

export function catalogueRevision(revisions: Record<string, string>) {
  return hash('sha256', JSON.stringify(Object.entries(revisions).sort(([left], [right]) => left.localeCompare(right))))
}

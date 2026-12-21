import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  catalogueSourcesSchema,
  disabledCatalogueSources,
  type CatalogueSourceConfig,
  type SnapshotSourceName,
} from '../../src/server/catalogueSources'
import { catalogueCompositionSchema, type CatalogueComposition } from '../../src/server/catalogueComposition'
import { battlemasterCatalogue, fetchInto } from '../../src/server/sync'
import { userCacheRoot } from './catalogueCache'

/** The commit a GitHub branch points at now. */
export function upstreamHead(repository: string, branch: string) {
  const ref = `refs/heads/${branch}`
  const result = execFileSync('git', ['ls-remote', '--exit-code', `https://github.com/${repository}.git`, ref], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
    .trim()
    .split(/\s+/)
  const head = result[0]
  if (!head || !/^[a-f0-9]{40}$/.test(head) || result[1] !== ref || result.length !== 2)
    throw new Error(`invalid upstream commit for ${repository}@${branch}`)
  return head
}

/** A source's files at one commit, fetched once into the per-user cache, which keeps only the latest commit fetched. */
export async function cachedUpstream(repository: string, revision: string, sourcePath?: string) {
  const parent = path.join(userCacheRoot(), 'upstream-sources', repository.replace('/', '__'))
  const directory = path.join(parent, revision)
  if (!fs.existsSync(directory)) {
    await fetchInto(repository, revision, directory, sourcePath)
    for (const other of fs.readdirSync(parent))
      if (other !== revision) fs.rmSync(path.join(parent, other), { recursive: true, force: true })
  }
  return sourcePath ? path.join(directory, sourcePath) : directory
}

/**
 * The sources a live refresh follows, each moved to its branch's head: the icons and the translations. The terrain stays
 * at its pin, releases move only when a new one is chosen, and the composition is returned as it is, as no source it
 * could overlay or replace is followed any more.
 */
export async function resolveCatalogueUpstream(
  sources: CatalogueSourceConfig,
  composition: CatalogueComposition | null,
  report: (message: string) => void = () => {},
  /** Sources the build leaves out (`CATALOGUE_DISABLED_SOURCES`): kept at their pins, never followed. */
  disabled: ReadonlySet<SnapshotSourceName> = disabledCatalogueSources(),
) {
  let changed = false
  const resolve = <T extends NonNullable<CatalogueSourceConfig['translations']>>(source: T, label: string): T => {
    if (disabled.has(label as SnapshotSourceName)) return source
    const head = upstreamHead(source.repository, source.branch)
    if (head !== source.revision) {
      changed = true
      report(`${label}: ${source.revision} -> ${head}`)
    }
    return { ...source, revision: head }
  }
  // Battlemaster's terrain corrections (catalogue/patches/battlemaster) are written against one catalogue and refused
  // against any other, so following it fails every refresh: the pin moves only with corrections rewritten for the new one.
  const terrain = (await battlemasterCatalogue(sources.battlemaster)).revision
  if (terrain !== sources.battlemaster.revision)
    report(
      `battlemaster: held at ${sources.battlemaster.revision}; upstream serves ${terrain}, which needs its terrain corrections rewritten`,
    )
  const nextSources = catalogueSourcesSchema.parse({
    icons: resolve(sources.icons, 'icons'),
    ...(sources.translations ? { translations: resolve(sources.translations, 'translations') } : {}),
    // A release is pinned by its archive and moves only when a new release is chosen.
    ...(sources.summaries ? { summaries: sources.summaries } : {}),
    battlemaster: sources.battlemaster,
  })
  return { sources: nextSources, composition: composition && catalogueCompositionSchema.parse(composition), changed }
}

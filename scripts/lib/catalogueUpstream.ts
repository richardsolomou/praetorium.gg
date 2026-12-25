import { execFileSync } from 'node:child_process'
import {
  catalogueSourcesSchema,
  disabledCatalogueSources,
  type CatalogueSourceConfig,
  type SnapshotSourceName,
} from '../../src/server/catalogueSources'
import { catalogueCompositionSchema, type CatalogueComposition } from '../../src/server/catalogueComposition'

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

/**
 * The sources a live refresh follows, each moved to its branch's head: the icons and the translations. Releases move
 * only when a new one is chosen, and the composition is returned as it is, as no source it could overlay or replace is
 * followed any more.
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
  const nextSources = catalogueSourcesSchema.parse({
    icons: resolve(sources.icons, 'icons'),
    ...(sources.translations ? { translations: resolve(sources.translations, 'translations') } : {}),
    // A release is pinned by its archive and moves only when a new release is chosen.
    ...(sources.summaries ? { summaries: sources.summaries } : {}),
  })
  return { sources: nextSources, composition: composition && catalogueCompositionSchema.parse(composition), changed }
}

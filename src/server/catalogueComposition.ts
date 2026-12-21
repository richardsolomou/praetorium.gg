import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { catalogueEditionSchema, editionCatalogueId } from '../core/catalogueEdition'
import { onFoldedEdition } from '../core/editionMigrations'
import { publishedSourcesSchema, repositorySourceSchema } from './catalogueSources'
import { isSafeRelativePath } from './relativePath'
import { frozenNameOf } from '../shared/frozenNames'
import { idsIn } from '../shared/vsDataPoints'
import { CATALOGUE_COMPOSITION_FILE, PRICES_FILE } from './pricesRevisions'

/**
 * The BSData catalogue tree, which an earlier published composition replaces or overlays per rules version: read as
 * history, never composed again (`composeCatalogue` refuses it).
 */
const sourceNames = ['definitions'] as const
/** Adds the MFM fork's `points` and Game Datacards' `datacards`, which an earlier published composition may overlay. */
const overlaySourceNames = [...sourceNames, 'points', 'datacards'] as const
const relativeFile = z.string().max(240).refine(isSafeRelativePath, 'expected a relative file path')
const overlaySchema = z
  .object({
    source: z.enum(overlaySourceNames),
    ...repositorySourceSchema.shape,
    files: z.array(relativeFile).min(1).max(1000),
  })
  .superRefine((overlay, context) => {
    if (new Set(overlay.files).size !== overlay.files.length) context.addIssue({ code: 'custom', message: 'duplicate overlay files' })
  })

export const catalogueCompositionSchema = z
  .object({
    format: z.literal('praetorium.catalogue-composition.v1'),
    baseSources: publishedSourcesSchema.optional(),
    overlays: z.array(overlaySchema).max(32),
    editions: z
      .array(
        z.object({
          edition: catalogueEditionSchema,
          base: z.literal(true).optional(),
          /** The rules version whose VS Data release this one reads, as VS Data folded this one into it. */
          summaries: z.string().min(1).max(80).optional(),
          snapshot: z
            .object({
              format: z.literal('praetorium.catalogue-pointer.v1'),
              id: z.string().regex(/^[a-f0-9]{64}$/),
              archiveSha256: z.string().regex(/^[a-f0-9]{64}$/),
            })
            .optional(),
          sources: z.object({
            definitions: repositorySourceSchema.optional(),
          }),
          overlays: z.array(overlaySchema).max(32),
        }),
      )
      .max(16),
  })
  .superRefine((composition, context) => {
    for (const configuration of composition.editions) {
      if (configuration.base && (configuration.snapshot || Object.keys(configuration.sources).length || configuration.overlays.length))
        context.addIssue({ code: 'custom', message: 'base editions cannot replace or overlay their sources' })
      if (configuration.snapshot && (Object.keys(configuration.sources).length || configuration.overlays.length))
        context.addIssue({ code: 'custom', message: 'snapshot editions cannot replace sources or overlay files' })
    }
    const ids = composition.editions.map(({ edition }) => edition.id)
    if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'duplicate edition IDs' })
    for (const { edition, summaries } of composition.editions)
      if (summaries !== undefined && (summaries === edition.id || !ids.includes(summaries)))
        context.addIssue({ code: 'custom', message: `${edition.id} reads the summaries of no other rules version` })
    const routes = composition.editions.flatMap(({ edition }) => [...new Set([edition.id, edition.slug ?? edition.id])])
    if (new Set(routes).size !== routes.length) context.addIssue({ code: 'custom', message: 'conflicting edition rules slugs' })
    const defaults = composition.editions.filter(({ edition }) => edition.default).flatMap(({ edition }) => edition.catalogueIds)
    if (new Set(defaults).size !== defaults.length)
      context.addIssue({ code: 'custom', message: 'a faction can have only one default edition' })
    for (const overlays of [composition.overlays, ...composition.editions.map((edition) => edition.overlays)]) {
      const files = overlays.flatMap((overlay) => overlay.files.map((file) => `${overlay.source}/${file}`))
      if (new Set(files).size !== files.length) context.addIssue({ code: 'custom', message: 'overlays cannot replace the same file twice' })
    }
  })

export type CatalogueComposition = z.infer<typeof catalogueCompositionSchema>
export type CatalogueOverlay = CatalogueComposition['overlays'][number]
/** Sources no price or verdict reads, left out of every prices revision. */
const UNPRICED = new Set(['icons', 'translations', 'battlemaster', 'images'])
/**
 * What a snapshot's root holds beside the base rules version's own data: the other versions, every version's release
 * (each version's added back by name) and what is derived from or describes the sources.
 */
const SNAPSHOT_ONLY = new Set([
  'editions',
  'summaries',
  'canonical',
  'changes',
  'revision.json',
  'provenance.json',
  CATALOGUE_COMPOSITION_FILE,
  PRICES_FILE,
])

function* filesUnder(directory: string, relative = ''): Generator<string> {
  const target = path.join(directory, relative)
  if (!fs.statSync(target).isDirectory()) {
    yield relative
    return
  }
  for (const name of fs.readdirSync(target).sort()) yield* filesUnder(directory, path.join(relative, name))
}

/** The frozen ID maps a rules version's prices read (`vsDataPoints.ts`), each as `idsIn` resolves it for that version. */
const PRICED_ID_MAPS = ['books', 'detachments', 'enhancements', 'units']

/**
 * A hash of what a rules version prices and is judged from: the bytes of every file in its own data under the snapshot
 * root `directory` but sources no price reads (`UNPRICED`), its VS Data release files and those of the release its
 * `summaries` names, and, from the `catalogue/` configuration it was composed with, each frozen ID map as that version
 * reads it, the entries it defines (`defined-entries.json`) with the frozen name each answers to there
 * (`legacy-ids/{datasheet,entry}-names.json`) and, for the base version, the options map its shell reads.
 * Anything else, as another version's release or entry, leaves it as it was.
 */
export function pricesRevisionOf(directory: string, entry: CatalogueComposition['editions'][number], configuration: string) {
  const digest = createHash('sha256')
  const add = (name: string, bytes: Uint8Array | string) => digest.update(name).update('\0').update(bytes).update('\0')
  const json = (file: string): unknown => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null)
  const own = editionDirectory(directory, entry)
  for (const top of fs.existsSync(own) ? fs.readdirSync(own).sort() : []) {
    // A dotfile is the build's own, as the Git directory patches apply in or a snapshot's install record.
    if (top.startsWith('.') || UNPRICED.has(top) || top === 'revision.json' || (entry.base && SNAPSHOT_ONLY.has(top))) continue
    for (const file of filesUnder(own, top)) add(file, fs.readFileSync(path.join(own, file)))
  }
  const releases = new Set([entry.edition.id, entry.summaries ?? entry.edition.id])
  const summaries = path.join(directory, 'summaries')
  for (const file of fs.existsSync(summaries) ? fs.readdirSync(summaries).sort() : [])
    if (releases.has(file.split('.')[0]!)) add(`summaries/${file}`, fs.readFileSync(path.join(summaries, file)))
  // Pricing reads the base version's maps by their bare keys and any other's by its own over them.
  const version = entry.base ? null : entry.edition.id
  for (const name of PRICED_ID_MAPS) {
    const maps = json(path.join(configuration, 'legacy-ids', `${name}.json`))
    for (const [field, map] of Object.entries(maps && typeof maps === 'object' ? maps : {}))
      if (map && typeof map === 'object' && !Array.isArray(map))
        add(`legacy-ids/${name}.json#${field}`, JSON.stringify([...idsIn(map as Record<string, unknown>, version)].sort(byKey)))
  }
  const defined = json(path.join(configuration, 'defined-entries.json')) as { versions?: Record<string, unknown> } | null
  const listed = defined?.versions?.[entry.edition.id]
  add('defined-entries.json', JSON.stringify(listed ?? null))
  // Pricing reads a datasheet or Enhancement option at a VS Data price only by its frozen name, so each defined entry's
  // name, as `frozenNameIn` reads it for this version, is hashed too. A version that defines none reads no name, and
  // hashes nothing for them, so its revision, and the stored summaries under it, stay as they were.
  const entries = Array.isArray(listed) ? [...new Set(listed.map(String))].sort() : []
  if (entries.length) {
    const names = (file: string) => {
      const read = json(path.join(configuration, 'legacy-ids', file)) as { names?: Record<string, string[]> } | null
      return new Map(Object.entries(read?.names ?? {}))
    }
    const nameOf = frozenNameOf(
      { datasheetNames: names('datasheet-names.json'), entryNames: names('entry-names.json') },
      new Set(entries),
      entry.edition.id,
    )
    add('legacy-ids/*-names.json', JSON.stringify(entries.map((id) => [id, nameOf(id) ?? null])))
  }
  if (entry.base) add('legacy-ids/options.json', JSON.stringify(json(path.join(configuration, 'legacy-ids', 'options.json'))))
  return digest.digest('hex')
}

const byKey = ([left]: [string, unknown], [right]: [string, unknown]) => (left < right ? -1 : left > right ? 1 : 0)

export function readCatalogueComposition(directory: string): CatalogueComposition | null {
  const file = path.join(directory, CATALOGUE_COMPOSITION_FILE)
  if (!fs.existsSync(file)) return null
  if (fs.statSync(file).size > 1024 * 1024) throw new Error('catalogue composition exceeds 1 MiB')
  return catalogueCompositionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
}

/** Where an edition's data lives: the base catalogue's own directory when it aliases the base, else its own under `editions/`. */
export function editionDirectory(directory: string, entry: CatalogueComposition['editions'][number]) {
  return entry.base ? directory : path.join(directory, 'editions', entry.edition.id)
}

const releaseRulesVersionSchema = z.object({ rulesVersion: z.object({ update: z.string().min(1) }) })

/**
 * Each rules version's MFM, as the VS Data release it reads names it (`rulesVersion.update`, which
 * `checkVsDataRelease` binds to the rules version of that name), from the snapshot `directory`.
 */
export function editionMfmVersions(directory: string, composition: CatalogueComposition | null) {
  return new Map(
    (composition?.editions ?? [])
      .filter((entry) => !entry.snapshot)
      .flatMap((entry) => {
        const file = path.join(directory, 'summaries', `${entry.summaries ?? entry.edition.id}.json`)
        const release = fs.existsSync(file) ? releaseRulesVersionSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8'))) : null
        return release?.success ? [[entry.edition.id, release.data.rulesVersion.update] as const] : []
      }),
  )
}

/**
 * A published rules version is one MFM version: fixes, codexes and GW's dated builds within it
 * advance its sources in place, and only a new MFM version needs a new rules version. Retired
 * versions keep their sources for the rosters and battles that still read them, until
 * `catalogue/edition-migrations.json` folds every one of their books into another version.
 */
export function validateEditionContinuity(
  previous: CatalogueComposition | null,
  next: CatalogueComposition | null,
  mfm?: { previous: ReadonlyMap<string, string>; next: ReadonlyMap<string, string> },
) {
  for (const prior of previous?.editions ?? []) {
    const { edition, snapshot } = prior
    const selected = next?.editions.find((entry) => entry.edition.id === edition.id)
    if (
      !selected &&
      next &&
      edition.status === 'retired' &&
      edition.catalogueIds.every((id) => onFoldedEdition(editionCatalogueId(edition.id, id)))
    )
      continue
    if (!selected || !next || !previous)
      throw new Error(`retain edition ${edition.id} for saved lists and history; retire it instead of deleting it`)
    if (snapshot && JSON.stringify(snapshot) !== JSON.stringify(selected.snapshot))
      throw new Error(`edition ${edition.id} cannot replace its immutable snapshot`)
    const current = selected.edition
    if (edition.slug && edition.slug !== current.slug) throw new Error(`edition ${edition.id} cannot change its published rules slug`)
    if (edition.releases.some((release, index) => JSON.stringify(release) !== JSON.stringify(current.releases[index]))) {
      throw new Error(`edition ${edition.id} cannot rewrite published release history`)
    }
    if (edition.catalogueIds.some((id) => !current.catalogueIds.includes(id)))
      throw new Error(`edition ${edition.id} cannot remove published faction identities`)
    if (edition.status === 'preview' || JSON.stringify(editionSources(previous, prior)) === JSON.stringify(editionSources(next, selected)))
      continue
    const [before, after] = [mfm?.previous.get(edition.id), mfm?.next.get(edition.id)]
    if (edition.status === 'released' && before && before === after) continue
    throw new Error(
      edition.status === 'retired'
        ? `rules version ${edition.id} is retired; keep its published sources for saved lists`
        : before && after
          ? `rules version ${edition.id} publishes ${before}; add a new version for ${after}`
          : `rules version ${edition.id} has published rules; add a new version for source changes`,
    )
  }
}

function editionSources(composition: CatalogueComposition, selected: CatalogueComposition['editions'][number]) {
  if (selected.snapshot) return selected.snapshot
  const pin = (source: CatalogueOverlay | CatalogueComposition['editions'][number]['sources']['definitions']) =>
    source ? { revision: source.revision, path: source.path } : null
  return sourceNames.map((name) => ({
    source: pin(selected.sources[name] ?? composition.baseSources?.[name]),
    overlays: [...(selected.sources[name] ? [] : composition.overlays), ...selected.overlays]
      .filter((overlay) => overlay.source === name)
      .map((overlay) => ({ ...pin(overlay), files: overlay.files })),
  }))
}

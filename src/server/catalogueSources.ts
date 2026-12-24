import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import rawSources from '../../catalogue/sources.json' with { type: 'json' }
import { isSafeRelativePath } from './relativePath'

export const repositorySourceSchema = z.object({
  repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'expected owner/name'),
  branch: z.string().min(1),
  revision: z.string().regex(/^[0-9a-f]{40}$/, 'expected a full Git commit SHA'),
  path: z.string().refine(isSafeRelativePath, 'expected a relative source path').optional(),
  license: z.string().min(1).nullable(),
  licenseUrl: z.url().optional(),
  attribution: z.string().optional(),
  description: z.string().optional(),
})

// Battlemaster drew the Chapter Approved and Combat Patrol terrain before VS Data did; a snapshot from then records it.
const battlemasterSourceSchema = z.object({
  revision: z.string().regex(/^[0-9a-f]{64}$/, 'expected a SHA-256 catalogue hash'),
  baseUrl: z.literal('https://battlemaster.online'),
  owner: z.string().min(1),
  missionPack: z.literal('chapter-approved-2026'),
  // Optional because snapshots published before it record their sources without it.
  combatPatrolPack: z.literal('combat-patrol').optional(),
  license: z.string().min(1).nullable(),
  licenseUrl: z.url().optional(),
  attribution: z.string().min(1),
  description: z.string().optional(),
})

const releasePinSchema = z.object({
  release: z.string().regex(/^(?:[a-z0-9]+-)*v\d+\.\d+\.\d+$/, 'expected a release tag'),
  asset: z.string().regex(/^[\w.-]+\.tar$/, 'expected a tar asset name'),
  revision: z.string().regex(/^[0-9a-f]{64}$/, 'expected the archive SHA-256'),
})

const releaseSourceSchema = releasePinSchema.extend({
  repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'expected owner/name'),
  /** Releases of the same project for earlier rules versions, each read for the version its own manifest names. */
  earlier: z.array(releasePinSchema).optional(),
  license: z.string().min(1).nullable(),
  licenseUrl: z.url().optional(),
  attribution: z.string().optional(),
  description: z.string().optional(),
})

export const catalogueSourcesSchema = z.object({
  icons: repositorySourceSchema.extend({
    icons: z
      .record(z.string().regex(/^[a-z0-9-]+$/), z.string())
      .refine((icons) => Object.keys(icons).length > 0, 'icon selection is empty'),
  }),
  // Optional because snapshots published before it record their sources without it.
  translations: repositorySourceSchema.optional(),
  summaries: releaseSourceSchema.optional(),
})

/**
 * The sources a published snapshot's composition records (`baseSources`): those configured now, and the BSData
 * `definitions` and Battlemaster pins a snapshot from before the catalogue was built from VS Data alone carries, read
 * as history.
 */
export const publishedSourcesSchema = catalogueSourcesSchema.extend({
  definitions: repositorySourceSchema.optional(),
  battlemaster: battlemasterSourceSchema.optional(),
})

export const SNAPSHOT_SOURCE_NAMES = ['icons', 'translations', 'summaries'] as const
/**
 * Sources earlier published snapshots carry; they are read as history and never materialized again. `definitions` is
 * the BSData catalogue tree, which the rollback pin and every snapshot before it still hold; `battlemaster` the terrain
 * layouts snapshots held before VS Data drew the battlefields.
 */
export const RETIRED_SOURCE_NAMES = ['definitions', 'rules', 'marineCodex', 'points', 'datacards', 'battlemaster'] as const
export type SnapshotSourceName = (typeof SNAPSHOT_SOURCE_NAMES)[number] | (typeof RETIRED_SOURCE_NAMES)[number]

export function isSnapshotSourceName(value: string): value is SnapshotSourceName {
  return [...RETIRED_SOURCE_NAMES, ...SNAPSHOT_SOURCE_NAMES].some((name) => name === value)
}
/** `historical` reads a published snapshot as history, passing over a source this code no longer has. */
export function revisionsOf(value: unknown, historical = false): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('catalogue revisions are invalid')
  const revisions: Record<string, string> = {}
  for (const [name, revision] of Object.entries(value)) {
    const known = isSnapshotSourceName(name)
    if (historical && !known) continue
    if (!known || typeof revision !== 'string' || !revision) {
      throw new Error(`catalogue revision ${name} is invalid`)
    }
    revisions[name] = revision
  }
  return revisions
}

/** A snapshot directory's `revision.json`, validated like every other revision record. */
export const readRevisions = (directory: string, historical = false) =>
  revisionsOf(JSON.parse(fs.readFileSync(path.join(directory, 'revision.json'), 'utf8')), historical)

export type CatalogueSourceConfig = z.infer<typeof catalogueSourcesSchema>
export type PublishedCatalogueSources = z.infer<typeof publishedSourcesSchema>
export type ReleaseSource = z.infer<typeof releaseSourceSchema>
export { releasesOf } from './releasePins.ts'

export const catalogueSources = catalogueSourcesSchema.parse(rawSources)

export function disabledCatalogueSources(value = process.env.CATALOGUE_DISABLED_SOURCES): ReadonlySet<SnapshotSourceName> {
  const disabled = new Set<SnapshotSourceName>()
  for (const name of value
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean) ?? []) {
    if (!isSnapshotSourceName(name)) throw new Error(`unknown disabled catalogue source ${name}`)
    disabled.add(name)
  }
  return disabled
}

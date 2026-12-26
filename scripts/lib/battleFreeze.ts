import { execFileSync } from 'node:child_process'
import { like } from 'drizzle-orm'
import { z } from 'zod'
import type { AppDatabase } from '../../src/db/database'
import { commands, sealedEventEntries } from '../../src/db/schema'
import { catalogueRevision } from '../../src/server/catalogueIndex'
import { replacedRulesVersion } from '../../src/shared/frozenArmyRules'

/**
 * Read from every army a battle recorded and every sealed list submitted; an entry with no submission time holds no list to
 * field.
 */
export async function replacedRulesVersionIn(database: AppDatabase, editions: Parameters<typeof replacedRulesVersion>[0]) {
  const attached = await database
    .select({ at: commands.at, body: commands.body })
    .from(commands)
    .where(like(commands.body, '%"attach-roster"%'))
  const sealed = await database
    .select({ at: sealedEventEntries.submittedAt, snapshot: sealedEventEntries.rosterSnapshot })
    .from(sealedEventEntries)
  return replacedRulesVersion(
    editions,
    attached.map(({ at, body }) => ({ at: Number(at), body })),
    sealed.flatMap(({ at, snapshot }) => (at === null ? [] : [{ at: Number(at), snapshot }])),
  )
}

const lockSchema = z.object({ revisions: z.record(z.string(), z.string()) })
// Older compositions carry fields the current schema refuses; only the base matters here.
const compositionBaseSchema = z.object({
  editions: z.array(z.object({ base: z.boolean().optional(), edition: z.object({ id: z.string() }) })).optional(),
})

/** Null before rules versions were named. */
export const compositionBase = (composition: unknown) =>
  compositionBaseSchema.parse(composition).editions?.find(({ base }) => base)?.edition.id ?? null

/**
 * Production deploys only main's first-parent commits, so those hold every pin it can have served. Its live refreshes keep the
 * pin's `summaries` release, which places each `live` revision when the pins with that release agree on one base. Refuses a
 * shallow clone, which would leave out older pins.
 */
export function servedRevisionsIn(repository: string, live: readonly Record<string, string>[] = []) {
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })
  const read = (commit: string, file: string) => {
    try {
      return JSON.parse(git('show', `${commit}:${file}`)) as unknown
    } catch {
      return null
    }
  }
  if (git('rev-parse', '--is-shallow-repository').trim() !== 'false') throw new Error(`${repository} is a shallow clone`)
  const served = new Map<string, string | null>()
  const byRelease = new Map<string, Set<string | null>>()
  const commits = git('log', '--first-parent', '--format=%H', 'HEAD', '--', 'catalogue.json', 'catalogue/composition.json')
  for (const commit of commits.split('\n').filter(Boolean)) {
    const lock = lockSchema.safeParse(read(commit, 'catalogue.json'))
    if (!lock.success) continue
    const composition = read(commit, 'catalogue/composition.json')
    // Newest first, so a pin ends on the commit that pinned it, whose composition its snapshot was built from.
    const base = composition === null ? null : compositionBase(composition)
    served.set(catalogueRevision(lock.data.revisions), base)
    const release = lock.data.revisions.summaries
    if (release) byRelease.set(release, (byRelease.get(release) ?? new Set()).add(base))
  }
  for (const revisions of live) {
    const bases = revisions.summaries ? byRelease.get(revisions.summaries) : undefined
    const revision = catalogueRevision(revisions)
    if (bases?.size === 1 && !served.has(revision)) served.set(revision, [...bases][0] ?? null)
  }
  return served
}

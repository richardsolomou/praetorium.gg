import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type RosterTags, rosterTagsSchema, tagsFromFolders, tagsOn } from '../src/core/rosterTags'
import { runningLocalDevPreview } from './localDevPreview'

/**
 * Proves the flatten that makes every roster variant a list of its own on this worktree's running dev stack, as after
 * `just production-copy`, and prints counts only, never an id, a name or a tag. It reads every list, its sharing, lock,
 * archive, version and the tags the library shows on it, runs the flatten, reads them again, then runs it a second time.
 * It exits non-zero when a list went missing, any of those changed, a variant is left, a variant doesn't name its base as
 * the list it was made from, a player with variants isn't marked for the Rosters page's notice, a player's flatten still
 * fails, or the second run changed anything. The tags each list showed before are read as the app before the flatten
 * read them, from the saved tags or folders by the list's group, never through the reader the flatten uses.
 * `--dry-run` only counts what the flatten would change, writing nothing.
 * `--shadow-diff` also counts, per field, the lists whose name, picks, tags or made-from differ between before and after
 * the flatten, split into expected and unexpected. Healthy is every unexpected count 0: the only expected difference is
 * a former variant now naming its base as the list it was made from; any other change to a name, picks, the tags a list
 * shows or where it was made from is unexpected, and the check exits non-zero.
 *
 *   just production-copy && pnpm exec tsx scripts/flattenRosterVariants.ts [--dry-run | --shadow-diff]
 */
const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, 'shadow-diff': { type: 'boolean' } } })

// Telemetry reads its project from the environment, so it is cleared before anything that reports is imported.
for (const name of ['VITE_POSTHOG_PROJECT_TOKEN', 'VITE_POSTHOG_HOST']) delete process.env[name]
const [
  { connect },
  { AccountRepository },
  { ProductOperator },
  { ProductRepository },
  { flattenAllRosterVariants },
  { rosterFolders, rosterTags, rosters, separatedRosterVariants },
] = await Promise.all([
  import('../src/db/database'),
  import('../src/server/accountRepository'),
  import('../src/server/productOperator'),
  import('../src/server/productRepository'),
  import('../src/server/rosterVariantsFlatten'),
  import('../src/db/schema'),
])

const preview = await runningLocalDevPreview(await realpath(process.cwd()))
if (!preview?.ready) throw new Error('Start this worktree with just dev, then run just production-copy, before this check')
const { DATABASE_URL: url } = z
  .object({ DATABASE_URL: z.string() })
  .parse(JSON.parse(await readFile(path.join(preview.dataDir, 'services.json'), 'utf8')))
// The flatten writes, so it only ever runs on a database on this machine.
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)) throw new Error('This check only runs on the dev stack')

const database = connect(url)
const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))

type Kept = { userId: string; visibility: string; locked: boolean; archived: boolean; updatedAt: bigint; name: string }

/** A player's saved tags as the app read them before the flatten: the tags row, else the folders saved before tags. */
async function legacyTags(userId: string): Promise<RosterTags> {
  const [row] = await database.select({ tags: rosterTags.tags }).from(rosterTags).where(eq(rosterTags.userId, userId))
  if (row) return rosterTagsSchema.parse(JSON.parse(row.tags))
  const [folders] = await database.select({ folders: rosterFolders.folders }).from(rosterFolders).where(eq(rosterFolders.userId, userId))
  return folders ? tagsFromFolders(JSON.parse(folders.folders)) : { tagged: {} }
}

const shownTags = (names: readonly string[]) => JSON.stringify([...names].sort())

/** `legacy` reads each list's tags as the app did before the flatten: its group's, keyed by its base. */
async function snapshot(legacy: boolean) {
  const rows = await database
    .select({
      id: rosters.id,
      userId: rosters.userId,
      name: rosters.name,
      visibility: rosters.visibility,
      locked: rosters.locked,
      archived: rosters.archived,
      updatedAt: rosters.updatedAt,
      baseRosterId: rosters.baseRosterId,
      copiedFromRosterId: rosters.copiedFromRosterId,
      // Compared, never printed or held whole.
      picks: sql<string>`md5(${rosters.picks})`,
    })
    .from(rosters)
  const lists = new Map<string, Kept>()
  // The flatten writes where a variant was made from, so that is compared apart from what it must keep.
  const madeFrom = new Map<string, string | null>()
  const picks = new Map<string, string>()
  for (const { id, baseRosterId: _, copiedFromRosterId, picks: held, ...kept } of rows) {
    lists.set(id, { ...kept, locked: Boolean(kept.locked), archived: Boolean(kept.archived) })
    madeFrom.set(id, copiedFromRosterId)
    picks.set(id, held)
  }
  const tags = new Map<string, string>()
  const byOwner = new Map<string, typeof rows>()
  for (const row of rows) {
    const owned = byOwner.get(row.userId)
    if (owned) owned.push(row)
    else byOwner.set(row.userId, [row])
  }
  for (const [userId, owned] of byOwner) {
    if (legacy) {
      const saved = await legacyTags(userId)
      for (const row of owned) {
        const names = tagsOn(saved, row.baseRosterId ?? row.id)
        if (names.length) tags.set(row.id, shownTags(names))
      }
    } else {
      const { tagged } = await repository.rosterTags(userId)
      for (const [id, names] of Object.entries(tagged)) tags.set(id, shownTags(names))
    }
  }
  const variants = rows.filter((row) => row.baseRosterId !== null && row.baseRosterId !== row.id)
  return {
    lists,
    tags,
    madeFrom,
    picks,
    bases: new Map(variants.map((row) => [row.id, row.baseRosterId!])),
    owners: new Set(variants.map((row) => row.userId)).size,
    variants: variants.length,
    grouped: rows.filter((row) => row.baseRosterId !== null).length,
    told: (await database.select({ userId: separatedRosterVariants.userId }).from(separatedRosterVariants)).length,
  }
}

let failed = false
const report = (label: string, count: number, expected?: number) => {
  const wrong = expected !== undefined && count !== expected
  failed ||= wrong
  console.log(`${label}: ${count}${wrong ? ` (expected ${expected})` : ''}`)
}

try {
  const before = await snapshot(true)
  report('lists', before.lists.size)
  report('variants', before.variants)
  if (values['dry-run']) {
    const totals = { players: 0, lists: 0, tagged: 0, untagged: 0 }
    for (let after = ''; ;) {
      const players = await repository.usersWithRosterVariants(after)
      for (const userId of players) {
        const counts = await repository.rosterVariantsOf(userId)
        totals.players++
        totals.lists += counts.lists
        totals.tagged += counts.tagged
        totals.untagged += counts.untagged
      }
      if (!players.length) break
      after = players.at(-1)!
    }
    report('players to flatten', totals.players)
    report('lists to make standalone', totals.lists, before.variants)
    report('lists to give their group tags', totals.tagged)
    report('lists past the tagged-list cap', totals.untagged)
  } else {
    const first = await flattenAllRosterVariants(repository)
    report('players flattened', first.players)
    report('lists made standalone', first.lists, before.variants)
    report('lists given their group tags', first.tagged)
    report('lists past the tagged-list cap', first.untagged, 0)
    report('players whose flatten still fails', first.failed, 0)
    const after = await snapshot(false)
    report('lists after', after.lists.size, before.lists.size)
    report('variants after', after.grouped, 0)
    let linked = 0
    for (const [id, base] of before.bases) if (after.madeFrom.get(id) === base) linked++
    report('variants that name their base as made from', linked, before.variants)
    report('players newly told their variants moved', after.told - before.told, before.owners)
    let missing = 0
    let changed = 0
    for (const [id, kept] of before.lists) {
      const now = after.lists.get(id)
      if (!now) missing++
      else if (
        JSON.stringify(now, (_, value: unknown) => (typeof value === 'bigint' ? `${value}` : value)) !==
        JSON.stringify(kept, (_, value: unknown) => (typeof value === 'bigint' ? `${value}` : value))
      )
        changed++
    }
    report('lists missing', missing, 0)
    report('lists whose name, owner, sharing, lock, archive or version changed', changed, 0)
    let retagged = 0
    for (const id of new Set([...before.tags.keys(), ...after.tags.keys()])) if (before.tags.get(id) !== after.tags.get(id)) retagged++
    report('lists whose shown tags changed', retagged, 0)
    if (values['shadow-diff']) {
      const fields = ['name', 'picks', 'tags', 'made-from'] as const
      const expected = Object.fromEntries(fields.map((field) => [field, 0])) as Record<(typeof fields)[number], number>
      const unexpected = { ...expected }
      for (const [id, kept] of before.lists) {
        const now = after.lists.get(id)
        if (!now) continue
        if (now.name !== kept.name) unexpected.name++
        if (after.picks.get(id) !== before.picks.get(id)) unexpected.picks++
        if (after.tags.get(id) !== before.tags.get(id)) unexpected.tags++
        if (after.madeFrom.get(id) !== before.madeFrom.get(id)) {
          const base = before.bases.get(id)
          if (base !== undefined && after.madeFrom.get(id) === base) expected['made-from']++
          else unexpected['made-from']++
        }
      }
      for (const field of fields) {
        report(`shadow diff, ${field}: lists that differ as expected`, expected[field])
        report(`shadow diff, ${field}: lists that differ unexpectedly`, unexpected[field], 0)
      }
    }
    const second = await flattenAllRosterVariants(repository)
    report('second run: players flattened', second.players, 0)
    report('second run: lists changed', second.lists + second.tagged, 0)
  }
} catch (error) {
  // A database error carries the values it was bound, as a list's name or picks: print only what kind of error it was.
  console.error(`The check stopped on ${error instanceof Error ? error.name : 'an error'}; it prints nothing of the data.`)
  failed = true
} finally {
  await database.$client.end()
}
if (failed) process.exitCode = 1

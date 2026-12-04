import path from 'node:path'
import { fieldedPicks } from '../src/core/battle'
import { commandSchema } from '../src/core/commands'
import { currentRosterIds } from '../src/core/retiredCatalogueIds'
import { connect, databaseUrl } from '../src/db/database'
import { commands } from '../src/db/schema'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { FreezeRefused, frozenCombatIn } from '../src/shared/frozenCombat'
import { frozenCombatBytes } from '../src/shared/frozenCombatBudget'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Measure only, for #2845's gate: of every army a battle in the database fielded, how many hold more than 30 units (the
 * freeze's cap), and how long the freeze takes, and how large it is, for the largest at or under it. Prints counts and
 * timings only, never a name, ID or stat.
 *
 *   DATABASE_URL=… node --max-old-space-size=12288 --import tsx scripts/measureFieldingFreeze.ts <current catalogue>
 */
const [directory] = process.argv.slice(2)
if (!directory) throw new Error('Usage: measureFieldingFreeze.ts <current catalogue>')
const root = path.resolve(directory)
const snapshot = loadSnapshot(root)
const editions = catalogueEditionLoaders(
  root,
  () => snapshot.catalogue,
  () => snapshot.rules,
)
const database = connect(databaseUrl())
const rows = await database.select({ body: commands.body }).from(commands)
await database.$client.end({ timeout: 5 })

type Army = { catalogueId: string; detachmentIds: string[]; picks: NonNullable<ReturnType<typeof fieldedPicks>> }
const armies: Army[] = []
const seen = new Set<string>()
for (const { body } of rows) {
  const parsed = commandSchema.safeParse(JSON.parse(body))
  if (!parsed.success || parsed.data.kind !== 'attach-roster' || !parsed.data.roster.built) continue
  const picks = fieldedPicks(parsed.data.roster.built)
  if (!picks?.length) continue
  const built = parsed.data.roster.built
  const roster = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
  const key = JSON.stringify([roster.catalogueId, roster.detachmentIds, roster.picks])
  if (seen.has(key)) continue
  seen.add(key)
  armies.push({ catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: roster.picks ?? [] })
}
const over = armies.filter((army) => army.picks.length > 30).length
console.log(`${armies.length} distinct fielded armies; ${over} over 30 units`)

// The largest at or under the cap, by units, frozen as fielding freezes it: once cold and once warm, without the deadline
// so the time is the freeze's own, then with it, as fielding runs it.
const largest = armies.filter((army) => army.picks.length <= 30).toSorted((one, other) => other.picks.length - one.picks.length)[0]
if (largest) {
  const catalogue = editions.catalogueFor(largest.catalogueId)
  const rules = editions.rulesFor(largest.catalogueId)
  if (!catalogue) throw new Error('The largest army’s rules version is not in this catalogue')
  const timed = (budgetMs: number) => {
    const started = performance.now()
    try {
      const bytes = frozenCombatBytes(frozenCombatIn(catalogue, rules, largest, undefined, budgetMs))
      return `${Math.round(performance.now() - started)} ms, ${Math.round(bytes / 1024)} KB`
    } catch (error) {
      if (!(error instanceof FreezeRefused)) throw error
      return `refused after ${Math.round(performance.now() - started)} ms: ${error.message}`
    }
  }
  console.log(`largest at or under 30: ${largest.picks.length} units`)
  console.log(`freeze, cold, no deadline: ${timed(Infinity)}`)
  console.log(`freeze, warm, no deadline: ${timed(Infinity)}`)
  console.log(`freeze, warm, as fielding runs it: ${timed(1_000)}`)
}

import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { keptTables, listCopyQuery, seatedTables, writeListCopy } from './lib/productionListCopy'
import { overProductionSsh } from './productionCopy'

/**
 * Keeps a private copy of every list players hold, gzipped, for local reports such as `scripts/listVerdicts.ts`, read in one
 * read-only snapshot of production's database (`writeListCopy` gives its format).
 *
 *   pnpm exec tsx scripts/fetchProductionCopy.ts [file]                   reads production over SSH
 *   pnpm exec tsx scripts/fetchProductionCopy.ts --tables                 prints the tables it reads, one per line
 *   pnpm exec tsx scripts/fetchProductionCopy.ts --query                  prints the query, for a local psql
 *   pnpm exec tsx scripts/fetchProductionCopy.ts [file] --rows <file>     writes the copy from that psql's output
 *
 * The last three read a restored backup instead, as CI does: `psql -qAt -v ON_ERROR_STOP=1` runs the query.
 * They leave out who sits where in each battle, which only `scripts/savedBattlefields.ts` reads.
 */
const { values, positionals } = parseArgs({
  options: { tables: { type: 'boolean', default: false }, query: { type: 'boolean', default: false }, rows: { type: 'string' } },
  allowPositionals: true,
})
if (values.tables) {
  console.log(keptTables().join('\n'))
} else if (values.query) {
  console.log(listCopyQuery())
} else {
  const file = path.resolve(positionals[0] ?? 'data-dev/production-lists.ndjson.gz')
  await mkdir(path.dirname(file), { recursive: true })
  if (values.rows) {
    await writeListCopy(path.resolve(values.rows), file)
  } else {
    const rows = `${file}.rows`
    try {
      await overProductionSsh('query', listCopyQuery(seatedTables()), rows)
      await writeListCopy(rows, file, seatedTables())
    } finally {
      await rm(rows, { force: true })
    }
  }
  console.log(file)
}

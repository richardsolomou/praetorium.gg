import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { keptTables, listCopyQuery, seatedTables, writeListCopy } from './lib/productionListCopy'
import { overProductionSsh } from './productionCopy'

/**
 * Keeps a private copy of every list players hold, in one read-only snapshot. `--rows` reads a restored backup's `psql -qAt -v
 * ON_ERROR_STOP=1` output instead of SSH, and leaves out who sits where in each battle.
 *
 *   pnpm exec tsx scripts/fetchProductionCopy.ts [file] [--rows <psql output>]
 *   pnpm exec tsx scripts/fetchProductionCopy.ts --tables | --query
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

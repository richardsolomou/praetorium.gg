import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { stageListhammerSnapshot } from '../src/server/listhammerLists'
import { refreshWinningLists } from '../src/server/winningLists'
import { winningListsObjects } from '../src/server/winningListsR2'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { publish: { type: 'boolean' }, listhammer: { type: 'string' } },
})
const [directory] = positionals
if (!directory || positionals.length !== 1) {
  throw new Error('usage: tsx scripts/refreshWinningLists.ts <directory> [--publish] [--listhammer <snapshot.json>]')
}
const { publish, listhammer } = values
const objects = publish ? winningListsObjects(process.env) : null
if (publish && !objects) throw new Error('R2 catalogue publish credentials are required with --publish')
if (objects && listhammer) await stageListhammerSnapshot(await readFile(listhammer, 'utf8'), objects)
else await refreshWinningLists(directory, objects, { publish, listhammer })

import { parseArgs } from 'node:util'
import { refreshWinningLists } from '../src/server/winningLists'
import { winningListsObjects } from '../src/server/winningListsR2'

const { positionals, values } = parseArgs({ allowPositionals: true, options: { publish: { type: 'boolean' } } })
const [directory] = positionals
if (!directory || positionals.length !== 1) throw new Error('usage: tsx scripts/refreshWinningLists.ts <directory> [--publish]')
const { publish } = values
const objects = publish ? winningListsObjects(process.env) : null
if (publish && !objects) throw new Error('R2 catalogue publish credentials are required with --publish')
await refreshWinningLists(directory, objects, { publish })

import { refreshWinningLists } from '../src/server/winningLists'
import { winningListsObjects } from '../src/server/winningListsR2'

const directory = process.argv[2]
if (!directory) throw new Error('usage: tsx scripts/refreshWinningLists.ts <directory> [--publish]')

const publish = process.argv.includes('--publish')
const objects = publish ? winningListsObjects(process.env) : null
if (publish && !objects) throw new Error('R2 catalogue publish credentials are required with --publish')
await refreshWinningLists(directory, objects, { publish })

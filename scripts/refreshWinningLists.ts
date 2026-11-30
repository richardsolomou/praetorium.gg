import { refreshWinningLists } from '../src/server/winningLists'
import { winningListsObjects } from '../src/server/winningListsR2'

const directory = process.argv[2]
if (!directory) throw new Error('usage: tsx scripts/refreshWinningLists.ts <directory> [--publish]')

const publish = process.argv.includes('--publish')
await refreshWinningLists(directory, publish ? winningListsObjects(process.env) : null)

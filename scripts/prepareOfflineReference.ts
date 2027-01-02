/** `tsx scripts/prepareOfflineReference.ts <directory>`, which scripts/lib/offlineAppPlugin.ts runs beside the client build. */
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { checkoutReferenceKey } from './lib/checkoutReferenceKey'
import { prepareReferenceBundle } from './lib/offlineReferenceCache'

const [outDir] = process.argv.slice(2)
if (!outDir) throw new Error('usage: prepareOfflineReference.ts <directory>')
const directory = catalogueDataDirectory()
const result = await prepareReferenceBundle(outDir, await checkoutReferenceKey(directory), directory)
console.log(`Prepared the offline reference (${result})`)

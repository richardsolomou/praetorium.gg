import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { terrainLosses } from './lib/terrainLosses'

// The guard on a VS Data pin that merges with no reviewer: the catalogue snapshot (`catalogue.yml`) publishes nothing,
// and the browser-test build (`ci-browser-build.yml`) fails, when the release lost terrain.
const release = readVsDataRelease(catalogueDataDirectory())
if (!release) throw new Error('the catalogue holds no VS Data release for the current rules')
const layouts = release.terrain.filter((record) => record.kind === 'terrain-layout').length
console.log(`${release.release}: ${layouts} terrain layouts, ${release.terrain.length - layouts} deployment maps`)
const losses = terrainLosses(release)
if (losses.length) throw new Error(`VS Data's terrain lost what players see:\n${losses.join('\n')}`)
console.log('every battlefield is drawn with its pieces, kit letters, objectives and distances')

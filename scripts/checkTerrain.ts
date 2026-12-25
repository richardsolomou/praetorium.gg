import { readVsDataRelease } from '../src/server/vsDataSummaries'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { terrainLosses } from './lib/terrainLosses'

// A VS Data pin can merge with no reviewer, so a release that lost terrain fails the snapshot and the browser-test build here.
const release = readVsDataRelease(catalogueDataDirectory())
if (!release) throw new Error('the catalogue holds no VS Data release for the current rules')
const layouts = release.terrain.filter((record) => record.kind === 'terrain-layout').length
console.log(`${release.release}: ${layouts} terrain layouts, ${release.terrain.length - layouts} deployment maps`)
const losses = terrainLosses(release)
if (losses.length) throw new Error(`VS Data's terrain lost what players see:\n${losses.join('\n')}`)
console.log('every battlefield is drawn with its pieces, kit letters, objectives and distances')

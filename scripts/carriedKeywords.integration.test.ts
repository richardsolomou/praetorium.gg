import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { carriedKeywords } from './lib/carriedKeywords'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ridgerunners = '977e-7c17-5a03-746b'
const flareLauncherChoice = 'bfdb-c720-69da-5c28/71c2-cc66-9aac-181e/0ad0-c4f8-a31a-5d1b/a7f4-4c5-4b37-e659'
const spotter = 'b0bc-98a3-dc3b-7c1b'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the keywords a catalogue pick’s wargear gives', () => {
  let loaded: LoadedCatalogue
  let catalogueId: string

  beforeAll(() => {
    loaded = sharedSnapshot(directory).catalogue
    catalogueId = loaded.factions.find((faction) => loaded.index.datasheets.get(faction.id)?.has(ridgerunners))!.id
  })

  it('gives Achilles Ridgerunners carrying a Flare launcher Smoke', () => {
    expect(carriedKeywords(loaded, catalogueId, { entryId: ridgerunners })).toContain('Smoke')
  })

  it('gives Achilles Ridgerunners with a Spotter in place of the Flare launcher no Smoke', () => {
    expect(carriedKeywords(loaded, catalogueId, { entryId: ridgerunners, choices: { [flareLauncherChoice]: spotter } })).not.toContain(
      'Smoke',
    )
  })
})

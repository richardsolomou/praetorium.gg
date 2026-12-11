import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { carriedKeywords } from '../lib/carriedKeywords'
import { sharedSnapshot } from '../lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const flareLauncherChoice = 'bfdb-c720-69da-5c28/71c2-cc66-9aac-181e/0ad0-c4f8-a31a-5d1b/a7f4-4c5-4b37-e659'
const spotter = 'b0bc-98a3-dc3b-7c1b'
const markerDroneChoice = '0dfb-40d0-1060-9b65/c7f0-6f76-8309-df6/c91a-02aa-961b-821c/e7d2-2b67-4d89-2ae6'
const markerDrone = '40f2-977d-aec0-f31d'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the keywords a catalogue pick’s wargear gives', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    loaded = sharedSnapshot(directory).catalogue
  })

  // The catalogue pick of the datasheet the builder fields as a VS Data unit.
  const carriedBy = (unit: string, choices?: Pick<RosterPick, 'choices' | 'spreads'>) => {
    const entryId = Object.entries(loaded.vsRoster!.units).find(([, id]) => id === unit)![0]
    const catalogueId = loaded.factions.find((faction) => loaded.index.datasheets.get(faction.id)?.has(entryId))!.id
    return carriedKeywords(loaded, catalogueId, { entryId, ...choices })
  }

  it('gives Achilles Ridgerunners carrying a Flare launcher Smoke', () => {
    expect(carriedBy('genestealer-cults.achilles-ridgerunners')).toContain('Smoke')
  })

  it('gives Achilles Ridgerunners with a Spotter in place of the Flare launcher no Smoke', () => {
    expect(carriedBy('genestealer-cults.achilles-ridgerunners', { choices: { [flareLauncherChoice]: spotter } })).not.toContain('Smoke')
  })

  it('takes no keyword from a weapon’s categories, as Hellblasters’ plasma incinerators’ Plasma', () => {
    expect(carriedBy('space-marines.hellblaster-squad')).not.toContain('Plasma')
  })

  it('takes no keyword from the Warlord selection an Epic Hero carries', () => {
    expect(carriedBy('space-marines.roboute-guilliman')).not.toContain('Warlord')
  })

  it('gives Broadside Battlesuits with a Marker Drone Markerlight', () => {
    expect(carriedBy('tau-empire.broadside-battlesuits', { spreads: { [markerDroneChoice]: { [markerDrone]: 1 } } })).toContain(
      'Markerlight',
    )
  })

  it('takes no keyword from a daemon’s mark, as the Furies’ default Khorne', () => {
    expect(carriedBy('chaos-daemons.furies')).toEqual([])
  })
})

import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Selection } from '../src/core/evaluate'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { buildPick } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const aeldari = '34a5-8c7e-f468-82d1'
const wraithknight = '9049-3d27-e0d4-924b'
const leftArm = 'cf1d-2009-4d08-c00a/1603-a55a-1b30-74f4'
const heavyWraithcannon = '45fe-f9a6-a991-a2d1'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a saved pick read through its translation', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    ;({ catalogue: loaded } = loadSnapshot(directory))
  })

  it('arms its tree with its own choices, so a Wraithknight that swapped its scattershield keeps none', () => {
    const vs = {
      models: {},
      options: { 'aeldari.wraithknight.wraithknight-scattershield': { 'aeldari.wraithknight.heavy-wraithcannon': 1 } },
    }
    const built = buildPick(
      loaded,
      { entryId: wraithknight, choices: { [leftArm]: heavyWraithcannon }, vs },
      { catalogueId: aeldari, detachmentIds: [] },
      {},
      'priced',
    )
    const names = (selection: Selection): string[] => [
      loaded.index.definitions.get(selection.id)?.name ?? '',
      ...(selection.selections ?? []).flatMap(names),
    ]
    expect(names(built!.selection!)).not.toContain('Scattershield')
  })
})

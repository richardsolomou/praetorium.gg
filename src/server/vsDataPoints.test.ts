import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CatalogueIndex } from '../core/catalogue'
import { vsPointsIn } from './vsDataPoints'

let root: string
const index = { definitions: new Map() } as unknown as CatalogueIndex
const construction = (release: string) => ({
  release,
  rulesVersion: { edition: '11th', update: release },
  unavailable: [],
  definitions: {},
  points: [],
})

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-points-'))
  fs.copyFileSync(path.resolve('catalogue/composition.json'), path.join(root, 'composition.json'))
  fs.mkdirSync(path.join(root, 'summaries'))
  for (const id of ['mfm-1-6', 'marine-main', 'legacy-rosters']) {
    fs.writeFileSync(path.join(root, 'summaries', `${id}.construction.json`), JSON.stringify(construction(id)))
    fs.mkdirSync(path.join(root, 'editions', id), { recursive: true })
  }
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

it('prices an earlier rules version from its own release', () => {
  expect(vsPointsIn(path.join(root, 'editions', 'marine-main'), index, 'marine-main')).not.toBeNull()
})

describe('a rules version VS Data folded into another’s release', () => {
  const detachment = 'adeptus-custodes.aquilan-shield'
  beforeEach(() => {
    fs.mkdirSync(path.join(root, 'editions', 'custodes-11e'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'summaries', 'mfm-1-6.construction.json'),
      JSON.stringify({
        ...construction('mfm-1-6'),
        definitions: { detachment: { [detachment]: { name: 'Aquilan Shield', data: { formatVersion: 2, faction: 'adeptus-custodes' } } } },
        points: [
          { id: 'mfm-1-6', factions: [{ id: 'adeptus-custodes', detachments: [{ id: detachment, dp: 1, enhancements: [] }], units: [] }] },
        ],
      }),
    )
  })
  const folded = () => vsPointsIn(path.join(root, 'editions', 'custodes-11e'), index, 'custodes-11e')

  it('prices its Detachments from that release', () => {
    expect(folded()?.detachments['pc-a9d7919f28ff8531bbfa48e0']?.dp).toBe(1)
  })

  it('keeps its own unit prices', () => {
    expect(folded()?.units).toEqual({})
  })
})

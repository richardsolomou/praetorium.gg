import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vsCurrentIn, vsPointsIn } from './vsDataPoints'

let root: string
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
  expect(vsPointsIn(path.join(root, 'editions', 'marine-main'), () => undefined, 'marine-main')).not.toBeNull()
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
  const folded = () => vsPointsIn(path.join(root, 'editions', 'custodes-11e'), () => undefined, 'custodes-11e')

  it('prices its Detachments from that release', () => {
    expect(folded()?.detachments['pc-a9d7919f28ff8531bbfa48e0']?.dp).toBe(1)
  })

  it('keeps its own unit prices', () => {
    expect(folded()?.units).toEqual({})
  })
})

describe('the current rules version read by VS Data IDs', () => {
  // A Crucible datasheet the frozen maps file under the Grey Knights book.
  const champion = 'grey-knights.champion-of-titan'
  beforeEach(() => {
    fs.writeFileSync(
      path.join(root, 'summaries', 'mfm-1-6.construction.json'),
      JSON.stringify({
        ...construction('mfm-1-6'),
        definitions: {
          faction: { 'grey-knights': { name: 'Grey Knights', data: { formatVersion: 2 } } },
          unit: {
            [champion]: { name: 'Champion of Titan', data: { formatVersion: 2, faction: 'grey-knights', keywords: [], sizes: [1] } },
          },
        },
      }),
    )
  })

  it("reads the base release's construction file with no catalogue", () => {
    const current = vsCurrentIn(root)
    expect([current?.rulesVersion, current?.release, current?.definitions.get('unit', champion)?.name]).toEqual([
      'mfm-1-6',
      'mfm-1-6',
      'Champion of Titan',
    ])
  })

  it('reads a saved datasheet and book through the frozen maps', () => {
    const current = vsCurrentIn(root)
    expect([current?.saved.unit('50c4-3e83-fe54-97c4', 'afeb-5494-5df4-8892'), current?.saved.faction('50c4-3e83-fe54-97c4')]).toEqual([
      champion,
      'grey-knights',
    ])
  })

  it('reads nothing from a snapshot with no current release', () => {
    fs.rmSync(path.join(root, 'summaries', 'mfm-1-6.construction.json'))
    expect(vsCurrentIn(root)).toBeNull()
  })
})

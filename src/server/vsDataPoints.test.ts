import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { baseRulesVersionIn, isCurrentRulesVersion, loadedEditionIn, vsCurrentIn, vsPointsIn } from './vsDataPoints'

let root: string
const construction = (release: string) => ({
  release,
  rulesVersion: { edition: '11th', update: release },
  unavailable: [],
  definitions: {},
  points: [],
})
const retired = (id: string) => ({
  edition: { id, name: id, status: 'retired', default: false, catalogueIds: ['book'], releases: [{ at: 1, status: 'retired' }] },
  sources: {},
  overlays: [],
})

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-points-'))
  const composition = JSON.parse(fs.readFileSync(path.resolve('catalogue/composition.json'), 'utf8'))
  composition.editions.push(retired('earlier'), { ...retired('codex'), summaries: 'mfm-1-7' })
  fs.writeFileSync(path.join(root, 'composition.json'), JSON.stringify(composition))
  fs.mkdirSync(path.join(root, 'summaries'))
  for (const id of ['mfm-1-7', 'earlier']) {
    fs.writeFileSync(path.join(root, 'summaries', `${id}.construction.json`), JSON.stringify(construction(id)))
    fs.mkdirSync(path.join(root, 'editions', id), { recursive: true })
  }
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

it.each([
  ['data build 995', 995],
  ['data build 995, rules site release 1.7', undefined],
])('reads the app build of prices whose source is %j as %j', (revision, appBuild) => {
  fs.writeFileSync(
    path.join(root, 'summaries', 'mfm-1-7.construction.json'),
    JSON.stringify({ ...construction('mfm-1-7'), points: [{ id: 'mfm-1-7', factions: [], source: { revision } }] }),
  )
  expect(vsPointsIn(root, () => undefined)?.appBuild).toBe(appBuild)
})

it('prices an earlier rules version from its own release', () => {
  expect(vsPointsIn(path.join(root, 'editions', 'earlier'), () => undefined, 'earlier')).not.toBeNull()
})

describe('a rules version VS Data folded into another’s release', () => {
  const detachment = 'adeptus-custodes.aquilan-shield'
  beforeEach(() => {
    fs.mkdirSync(path.join(root, 'editions', 'codex'), { recursive: true })
    fs.writeFileSync(
      path.join(root, 'summaries', 'mfm-1-7.construction.json'),
      JSON.stringify({
        ...construction('mfm-1-7'),
        definitions: { detachment: { [detachment]: { name: 'Aquilan Shield', data: { formatVersion: 2, faction: 'adeptus-custodes' } } } },
        points: [
          { id: 'mfm-1-7', factions: [{ id: 'adeptus-custodes', detachments: [{ id: detachment, dp: 1, enhancements: [] }], units: [] }] },
        ],
      }),
    )
  })
  const folded = () => vsPointsIn(path.join(root, 'editions', 'codex'), () => undefined, 'codex')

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
      path.join(root, 'summaries', 'mfm-1-7.construction.json'),
      JSON.stringify({
        ...construction('mfm-1-7'),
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
      'mfm-1-7',
      'mfm-1-7',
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

  it("reads an Enhancement option the frozen map files under two Detachments as each one's record", () => {
    const current = vsCurrentIn(root)
    expect([
      current?.saved.enhancement('aeldari.corsair-coterie', '8a73-4f00-0bb8-9298'),
      current?.saved.enhancement('drukhari.reapers-wager', '8a73-4f00-0bb8-9298'),
    ]).toEqual(['aeldari.corsair-coterie.archraider', 'drukhari.reapers-wager.archraider'])
  })

  it('reads nothing from a snapshot with no current release', () => {
    fs.rmSync(path.join(root, 'summaries', 'mfm-1-7.construction.json'))
    expect(vsCurrentIn(root)).toBeNull()
  })
})

it('takes the base rules version as current whether a list names it or not, and no earlier one', () => {
  const named = (id: string) => ({ id, name: id, status: 'released' as const })
  expect([
    isCurrentRulesVersion(root),
    isCurrentRulesVersion(root, named('mfm-1-7')),
    isCurrentRulesVersion(root, named('earlier')),
  ]).toEqual([true, true, false])
})

// A catalogue on plain book IDs is named for the base rules version they read as, not for the source its points came from.
it('names a plain catalogue for the base rules version and a named one for its own', () => {
  const own = { ...retired('earlier').edition, status: 'retired' as const, releases: [{ at: 1, status: 'retired' as const }] }
  expect([baseRulesVersionIn(root), loadedEditionIn(root), loadedEditionIn(root, own)]).toEqual([
    'mfm-1-7',
    { servedEdition: { id: 'mfm-1-7', name: 'MFM 1.7' } },
    { edition: own },
  ])
})

describe('a base rules version still in preview', () => {
  beforeEach(() => {
    const file = path.join(root, 'composition.json')
    const composition = JSON.parse(fs.readFileSync(file, 'utf8'))
    // A schema-valid preview: never the default, its release history ending in preview.
    for (const entry of composition.editions)
      if (entry.base) Object.assign(entry.edition, { status: 'preview', default: false, releases: [{ at: 1, status: 'preview' }] })
    fs.writeFileSync(file, JSON.stringify(composition))
  })

  it('is no current rules version, named or not, and gives no read model', () => {
    expect([isCurrentRulesVersion(root), isCurrentRulesVersion(root, { id: 'mfm-1-7' }), vsCurrentIn(root)]).toEqual([false, false, null])
  })
})

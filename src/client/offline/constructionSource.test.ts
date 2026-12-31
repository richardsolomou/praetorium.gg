import { expect, it } from 'vitest'
import { buildConstruction, constructionSource, loadConstructionData, retiredFromDownload } from './constructionSource'
import { downloadedRoster } from '../../contracts/offlineReference'
import { packRuntimeData } from '../../contracts/runtimeData'
import { shareRuntimeData } from '../../contracts/sharedRuntimeData'
import type { VsRecordFacts } from '../../core/textFacts'
import { offlineRoster } from './offlineRoster.fixtures'
import { TREELESS_FILES } from '../../contracts/offlineReference'
import { textFactsOfVsData } from '../../shared/vsDataEffects'
import { vsArmyRules } from '../../shared/detachmentRecords'
import { record } from '../../core/vsRecord.fixtures'

const catalogue = {
  version: 2,
  revision: 'base',
  files: [...TREELESS_FILES],
  vsRoster: packRuntimeData(offlineRoster()),
  editions: [],
}
const rules = { revision: 'base', rules: {} }
const reading = (parts: Record<string, unknown>) => async (asset: string) => structuredClone(parts[asset])

it('reads VS Data from its own part', async () => {
  const vsPoints = { from: 'its own part' } as never
  const data = await loadConstructionData(
    { catalogue: '/catalogue', rules: '/rules', vs: '/vs', editions: {} },
    undefined,
    reading({ '/catalogue': catalogue, '/rules': rules, '/vs': { vsPoints } }),
  )
  expect(data.vsPoints).toEqual(vsPoints)
})

it('reads VS Data from the catalogue part of a download published before it had its own', async () => {
  const vsPoints = { from: 'the catalogue part' } as never
  const data = await loadConstructionData(
    { catalogue: '/catalogue', rules: '/rules', editions: {} },
    undefined,
    reading({ '/catalogue': { ...catalogue, vsPoints }, '/rules': rules }),
  )
  expect(data.vsPoints).toEqual(vsPoints)
})

it('reads the frozen import names from their own part', async () => {
  const importEntryNames = { from: 'their own part' } as never
  const data = await loadConstructionData(
    { catalogue: '/catalogue', rules: '/rules', importNames: '/names', editions: {} },
    undefined,
    reading({ '/catalogue': catalogue, '/rules': rules, '/names': { importEntryNames } }),
  )
  expect(data.importEntryNames).toEqual(importEntryNames)
})

it('reads the rest of a download whose import names part cannot be read', async () => {
  const data = await loadConstructionData(
    { catalogue: '/catalogue', rules: '/rules', importNames: '/names', editions: {} },
    undefined,
    async (asset) => {
      if (asset === '/names') throw new Error('not stored')
      return structuredClone({ '/catalogue': catalogue, '/rules': rules }[asset])
    },
  )
  expect(data.rules).toEqual(rules.rules)
})

it('reads the VS Data of a download published before it named its rules version as the base rules version', () => {
  const vsRoster = { books: {}, detachments: {}, units: {}, enhancements: {}, attachments: {} }
  const source = { ...catalogue, rules: {}, vsRoster } as never
  const edition = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' }
  const data = { ...catalogue, rules: {}, vsRoster, editions: [{ base: true, version: 1, revision: 'base', edition }] } as never
  expect(buildConstruction(source, data).catalogue.vsRoster?.rulesVersion).toBe('mfm-1-6')
})

it('reads VS Data record facts alike from a download holding each distinct facts once and from one saved before', () => {
  const facts: VsRecordFacts = {
    'ability:a': { combat: null, linkedWeapon: true },
    'ability:b': { combat: null, linkedWeapon: true },
    'core-ability:c': { combat: null },
  }
  const earlierFacts: VsRecordFacts = { ...facts, 'ability:d': { combat: null } }
  const roster = (held: VsRecordFacts) => ({
    books: {},
    detachments: {},
    units: {},
    enhancements: {},
    attachments: {},
    facts: held,
  })
  const base = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' }
  const earlier = { id: 'mfm-1-5', name: 'MFM 1.5', status: 'released' }
  // The current rules version's facts, and an earlier one's, which a pick saved there reads from its part as the download
  // shares it against the current rules version's.
  const read = (format: (held: ReturnType<typeof roster>) => unknown) => {
    const current = packRuntimeData(format(roster(facts)))
    const saved = { ...catalogue, rules: {}, vsRoster: current }
    const data = {
      ...saved,
      shared: true,
      editions: [
        { ...saved, edition: earlier, vsRoster: shareRuntimeData(packRuntimeData(format(roster(earlierFacts))), current) },
        { base: true, version: 1, revision: 'base', edition: base },
      ],
    }
    const built = buildConstruction(saved as never, data as never).catalogue
    // A list on the current rules version's own book ID reads that pick too.
    const own = buildConstruction(constructionSource(data as never, `${base.id}~sm`)!, data as never).catalogue
    return [built.vsRoster?.facts, built.vsRosterIn?.('mfm-1-5')?.facts, own.vsRosterIn?.('mfm-1-5')?.facts]
  }
  expect(JSON.stringify(packRuntimeData(downloadedRoster(roster(facts)))).match(/linkedWeapon/g)).toHaveLength(1)
  expect([read(downloadedRoster), read((held) => held)]).toEqual([
    [facts, earlierFacts, earlierFacts],
    [facts, earlierFacts, earlierFacts],
  ])
})

it('reads a battle army on a rules version the download no longer carries as retired', () => {
  const edition = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' }
  const data = { ...catalogue, rules: {}, editions: [{ base: true, version: 1, revision: 'base', edition }] } as never
  expect(retiredFromDownload(data, 'legacy-rosters~sm')).toBe(true)
})

it.each([downloadedRoster, (roster: ReturnType<typeof offlineRoster> & { facts: VsRecordFacts }) => roster])(
  'restores War Cry’s parent when reading an older offline download',
  (format) => {
    const key = 'ability:orks.war-cry'
    const warCry = textFactsOfVsData({ reminder: { timings: [{ at: 'phase-start', phase: 'command', turn: 'any' }] } })
    const read = (release: string, partOf?: string) => {
      const base = offlineRoster()
      const roster = { ...base, construction: { ...base.construction, release }, facts: { [key]: { ...warCry, partOf } } }
      const { catalogue: restored } = buildConstruction({ ...catalogue, version: 2, rules: {}, vsRoster: packRuntimeData(format(roster)) })
      return restored.vsRoster?.facts?.[key]?.partOf
    }
    expect(read('1.12.0')).toBe('orks.waaagh')
    expect(read('1.12.0', 'orks.other-parent')).toBe('orks.other-parent')
    expect(read('1.13.0')).toBeUndefined()
  },
)

it('keeps Walker on both Knight books in an older offline download', () => {
  const roster = offlineRoster()
  const walker = 'shared.super-heavy-walker'
  const old = {
    ...roster,
    books: { imperial: 'imperial-knights', chaos: 'chaos-knights' },
    construction: {
      ...roster.construction,
      release: '0.1.19',
      definitions: {
        ...roster.construction.definitions,
        faction: {
          'imperial-knights': record('Imperial Knights', { armyRules: ['imperial-knights.code-chivalric'] }),
          'chaos-knights': record('Chaos Knights', { armyRules: [walker] }),
        },
      },
    },
  }
  const { catalogue: restored } = buildConstruction({ ...catalogue, version: 2, rules: {}, vsRoster: packRuntimeData(old) })
  expect(vsArmyRules(restored, 'imperial').map(({ id }) => id)).toEqual(['imperial-knights.code-chivalric', walker])
  expect(vsArmyRules(restored, 'chaos').map(({ id }) => id)).toEqual([walker])
})

it.each([
  ['without VS Data', 'mfm-1-7', undefined],
  ['whose base is in preview without VS Data', 'mfm-1-7', undefined, 'preview'],
  ['whose VS Data predates its construction', 'mfm-1-7', { rulesVersion: 'mfm-1-7' }],
  [
    'whose VS Data predates its exact-copy marks',
    'mfm-1-7',
    { rulesVersion: 'mfm-1-7', construction: { definitions: { unit: { u: { name: 'U', data: {} } } } } },
  ],
  ['saved for a rules version this release no longer builds', 'mfm-1-6', { rulesVersion: 'mfm-1-6', construction: {} }],
])('refuses a download %s, so the service answers its reads', async (_, base, vsRoster, status = 'released') => {
  const edition = { id: base, name: base, status, catalogueIds: ['cat'], releases: [{ at: 1, status }] }
  const download = { ...catalogue, vsRoster: undefined, editions: [{ base: true, version: 1, revision: 'base', edition }] }
  await expect(
    loadConstructionData(
      { catalogue: '/catalogue', rules: '/rules', vs: '/vs', editions: {} },
      undefined,
      reading({ '/catalogue': download, '/rules': rules, '/vs': vsRoster ? { vsRoster } : {} }),
    ),
  ).rejects.toThrow('The saved construction data predates the current rules')
})

it('reads a download whose VS Data carries the construction of a rules version this release builds', async () => {
  const edition = { id: 'mfm-1-7', name: 'MFM 1.7', status: 'released', catalogueIds: ['cat'], releases: [{ at: 1, status: 'released' }] }
  const download = { ...catalogue, vsRoster: undefined, editions: [{ base: true, version: 1, revision: 'base', edition }] }
  const vsRoster = { rulesVersion: 'mfm-1-7', construction: { definitions: { unit: { u: { name: 'U', data: { exact: true } } } } } }
  const data = await loadConstructionData(
    { catalogue: '/catalogue', rules: '/rules', vs: '/vs', editions: {} },
    undefined,
    reading({ '/catalogue': download, '/rules': rules, '/vs': { vsRoster } }),
  )
  expect(data.vsRoster).toEqual(vsRoster)
})

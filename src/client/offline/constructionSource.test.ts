import { expect, it } from 'vitest'
import { buildConstruction, loadConstructionData, retiredFromDownload } from './constructionSource'
import { downloadedRoster } from '../../contracts/offlineReference'
import { packRuntimeData } from '../../contracts/runtimeData'
import type { VsRecordFacts } from '../../core/textFacts'

const catalogue = { version: 1, revision: 'base', files: [], datacards: {}, mfm: null, editions: [] }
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
  const vsRoster = { books: {}, detachments: {}, units: {}, enhancements: {}, attachments: {}, attachmentHosts: [] }
  const files = [{ gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }]
  const source = { ...catalogue, files, rules: {}, vsRoster } as never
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
  const vsRoster = { books: {}, detachments: {}, units: {}, enhancements: {}, attachments: {}, attachmentHosts: [], facts }
  const files = [{ gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }]
  const base = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' }
  const earlier = { id: 'mfm-1-5', name: 'MFM 1.5', status: 'released' }
  // The current rules version's facts, and an earlier one's a pick saved there reads.
  const read = (roster: unknown) => {
    const saved = { ...catalogue, files, rules: {}, vsRoster: packRuntimeData(roster) }
    const data = {
      ...saved,
      editions: [
        { ...saved, edition: earlier },
        { base: true, version: 1, revision: 'base', edition: base },
      ],
    }
    const built = buildConstruction(saved as never, data as never).catalogue
    return [built.vsRoster?.facts, built.vsRosterIn?.('mfm-1-5')?.facts]
  }
  expect(JSON.stringify(packRuntimeData(downloadedRoster(vsRoster))).match(/linkedWeapon/g)).toHaveLength(1)
  expect([read(downloadedRoster(vsRoster)), read(vsRoster)]).toEqual([
    [facts, facts],
    [facts, facts],
  ])
})

it('reads a battle army on a rules version the download no longer carries as retired', () => {
  const edition = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'released' }
  const data = { ...catalogue, rules: {}, editions: [{ base: true, version: 1, revision: 'base', edition }] } as never
  expect(retiredFromDownload(data, 'legacy-rosters~sm')).toBe(true)
})

import { expect, it } from 'vitest'
import { datasheetMatchup, decodeSimulatorState, encodeSimulatorState } from '../contracts/simulatorState'
import { currentMatchup, servedFactionIds } from './preferenceIds'

const spaceMarines = 'e0af-67df-9d63-8fb7'
const served = servedFactionIds([
  { id: `mfm-1-7~${spaceMarines}`, isDefault: true, edition: { status: 'released' } },
  { id: `mfm-1-6~${spaceMarines}`, isDefault: false, edition: { status: 'retired' } },
  { id: `mfm-1-8~${spaceMarines}`, isDefault: false, edition: { status: 'preview' } },
])

it('serves a favourite saved on an earlier default rules version under the ID the faction index advertises', () => {
  expect(served(`mfm-1-6~${spaceMarines}`)).toBe(`mfm-1-7~${spaceMarines}`)
  expect(served(spaceMarines)).toBe(`mfm-1-7~${spaceMarines}`)
  expect(served(`mfm-1-7~${spaceMarines}`)).toBe(`mfm-1-7~${spaceMarines}`)
})

it('keeps a favourite or pairing saved on a preview rules version on that version', () => {
  expect(served(`mfm-1-8~${spaceMarines}`)).toBe(`mfm-1-8~${spaceMarines}`)
  const preview = datasheetMatchup(`mfm-1-8~${spaceMarines}`, 'entry', 'attacker')
  expect(currentMatchup(preview, served)).toBe(preview)
  const earlier = currentMatchup(datasheetMatchup(`mfm-1-6~${spaceMarines}`, 'entry', 'attacker'), served)
  expect(decodeSimulatorState(earlier)?.sides[0]?.catalogueId).toBe(`mfm-1-7~${spaceMarines}`)
})

it('serves the units attacking beside the first under the advertised ID too', () => {
  const side = (version: string) => decodeSimulatorState(datasheetMatchup(`${version}~${spaceMarines}`, 'entry', 'attacker'))!.sides[0]!
  const shared = (version: string) =>
    encodeSimulatorState({ v: 1, sides: [side('mfm-1-7'), null], swapped: false, others: [{ side: side(version), phases: 'both' }] })
  expect(decodeSimulatorState(currentMatchup(shared('mfm-1-6'), served))?.others?.[0]?.side.catalogueId).toBe(`mfm-1-7~${spaceMarines}`)
  expect(currentMatchup(shared('mfm-1-7'), served)).toBe(shared('mfm-1-7'))
})

import { describe, expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsAttachmentView, vsDecidesUnitHost } from './vsAttachmentView'
import { vsCurrentOf } from './vsCurrent'
import { vsRosterData } from './vsDataLegality'

const record = (name: string, data: Record<string, unknown>) => ({ name, data })
const unit = (name: string, keywords: string[] = []) => record(name, { faction: 'test', keywords, sizes: [1] })
const construction = {
  release: 'test',
  rulesVersion: { edition: '11th', update: 'MFM 1.6' },
  unavailable: ['test.retired'],
  points: [],
  definitions: {
    unit: {
      'test.lord': unit('Lord'),
      'test.chosen': unit('Chosen', ['INFANTRY']),
      'test.terminators': unit('Terminators', ['INFANTRY', 'TERMINATOR']),
      'test.veterans': unit('Veterans'),
      'test.raiders': unit('Raiders', ['INFANTRY']),
      'test.priest': unit('Priest'),
      'test.drones': unit('Drones'),
      'test.judiciar': unit('Judiciar'),
    },
    wargear: { 'test.lord.armour': record('Armour', {}) },
    attachment: {
      'test.lord': record('Lord', {
        unit: 'test.lord',
        leads: ['test.chosen'],
        conditional: [
          { role: 'leads', keywords: ['TERMINATOR'], when: { withWargear: ['test.lord.armour'] } },
          { role: 'leads', units: ['test.raiders'], when: { faction: 'test' } },
        ],
        withAnotherLeader: [{ units: ['test.chosen'], besideUnits: ['test.priest'] }],
      }),
      // Veterans stand in for Chosen for any Leader.
      'test.veterans': record('Veterans', { unit: 'test.veterans', insteadOf: [{ units: ['test.chosen'] }] }),
      'test.priest': record('Priest', {
        unit: 'test.priest',
        supports: ['test.chosen'],
        gaps: [{ field: 'supports', reason: 'no-target' }],
      }),
      'test.drones': record('Drones', { unit: 'test.drones', joins: [{ keywords: ['INFANTRY'] }, {}] }),
      'test.judiciar': record('Judiciar', { unit: 'test.judiciar', leads: ['test.chosen'], supports: ['test.raiders'] }),
      'test.retired': record('Retired', { unit: 'test.retired', leads: ['test.chosen'] }),
    },
  },
}
const definitions = vsDataDefinitions(construction)
const view = vsAttachmentView(definitions)

describe("a unit's attachment record by VS Data IDs", () => {
  it('names its hosts and the bodyguards that stand in for them', () => {
    expect([view('test.lord')?.role, view('test.lord')?.hosts]).toEqual(['leads', ['test.chosen', 'test.veterans']])
  })

  it('keeps a conditional entry with the units its keywords take and its condition, the wargear included', () => {
    expect(view('test.lord')?.conditional).toEqual([
      { role: 'leads', keywords: ['TERMINATOR'], when: { withWargear: ['test.lord.armour'] }, units: ['test.terminators'] },
      { role: 'leads', units: ['test.raiders'], when: { faction: 'test' } },
    ])
  })

  it('names who it leads beside another leader', () => {
    expect(view('test.lord')?.besideAnother).toEqual([{ units: ['test.chosen', 'test.veterans'], besideUnits: ['test.priest'] }])
  })

  it('names the units a joiner joins by keyword, and one that joins any', () => {
    expect(view('test.drones')?.joins).toEqual([
      { units: ['test.chosen', 'test.terminators', 'test.raiders'], keywords: ['INFANTRY'] },
      { units: [], anyHost: true },
    ])
  })

  it('marks a record that does not list every host, and one that both leads and supports', () => {
    expect([view('test.lord')?.complete, view('test.priest')?.complete, view('test.judiciar')?.bothRoles]).toEqual([true, false, true])
  })

  it('reads no record for a unit the rules version does not have', () => {
    expect([view('test.retired'), view('test.chosen')]).toEqual([undefined, undefined])
  })
})

describe('whether VS Data decides a host by VS Data IDs', () => {
  it('admits a host its record names in some roster and refuses a fielded one it does not', () => {
    expect([
      vsDecidesUnitHost(definitions, 'test.lord', 'test.chosen'),
      vsDecidesUnitHost(definitions, 'test.lord', 'test.veterans'),
      vsDecidesUnitHost(definitions, 'test.lord', 'test.terminators'),
      vsDecidesUnitHost(definitions, 'test.lord', 'test.drones'),
    ]).toEqual([true, true, true, false])
  })

  it('leaves a host to the catalogue where the record does not list every host, or the joiner has none', () => {
    expect([
      vsDecidesUnitHost(definitions, 'test.priest', 'test.raiders'),
      vsDecidesUnitHost(definitions, 'test.chosen', 'test.lord'),
    ]).toEqual([undefined, undefined])
  })

  it('leaves every host to the catalogue for a record that names none', () => {
    // The Veterans' record only says they stand in for Chosen, so who they join stays the catalogue's.
    expect([
      vsDecidesUnitHost(definitions, 'test.veterans', 'test.lord'),
      vsDecidesUnitHost(definitions, 'test.veterans', 'test.chosen'),
    ]).toEqual([undefined, undefined])
  })

  it('leaves every host to the catalogue for a record that both leads and supports', () => {
    // An attachment takes one role in an army, which the record doesn't say, so it vetoes none of the catalogue's hosts.
    expect([
      vsDecidesUnitHost(definitions, 'test.judiciar', 'test.chosen'),
      vsDecidesUnitHost(definitions, 'test.judiciar', 'test.raiders'),
      vsDecidesUnitHost(definitions, 'test.judiciar', 'test.terminators'),
    ]).toEqual([undefined, undefined, undefined])
  })

  it('admits any host for a joiner that joins any', () => {
    expect(vsDecidesUnitHost(definitions, 'test.drones', 'test.lord')).toBe(true)
  })
})

it("reads a unit's attachment from the current rules version's read model", () => {
  const current = vsCurrentOf(
    vsRosterData(construction, { books: {}, detachments: {}, units: {}, enhancements: {} }, null, () => undefined),
    'mfm-1-6',
  )
  expect(current.attachment('test.lord')?.hosts).toEqual(['test.chosen', 'test.veterans'])
})

import { describe, expect, it } from 'vitest'
import type { Roster } from './battle'
import { sealedEventRosterBundle, sealedRosterText, SEALED_COPIES_NOTICE } from './sealedEventRosterBundle'

const roster: Roster = {
  name: 'Iron Tide',
  text: '',
  built: {
    catalogueId: 'space-marines',
    edition: { id: 'codex-2026', name: 'Codex 2026', status: 'released' },
    revision: 'r',
    limit: 2_000,
    detachment: 'Gladius Task Force',
    detachments: [{ name: 'Gladius Task Force', points: 2 }],
    disposition: 'recon',
    units: [
      {
        key: 'u0',
        name: 'Captain',
        points: 80,
        models: 1,
        group: 'character',
        warlord: true,
        attachedTo: 'u1',
        joined: [{ label: 'Leading', name: 'Intercessor Squad' }],
        wargear: [{ name: 'Master-crafted bolt rifle', count: 1 }],
        enhancements: ['Artificer Armour'],
      },
      { key: 'u1', name: 'Intercessor Squad', points: 160, models: 10, group: 'battleline', wargear: [{ name: 'Bolt rifle', count: 9 }] },
      { key: 'u2', name: 'Redemptor Dreadnought', points: 210, models: 1, group: 'vehicle' },
    ],
  },
}
const dispositionName = (id: string) => (id === 'recon' ? 'Reconnaissance' : undefined)
const bundle = (rosters: Parameters<typeof sealedEventRosterBundle>[0]['rosters']) =>
  sealedEventRosterBundle({
    event: 'Autumn Open',
    capturedAt: new Date('2026-10-26T12:00:00Z'),
    rosters,
    dispositionName,
    version: '1.0.0',
  })

describe('sealedEvent roster bundle', () => {
  it('says later edits to saved rosters are not included', () => {
    expect(bundle([]).split('\n').slice(0, 3)).toContain(SEALED_COPIES_NOTICE)
  })

  it('copies one sealed list as standalone readable text, with no bundle heading', () => {
    expect(sealedRosterText(roster, 'Space Marines', dispositionName, '1.0.0')).toBe(
      [
        'Iron Tide (450 Points)',
        '',
        'Space Marines',
        'Gladius Task Force (2 Detachment Points)',
        'Force Disposition: Reconnaissance',
        'Strike Force (2,000 Points)',
        '',
        'CHARACTERS',
        '',
        'Captain (80 Points)',
        '    • Leading: Intercessor Squad',
        '    • Warlord',
        '    • 1x Master-crafted bolt rifle',
        '    • Enhancement: Artificer Armour',
        '    • Models: 1',
        '    • Roster entry: 1',
        '    • Attached to entry: 2',
        '',
        'BATTLELINE',
        '',
        'Intercessor Squad (160 Points)',
        '    • 9x Bolt rifle',
        '    • Models: 10',
        '    • Roster entry: 2',
        '',
        'OTHER DATASHEETS',
        '',
        'Redemptor Dreadnought (210 Points)',
        '    • Models: 1',
        '    • Roster entry: 3',
        '',
        'Exported with Praetorium.gg v1.0.0',
        '',
        'Codex: Codex 2026',
        'Ruleset: space-marines',
        '',
      ].join('\n'),
    )
  })
})

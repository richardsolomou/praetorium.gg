import { describe, expect, it } from 'vitest'
import type { Roster } from './battle'
import { sealedEventRosterBundle, sealedRosterText, SEALED_COPIES_NOTICE } from './sealedEventRosterBundle'

const roster: Roster = {
  name: 'Iron Tide',
  text: '',
  built: {
    catalogueId: 'army',
    revision: 'r',
    limit: 2_000,
    detachment: 'Spearhead',
    disposition: null,
    units: [{ key: 'u0', name: 'Captain', points: 80, models: 1, warlord: true }],
  },
}
const bundle = (rosters: Parameters<typeof sealedEventRosterBundle>[0]['rosters']) =>
  sealedEventRosterBundle({
    event: 'Autumn Open',
    capturedAt: new Date('2026-10-26T12:00:00Z'),
    rosters,
    dispositionName: (id) => id,
    version: '1.0.0',
  })

describe('sealedEvent roster bundle', () => {
  it('says later edits to saved rosters are not included', () => {
    expect(bundle([]).split('\n').slice(0, 3)).toContain(SEALED_COPIES_NOTICE)
  })

  it('copies one list as the bundle writes it, without the bundle’s headings', () => {
    const single = sealedRosterText(roster, 'Space Marines', (id) => id, '1.0.0')
    expect(bundle([{ player: 'Ada', roster, faction: 'Space Marines' }])).toContain(`===== Ada =====\n\n${single.trimEnd()}`)
    expect(single).toContain('Captain')
    expect(single).not.toMatch(/=====|Autumn Open|Captured/)
  })
})

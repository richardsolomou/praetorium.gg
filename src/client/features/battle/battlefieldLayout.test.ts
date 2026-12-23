import { describe, expect, it } from 'vitest'
import type { TerrainLayout } from '../../../contracts/terrain'
import { battleMatchupIds, battlefieldLayout } from './battlefieldLayout'

const layout: TerrainLayout = {
  id: '329d6325-40a7-4bbb-9bed-565556ff8a98',
  name: 'Take and Hold / Reconnaissance - Layout C',
  matchupId: 'take-and-hold-vs-reconnaissance',
  variant: 3,
  deploymentId: 'search-id',
  description: null,
  pieces: [],
  geometry: null,
}

describe('saved battlefield layout', () => {
  it('resolves a current ID', () => {
    expect(battlefieldLayout(layout.id, [layout])).toBe(layout)
  })

  it('resolves the older Battlemaster ID to the same matchup and variant', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', [layout])).toBe(layout)
  })

  it('resolves the app ID a battle saved before layouts took VS Data IDs', () => {
    const current = { ...layout, id: 'chapter-approved-2026-2027.take-and-hold-reconnaissance-layout-c' }
    expect(battlefieldLayout('329d6325-40a7-4bbb-9bed-565556ff8a98', [current])).toBe(current)
  })

  it.each([
    ['bm-take-vs-prio-03', 'take-and-hold-vs-priority-assets'],
    ['take-and-hold-mirror-3', 'take-and-hold-vs-take-and-hold'],
  ])('resolves the older ID %s to layout C of %s', (id, matchupId) => {
    const current = { ...layout, id: 'current', matchupId }
    expect(battlefieldLayout(id, [layout, { ...current, id: 'layout-b', variant: 2 }, current])).toBe(current)
  })

  it('accepts either matchup order', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', [{ ...layout, matchupId: 'reconnaissance-vs-take-and-hold' }])?.id).toBe(layout.id)
  })

  it.each(['bm-take-vs-recon-02', 'bm-take-vs-purge-03', 'reconnaissance-mirror-3', 'missing-layout', null])(
    'does not substitute another layout for %s',
    (id) => {
      expect(battlefieldLayout(id, [layout])).toBeNull()
    },
  )

  it('leaves an ambiguous older layout unresolved', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', [layout, { ...layout, id: 'other-pack' }])).toBeNull()
  })
})

it('reads one disposition per side in a 2v1', () => {
  const view = {
    settings: { limit: 2000, missionPackId: null },
    players: [
      { side: 0, disposition: 'take-and-hold' },
      { side: 1, disposition: 'reconnaissance' },
      { side: 1, disposition: 'reconnaissance' },
    ],
  }
  expect(battleMatchupIds(view)).toEqual(['reconnaissance-vs-take-and-hold', 'take-and-hold-vs-reconnaissance'])
})

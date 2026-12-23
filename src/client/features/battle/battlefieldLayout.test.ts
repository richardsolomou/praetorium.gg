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

const search = { id: 'search-id' }

describe('saved battlefield layout', () => {
  it('resolves a current ID', () => {
    expect(battlefieldLayout(layout.id, search, [layout])).toBe(layout)
  })

  it('resolves the older Battlemaster ID to the same matchup and variant', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', search, [layout])).toBe(layout)
  })

  it('resolves the app ID a battle saved before layouts took VS Data IDs', () => {
    const current = { ...layout, id: 'chapter-approved-2026-2027.take-and-hold-reconnaissance-layout-c' }
    expect(battlefieldLayout('329d6325-40a7-4bbb-9bed-565556ff8a98', search, [current])).toBe(current)
  })

  it('resolves an ID that says prio for Priority Assets', () => {
    const current = { ...layout, id: 'current', matchupId: 'take-and-hold-vs-priority-assets' }
    expect(battlefieldLayout('bm-take-vs-prio-03', search, [layout, current])).toBe(current)
  })

  it('accepts either matchup order', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', search, [{ ...layout, matchupId: 'reconnaissance-vs-take-and-hold' }])?.id).toBe(
      layout.id,
    )
  })

  it.each(['bm-take-vs-recon-02', 'bm-take-vs-purge-03', 'reconnaissance-mirror-3', 'missing-layout', null])(
    'does not substitute another layout for %s',
    (id) => {
      expect(battlefieldLayout(id, search, [layout])).toBeNull()
    },
  )

  it('leaves an ambiguous older layout unresolved', () => {
    expect(battlefieldLayout('bm-take-vs-recon-03', search, [layout, { ...layout, id: 'other-pack' }])).toBeNull()
  })
})

describe('a saved layout whose ID moved to another deployment', () => {
  const pack = 'chapter-approved-2026-2027'
  const mirror = (['tipping-point', 'search-and-destroy', 'dawn-of-war'] as const).map((deployment, index) => ({
    ...layout,
    id: `${pack}.take-and-hold-take-and-hold-layout-${'abc'[index]}`,
    matchupId: 'take-and-hold-vs-take-and-hold',
    variant: index + 1,
    deploymentId: `${pack}.${deployment}`,
  }))
  const other = { ...layout, id: 'other-matchup', deploymentId: `${pack}.hammer-and-anvil` }

  // Every ID here names Layout C, which was on Search and Destroy until December 2026 and is on Dawn of War since.
  it.each(['take-and-hold-mirror-3', 'c0ade67f-ba04-4e62-8892-d85f7a32a7ea', mirror[2]!.id])(
    'follows the deployment %s was saved with',
    (id) => {
      expect(battlefieldLayout(id, { id: `${pack}.search-and-destroy` }, [...mirror, other])).toBe(mirror[1])
      expect(battlefieldLayout(id, { id: `${pack}.dawn-of-war` }, [...mirror, other])).toBe(mirror[2])
    },
  )

  it('shows no layout when none or several of the matchup are on the saved deployment', () => {
    expect(battlefieldLayout(mirror[2]!.id, { id: other.deploymentId }, [...mirror, other])).toBeNull()
    expect(battlefieldLayout(mirror[2]!.id, { id: `${pack}.search-and-destroy` }, [...mirror, { ...mirror[1]!, id: 'second' }])).toBeNull()
    expect(battlefieldLayout(mirror[2]!.id, null, mirror)).toBeNull()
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

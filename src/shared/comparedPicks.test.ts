import { expect, it } from 'vitest'
import { comparedPicks } from './comparedPicks'

it('compares where a unit starts by its transport’s name or its reserves, and says nothing of one on the battlefield', () => {
  const unit = (key: number, name: string) => ({
    key,
    name,
    group: 'battleline' as const,
    points: 80,
    size: { models: 5 },
    wargear: [],
    toggles: [],
    enhancements: [],
    upgrades: [],
  })
  const picks = [
    { entryId: 'squad', embarkedIn: 3 },
    { entryId: 'squad', startsIn: 'strategic-reserves' as const },
    { entryId: 'squad', startsIn: 'deep-strike' as const },
    { entryId: 'ride' },
    { entryId: 'squad', startsIn: 'strategic-reserves' as const, redeploys: true as const },
  ]
  const units = ['Squad', 'Squad', 'Squad', 'Rhino', 'Squad'].map((name, key) => unit(key, name))
  expect(comparedPicks(picks, units, 'list')?.map(({ rides }) => rides)).toEqual([
    'Rhino',
    'Strategic Reserves',
    'Deep Strike',
    null,
    'Strategic Reserves by redeploy',
  ])
})

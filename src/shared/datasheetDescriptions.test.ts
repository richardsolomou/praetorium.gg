import { expect, it } from 'vitest'
import { grantedArmyRuleOf } from './datasheetDescriptions'
import { record, releaseOf } from '../core/vsRecord.fixtures'

const loadedWith = (faction: Record<string, ReturnType<typeof record>>) =>
  ({
    vsRoster: {
      construction: releaseOf({ faction }),
      books: { daemons: 'chaos-daemons' },
      abilities: { records: { byId: {}, bySheet: {} }, names: { 'chaos-space-marines.dark-pacts': 'Dark Pacts' } },
    },
  }) as never
const daemons = record('Chaos Daemons', { armyRules: ['chaos-daemons.shadow-of-chaos'] })
const marines = record('Chaos Space Marines', { armyRules: ['chaos-space-marines.dark-pacts'] })
const grant = { id: 'granted:disciples', name: 'Dark Pacts' }

// A book whose own army rules hold no such rule reads the one faction listing it; where two factions list one of that
// name, the grant could be either, so it names neither rather than another faction's.
it.each([
  ['the one faction listing it', { 'chaos-daemons': daemons, 'chaos-space-marines': marines }, 'chaos-space-marines.dark-pacts'],
  [
    'none where two factions list it',
    {
      'chaos-daemons': daemons,
      'chaos-space-marines': marines,
      'world-eaters': record('World Eaters', { armyRules: ['world-eaters.dark-pacts'] }),
    },
    undefined,
  ],
])('reads a granted army rule’s record as %s', (_case, faction, expected) =>
  expect(grantedArmyRuleOf(loadedWith(faction), 'daemons', grant)).toBe(expected),
)

it('uses a linked army rule even if the granted chip has a different name', () => {
  const factions = { 'chaos-daemons': daemons, 'chaos-space-marines': marines }
  expect(
    grantedArmyRuleOf(loadedWith(factions), 'daemons', {
      ...grant,
      name: 'Renamed Pacts',
      factionAbility: true,
      grantRecord: 'chaos-space-marines.dark-pacts',
    }),
  ).toBe('chaos-space-marines.dark-pacts')
})

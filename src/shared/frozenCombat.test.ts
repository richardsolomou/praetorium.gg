import { expect, it } from 'vitest'
import { preferenceBook } from '../server/combatPreferences.fixtures'
import { FreezeRefused, frozenCombatants, frozenCombatIn } from './frozenCombat'

const roster = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
}

it('freezes nothing of a list it can’t project whole', () => {
  expect(() => frozenCombatIn(preferenceBook(true), null, { ...roster, picks: [...roster.picks, { entryId: 'missing' }] })).toThrow(
    FreezeRefused,
  )
})

it('reads a unit a stored freeze holds as unavailable as no unit', () => {
  expect(frozenCombatants({ table: [], units: {}, unavailable: ['0:0'] }, [{ entryId: 'retired' }], [0], [])).toEqual([null])
})

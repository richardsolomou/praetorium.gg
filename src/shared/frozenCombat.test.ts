import { expect, it } from 'vitest'
import { preferenceBook } from '../server/combatPreferences.fixtures'
import { FreezeRefused, frozenCombatIn } from './frozenCombat'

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

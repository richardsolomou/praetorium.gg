import { expect, it } from 'vitest'
import { withArmyRuleIds } from './factionReferences'

it('names each army rule’s VS Data record, a parent faction’s among them, and none where VS Data has no rule of its name', () => {
  const records = [
    { id: 'space-wolves.saga', name: 'Sagas' },
    { id: 'space-marines.oath-of-moment', name: 'Oath of Moment' },
  ]
  expect(
    withArmyRuleIds(
      [
        { name: 'OATH OF MOMENT', description: '' },
        { name: 'Saga', description: '' },
        { name: 'Combat Doctrines', description: '' },
      ],
      records,
    ),
  ).toEqual([
    { name: 'OATH OF MOMENT', description: '', vsDataId: 'space-marines.oath-of-moment' },
    { name: 'Saga', description: '', vsDataId: 'space-wolves.saga' },
    { name: 'Combat Doctrines', description: '' },
  ])
})

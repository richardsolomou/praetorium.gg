import { expect, it } from 'vitest'
import { withVsArmyRules } from './factionReferences'

it('lists a book’s army rules as its VS Data records do, each card joined to its record, and keeps the cards no record lists', () => {
  const records = [
    { id: 'space-wolves.saga', name: 'Sagas' },
    { id: 'space-marines.oath-of-moment', name: 'Oath of Moment' },
    { id: 'space-marines.war-cry', name: 'War Cry' },
    { id: 'space-marines.librarius', name: 'Librarius' },
  ]
  expect(
    withVsArmyRules(
      [
        { name: 'OATH OF MOMENT', description: 'oath words' },
        { name: 'Saga', description: 'saga words' },
        { name: 'War Cry (Once per battle, per army)', description: 'cry words' },
        { name: 'Combat Doctrines', description: 'doctrine words' },
      ],
      records,
    ),
  ).toEqual([
    { name: 'Saga', description: 'saga words', vsDataId: 'space-wolves.saga' },
    { name: 'OATH OF MOMENT', description: 'oath words', vsDataId: 'space-marines.oath-of-moment' },
    { name: 'War Cry (Once per battle, per army)', description: 'cry words', vsDataId: 'space-marines.war-cry' },
    { name: 'Librarius', description: '', vsDataId: 'space-marines.librarius' },
    { name: 'Combat Doctrines', description: 'doctrine words' },
  ])
})

it('joins a card no record of the book lists to the shared record of its name, and adds no shared record no card names', () => {
  expect(
    withVsArmyRules(
      [
        { name: 'Synapse', description: 'synapse words' },
        { name: 'Strategic Commander', description: 'commander words' },
      ],
      [{ id: 'tyranids.synapse', name: 'Synapse' }],
      [
        { id: 'shared.strategic-commander', name: 'Strategic Commander' },
        { id: 'shared.super-heavy-walker', name: 'Super-heavy Walker' },
      ],
    ),
  ).toEqual([
    { name: 'Synapse', description: 'synapse words', vsDataId: 'tyranids.synapse' },
    { name: 'Strategic Commander', description: 'commander words', vsDataId: 'shared.strategic-commander' },
  ])
})

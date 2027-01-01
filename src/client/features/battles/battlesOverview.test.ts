import { expect, it } from 'vitest'
import { mayEndPractice, type Battle } from './battle'
import { opensOverview, parseBattlesSearch } from './battleSearch'
import { draftNeeds } from './DraftList'

const seat = (id: string, automated = false) => ({ id, name: id, image: null, colour: null, automated })
const battle = (fields: Partial<Battle>) => fields as Battle

it('opens whole lists for every address that names one or filters it', () => {
  const opens = (search: Record<string, unknown>) => opensOverview(parseBattlesSearch(search))
  expect(opens({})).toBe(true)
  for (const search of [{ view: 'mine' }, { view: 'public' }, { status: 'finished' }, { q: 'orks' }, { order: 'oldest' }])
    expect(opens(search)).toBe(false)
})

it('names what a draft waits for', () => {
  const draft = (armies: (string | null)[], sides: number[]) =>
    draftNeeds(battle({ armies, sides, playerIds: ['me', 'them', 'ally'].slice(0, sides.length) }), 'me')
  expect(draft([null, null], [0, 1])).toBe('Needs your army')
  expect(draft(['Orks'], [0])).toBe('Needs an opponent')
  expect(draft(['Orks', null], [0, 1])).toBe('Needs their army')
  expect(draft(['Orks', 'Necrons'], [0, 1])).toBe('Needs another player')
})

it('ends only a practice battle under way, and only for its player', () => {
  const practice = { status: 'playing', playerIds: ['me', 'practice'], playerDetails: [seat('me'), seat('practice', true)] } as const
  const may = (fields: Partial<Battle>, viewer = 'me') => mayEndPractice(battle({ ...practice, ...fields } as Partial<Battle>), viewer)
  expect(may({})).toBe(true)
  expect(may({}, 'somebody')).toBe(false)
  expect(may({ status: 'setup' })).toBe(false)
  expect(may({ playerDetails: [seat('me'), seat('them')] })).toBe(false)
})

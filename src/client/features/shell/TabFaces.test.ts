import { expect, it } from 'vitest'
import { lastPlayedFirst } from './TabFaces'

it('puts a friend last played before the loaded battles ahead of one never played', () => {
  const friends = ['alice', 'bob', 'carol', 'dave'].map((id) => ({ id }))
  const loaded = [{ playerIds: ['me', 'alice'], lastActivity: 300 }]
  const latest = new Map([
    ['alice', 300],
    ['carol', 100],
    ['dave', 200],
  ])
  expect(lastPlayedFirst(friends, loaded, latest).map(({ id }) => id)).toEqual(['alice', 'dave', 'carol', 'bob'])
})

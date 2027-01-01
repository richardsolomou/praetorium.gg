import { expect, it } from 'vitest'
import type { Side } from '../../../sides'
import { placesNext } from './deploySteps'

const side = (index: number, [placed, waiting]: [number, number]) =>
  ({
    index,
    armies: [
      {
        playerId: `p${index}`,
        units: Array.from({ length: placed + waiting }, (_, at) => ({
          key: `u${at}`,
          name: 'Unit',
          formation: 'battlefield',
          ...(at < placed ? { placed: true } : {}),
        })),
      },
    ],
  }) as unknown as Side

// `p0` attacks, so side 1 defends; each side is its units placed and still to place.
const TURNS: { what: string; attacker: [number, number]; defender: [number, number]; next: number | undefined }[] = [
  { what: 'the defender first', attacker: [0, 2], defender: [0, 2], next: 1 },
  { what: 'the attacker once the defender has one down', attacker: [0, 2], defender: [1, 1], next: 0 },
  { what: 'the defender again once they are level', attacker: [1, 1], defender: [1, 1], next: 1 },
  { what: 'whoever has units left when the other side is done', attacker: [1, 3], defender: [3, 0], next: 0 },
  { what: 'nobody once all are down', attacker: [2, 0], defender: [2, 0], next: undefined },
]

it.each(TURNS)('has $what place next', ({ attacker, defender, next }) => {
  expect(placesNext({ attackerId: 'p0' }, [side(0, attacker), side(1, defender)])?.index).toBe(next)
})

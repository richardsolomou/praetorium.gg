import { expect, it } from 'vitest'
import { zoneDepths } from './vsDataTerrain'

const board = { width: 60, height: 44 }
const lines = (zone: [number, number][]) =>
  zoneDepths([{ points: zone.map(([x, y]) => ({ x, y })) }], board).map(({ from, to }) => [from.x, from.y, to.x, to.y])

it('measures a slanted zone where it leaves the board edge, and not along an edge it fills', () => {
  expect(
    lines([
      [30, 44],
      [0, 0],
      [0, 44],
    ]),
  ).toEqual([[0, 43, 30, 43]])
})

it('measures a stepped zone only from its corners', () => {
  expect(
    lines([
      [0, 44],
      [20, 44],
      [20, 22],
      [12, 22],
      [12, 0],
      [0, 0],
    ]),
  ).toEqual([
    [0, 1, 12, 1],
    [0, 43, 20, 43],
  ])
})

it('measures a straight side from the board edge to where the zone curves', () => {
  expect(
    lines([
      [21, 22],
      [0, 22],
      [0, 44],
      [30, 44],
      [30, 31],
      [26.5, 30.29],
      [22.53, 27.03],
      [21.18, 23.81],
    ]),
  ).toEqual([
    [0, 43, 30, 43],
    [1, 44, 1, 22],
    [0, 22, 21, 22],
    [30, 44, 30, 31],
  ])
})

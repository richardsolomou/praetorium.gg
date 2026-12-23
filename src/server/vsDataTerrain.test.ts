import { describe, expect, it } from 'vitest'
import { vsDataGeometry, type VsDataLayout, zoneDepths } from './vsDataTerrain'
import { area, layoutRecord } from './vsDataTerrain.fixtures'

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

describe('the distances worked out for a piece its card does not measure', () => {
  const distances = (footprint: Partial<VsDataLayout['areas'][number]['footprint']>) => {
    const piece = area('area-1', { x: 0, y: 0 })
    const record = layoutRecord([{ ...piece, footprint: { ...piece.footprint, ...footprint } }])
    return vsDataGeometry(record).areas[0]!.measurements.map(({ from, to }) => [from.x, from.y, to.x, to.y])
  }

  it('measures from the corner nearest its board edges', () => {
    expect(distances({ at: { x: 40, y: 30 } })).toEqual([
      [60, 33, 45, 33],
      [45, 44, 45, 33],
    ])
  })

  it('measures from a further corner when only that one sits on the inch grid', () => {
    // The outline is 5″ wide and the footprint 4.8″, as a traced outline runs a little past its corners.
    expect(distances({ at: { x: 10.2, y: 10 }, width: 4.8 })).toEqual([
      [0, 10, 15, 10],
      [15, 0, 15, 10],
    ])
  })

  it('pins a tilted piece with a second corner', () => {
    expect(distances({ at: { x: 10, y: 10 }, rotation: 30 })).toEqual([
      [0, 10, 10, 10],
      [10, 0, 10, 10],
      [12.83, 0, 12.83, 15],
    ])
  })

  it('ends on the whole or quarter inch a traced corner sits beside', () => {
    expect(distances({ at: { x: 9.94, y: 10.26 } })).toEqual([
      [0, 10.25, 10, 10.25],
      [10, 0, 10, 10.25],
    ])
  })

  it('leaves out a distance off the inch grid', () => {
    expect(distances({ at: { x: 9.7, y: 10 } })).toEqual([[9.7, 0, 9.7, 10]])
  })

  it('measures from the one corner known when the footprint has no size', () => {
    expect(distances({ at: { x: 10, y: 10 }, width: undefined, height: undefined })).toEqual([
      [0, 10, 10, 10],
      [10, 0, 10, 10],
    ])
  })
})

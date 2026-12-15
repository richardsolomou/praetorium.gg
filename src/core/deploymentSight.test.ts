import { describe, expect, it } from 'vitest'
import { type Point, deploymentSight } from './deploymentSight'

const board = { width: 20, height: 10 }

const square = (left: number, top: number, right: number, bottom: number): Point[] => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
]

/** One ruin in the middle of the board, 4″ square. */
const ruin = square(8, 3, 12, 7)

/** Whether any of the returned polygons holds the point (even-odd). */
function seen(polygons: Point[][], { x, y }: Point) {
  return polygons.some((polygon) => {
    let within = false
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
      const a = polygon[index]!
      const b = polygon[previous]!
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) within = !within
    }
    return within
  })
}

function sees(areas: Point[][][], centre: Point, target: Point, radius = 0, walls: Point[][] = []) {
  return seen(deploymentSight({ board, areas, walls, viewer: { centre, radius: { x: radius, y: radius } } }), target)
}

describe('deploymentSight', () => {
  it('sees into a ruin but not past it', () => {
    const viewer = { x: 2, y: 5 }
    expect(sees([[ruin]], viewer, { x: 10, y: 5 })).toBe(true)
    expect(sees([[ruin]], viewer, { x: 15, y: 5 })).toBe(false)
    expect(sees([[ruin]], viewer, { x: 15, y: 9.5 })).toBe(true)
  })

  it('sees out of the ruin the viewer stands in, on every side', () => {
    const viewer = { x: 10, y: 5 }
    for (const target of [
      { x: 2, y: 5 },
      { x: 18, y: 5 },
      { x: 10, y: 1 },
      { x: 10, y: 9 },
    ])
      expect(sees([[ruin]], viewer, target)).toBe(true)
  })

  it.each([
    { centre: { x: 7.9, y: 5 }, where: 'just outside the edge', sees: false },
    { centre: { x: 8, y: 5 }, where: 'exactly on the edge', sees: true },
    { centre: { x: 8.1, y: 5 }, where: 'just inside the edge', sees: true },
  ])('sees through the ruin from a centre $where: $sees', ({ centre, sees: expected }) => {
    expect(sees([[ruin]], centre, { x: 15, y: 5 })).toBe(expected)
  })

  it('sees past a ruin that any part of its base stands on, though its centre is outside it', () => {
    expect(sees([[ruin]], { x: 7.5, y: 5 }, { x: 15, y: 5 }, 0.75)).toBe(true)
    expect(sees([[ruin]], { x: 7.2, y: 5 }, { x: 15, y: 5 }, 0.75)).toBe(false)
  })

  it('sees past a ruin an oval base stands on along either axis, and not one it stops short of', () => {
    const ovalSees = (centre: Point, target: Point) =>
      seen(deploymentSight({ board, areas: [[ruin]], viewer: { centre, radius: { x: 1.2, y: 0.7 } } }), target)
    // Off the left edge, across the long axis, then off the top edge, across the short one.
    expect(ovalSees({ x: 7, y: 5 }, { x: 15, y: 5 })).toBe(true)
    expect(ovalSees({ x: 6.7, y: 5 }, { x: 15, y: 5 })).toBe(false)
    expect(ovalSees({ x: 10, y: 2.5 }, { x: 10, y: 9.5 })).toBe(true)
    expect(ovalSees({ x: 10, y: 2.2 }, { x: 10, y: 9.5 })).toBe(false)
  })

  it('blocks with the footprints of one area as one', () => {
    const halves = [square(8, 3, 10, 7), square(10, 3, 12, 7)]
    expect(sees([halves], { x: 2, y: 5 }, { x: 11, y: 5 })).toBe(true)
    expect(sees([halves], { x: 2, y: 5 }, { x: 15, y: 5 })).toBe(false)
    expect(sees([[halves[0]!], [halves[1]!]], { x: 2, y: 5 }, { x: 11, y: 5 })).toBe(false)
  })

  it('stops where overlapping footprints of one area cross', () => {
    const overlapping = [[square(8, 3, 12, 7), square(10, 1, 14, 5)]]
    expect(sees(overlapping, { x: 2, y: 4 }, { x: 12.2, y: 5.02 })).toBe(false)
  })

  it('blocks with a footprint whose outline repeats its first point', () => {
    expect(sees([[[...ruin, ruin[0]!]]], { x: 2, y: 5 }, { x: 15, y: 5 })).toBe(false)
  })

  it('sees from any part of the base, past a ruin that hides the ground from its centre', () => {
    const corner = [[square(8, 0, 12, 5)]]
    const target = { x: 15, y: 5.5 }
    expect(sees(corner, { x: 5, y: 4 }, target)).toBe(false)
    expect(sees(corner, { x: 5, y: 4 }, target, 1)).toBe(true)
  })

  it('passes a ray that only grazes a footprint edge or corner', () => {
    expect(sees([[ruin]], { x: 2, y: 3 }, { x: 15, y: 3 })).toBe(true)
    expect(sees([[ruin]], { x: 4, y: 7 }, { x: 10, y: 1 })).toBe(true)
  })

  describe('dense walls', () => {
    /** An L of dense wall inside the ruin, along its top-right corner, with the ruin's other two sides open. */
    const wall = [
      { x: 9, y: 4 },
      { x: 11, y: 4 },
      { x: 11, y: 6 },
    ]

    it('stop the sight of a model standing in their own ruin', () => {
      const viewer = { x: 9.5, y: 5 }
      expect(sees([[ruin]], viewer, { x: 15, y: 5 }, 0.3)).toBe(true)
      expect(sees([[ruin]], viewer, { x: 15, y: 5 }, 0.3, [wall])).toBe(false)
      expect(sees([[ruin]], viewer, { x: 10, y: 1 }, 0.3, [wall])).toBe(false)
      expect(sees([[ruin]], viewer, { x: 2, y: 5 }, 0.3, [wall])).toBe(true)
    })

    it('stop sight going into a ruin, and let it on past their open end', () => {
      expect(sees([[ruin]], { x: 15, y: 5 }, { x: 10, y: 5 }, 0, [wall])).toBe(false)
      expect(sees([[ruin]], { x: 15, y: 5 }, { x: 11.5, y: 5 }, 0, [wall])).toBe(true)
      expect(sees([[ruin]], { x: 15, y: 6.5 }, { x: 10, y: 6.5 }, 0, [wall])).toBe(true)
    })
  })
})

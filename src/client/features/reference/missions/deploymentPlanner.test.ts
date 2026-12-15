import { describe, expect, it } from 'vitest'
import type { Point } from '../../../../contracts/terrain'
import type { BaseNeed } from '../../rosters/builder/baseNeeds'
import { autoPlace, baseOfKey, boardShift, plannedBases, type PlannedBase } from './deploymentPlanner'

const need = (count: number | null, ...sizes: BaseNeed['sizes']): BaseNeed => ({ count, sizes, who: null })
const keys = (bases: PlannedBase[] | null) => bases?.map((base) => base.key) ?? null

describe('plannedBases', () => {
  it('lays out every model row by row, each on its own row’s base', () => {
    const rows = [need(4, { diameter: 25 }), need(1, { length: 60, width: 35.5 })]
    expect(keys(plannedBases(rows, 5))).toEqual(['r25', 'r25', 'r25', 'r25', 'o60x35.5'])
  })

  it('stands a hull, unique or either-size row on stand-ins and keeps the other rows’ bases', () => {
    const rows = [need(1, 'hull'), need(2, { diameter: 40 }), need(1, { diameter: 50 }, { diameter: 60 })]
    expect(keys(plannedBases(rows, 4))).toEqual(['stand-in', 'r40', 'r40', 'stand-in'])
  })

  it('stands the whole unit on stand-ins where a row leaves its count open', () => {
    const rows = [need(null, { diameter: 25 }), need(null, { diameter: 28.5 })]
    expect(keys(plannedBases(rows, 3))).toEqual(['stand-in', 'stand-in', 'stand-in'])
    expect(keys(plannedBases(null, 2))).toEqual(['stand-in', 'stand-in'])
  })

  it('can’t place a unit whose bases and model count are both unknown', () => {
    expect(plannedBases(null, 0)).toBeNull()
    expect(plannedBases([need(null, { diameter: 32 })], Number.NaN)).toBeNull()
  })
})

describe('autoPlace', () => {
  const round = (mm: number): PlannedBase => ({ key: `r${mm}`, width: mm / 25.4, depth: mm / 25.4, standIn: false })
  const oval = (width: number, depth: number): PlannedBase => ({
    key: `o${width}x${depth}`,
    width: width / 25.4,
    depth: depth / 25.4,
    standIn: false,
  })
  type Box = { minX: number; minY: number; maxX: number; maxY: number }
  const inBoxes = (point: Point, boxes: Box[]) =>
    boxes.some(
      (box) => point.x >= box.minX - 1e-6 && point.x <= box.maxX + 1e-6 && point.y >= box.minY - 1e-6 && point.y <= box.maxY + 1e-6,
    )
  /** Whether a base's whole rim lies in a zone made of these boxes. */
  const wholly = (at: Point, base: PlannedBase, boxes: Box[]) =>
    Array.from({ length: 72 }, (_, step) => (step / 72) * Math.PI * 2).every((angle) =>
      inBoxes({ x: at.x + (Math.cos(angle) * base.width) / 2, y: at.y + (Math.sin(angle) * base.depth) / 2 }, boxes),
    )

  it('puts every model wholly in an L-shaped zone whose middle lies outside it', () => {
    // The zone's bounding box is centred on (10, 10), in the notch the L leaves out.
    const zone = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 6 },
      { x: 6, y: 6 },
      { x: 6, y: 20 },
      { x: 0, y: 20 },
    ]
    const boxes = [
      { minX: 0, minY: 0, maxX: 20, maxY: 6 },
      { minX: 0, minY: 0, maxX: 6, maxY: 20 },
    ]
    const bases = Array.from({ length: 10 }, () => round(32))
    const spots = autoPlace(bases, zone, [])
    expect(spots).toHaveLength(10)
    spots.forEach((at, index) => expect(wholly(at, bases[index]!, boxes)).toBe(true))
  })

  it('finds room beside a unit already down, with ovals that only fit the zone lengthways', () => {
    // A strip 1.5″ deep holds a 35.5mm-deep oval but not its 60mm length turned across.
    const zone = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 1.5 },
      { x: 0, y: 1.5 },
    ]
    const boxes = [{ minX: 0, minY: 0, maxX: 30, maxY: 1.5 }]
    const down = { at: { x: 15, y: 0.75 }, base: round(60) }
    const bases = Array.from({ length: 3 }, () => oval(60, 35.5))
    const spots = autoPlace(bases, zone, [down])
    spots.forEach((at, index) => {
      expect(wholly(at, bases[index]!, boxes)).toBe(true)
      expect(Math.hypot(at.x - down.at.x, at.y - down.at.y)).toBeGreaterThan(down.base.width / 2 + bases[index]!.width / 2)
    })
  })
  it('keeps a unit off a ruin in the zone’s middle where there is room beside it', () => {
    const zone = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 8 },
      { x: 0, y: 8 },
    ]
    const ruin = [
      { x: 11, y: 0 },
      { x: 19, y: 0 },
      { x: 19, y: 8 },
      { x: 11, y: 8 },
    ]
    const bases = Array.from({ length: 5 }, () => round(32))
    const spots = autoPlace(bases, zone, [], [ruin])
    spots.forEach((at, index) => {
      expect(wholly(at, bases[index]!, [{ minX: 0, minY: 0, maxX: 30, maxY: 8 }])).toBe(true)
      expect(at.x < 11 - bases[index]!.width / 2 + 1e-6 || at.x > 19 + bases[index]!.width / 2 - 1e-6).toBe(true)
    })
  })
})

describe('baseOfKey', () => {
  it('reads a stored key back to the base it was saved from, so a reloading unit keeps its room', () => {
    for (const base of plannedBases([need(1, { diameter: 32 }), need(1, { length: 60, width: 35.5 }), need(1, 'hull')], 3)!)
      expect(baseOfKey(base.key)).toEqual(base)
  })
})

describe('boardShift', () => {
  it('stops a unit dragged against the board edge in formation', () => {
    const models = [
      { x: 1, y: 10 },
      { x: 2, y: 10 },
      { x: 3, y: 10 },
    ]
    expect(boardShift(models, { x: -5, y: 2 }, { width: 60, height: 44 })).toEqual({ x: -1, y: 2 })
    expect(boardShift(models, { x: 0, y: 40 }, { width: 60, height: 44 })).toEqual({ x: 0, y: 34 })
  })
})

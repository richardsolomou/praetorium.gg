import { describe, expect, it } from 'vitest'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import { deploymentSight, type SightInput } from '../../../../core/deploymentSight'
import type { BaseNeed } from '../../rosters/builder/baseNeeds'
import {
  autoPlace,
  baseOfKey,
  besideUnit,
  boardShift,
  clashes,
  measure,
  outOfCoherency,
  plannedBases,
  type PlannedBase,
  rangeOutline,
  sightAreas,
} from './deploymentPlanModel'
import { pointInPolygon } from './terrainGeometry'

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

it('stands a model that joins a unit beside it, clear of every base and on the board', () => {
  const base = baseOfKey('r25.4')
  const board = { width: 60, height: 44 }
  const unit = [{ at: { x: 59.5, y: 0.5 }, base }]
  // Another unit takes the room to its left.
  const other = { at: { x: 58.3, y: 0.5 }, base }
  const at = besideUnit(unit, base, [...unit, other], board)
  for (const { at: taken } of [...unit, other]) expect(Math.hypot(taken.x - at.x, taken.y - at.y)).toBeGreaterThanOrEqual(1)
  expect(at.x <= board.width && at.y >= 0).toBe(true)
  expect(outOfCoherency([...unit, { at, base }].map((model, index) => ({ ...model, key: String(index) })))).toEqual([])
})

describe('outOfCoherency', () => {
  // 25.4mm is an inch, so a base's edge is half an inch from its middle.
  const line = (base: string, ...spots: number[]) =>
    spots.map((x, index) => ({ key: String(index), at: { x, y: 0 }, base: baseOfKey(base) }))

  it('measures 2" and 9" between the edges of the bases', () => {
    expect(outOfCoherency(line('r25.4', 0, 3, 6, 9, 10))).toEqual([])
    expect(outOfCoherency(line('r25.4', 0, 3.1))).toEqual(['0', '1'])
    // The two ends are too far apart, while those between reach both.
    expect(outOfCoherency(line('r25.4', 0, 2, 4, 6, 8, 10.1))).toEqual(['0', '5'])
  })

  it('measures an oval base by the edge that faces the other', () => {
    // 4" wide and 2" deep: side by side the long way their edges are 2" apart at 6", and across at 4".
    const ovals = (x: number, y: number) =>
      [
        { x: 0, y: 0 },
        { x, y },
      ].map((at, index) => ({ key: String(index), at, base: baseOfKey('o101.6x50.8') }))
    expect(outOfCoherency(ovals(6, 0))).toEqual([])
    expect(outOfCoherency(ovals(0, 4))).toEqual([])
    expect(outOfCoherency(ovals(0, 4.1))).toEqual(['0', '1'])
  })

  it('never marks a model on its own', () => {
    expect(outOfCoherency(line('r32', 0))).toEqual([])
  })
})

describe('measure', () => {
  const inch = baseOfKey('r25.4')
  const bases = [
    { at: { x: 10, y: 10 }, base: inch },
    { at: { x: 20, y: 10 }, base: baseOfKey('o101.6x50.8') },
  ]

  it('goes from edge to edge between two bases, wherever on them it is held', () => {
    const { from, to, length } = measure({ x: 9.8, y: 10.3 }, { x: 21, y: 9.5 }, bases, 0.3)
    // Half an inch of the first and two of the second lie within the ten between their middles.
    expect(length).toBeCloseTo(7.5, 3)
    expect([from.x, to.x]).toEqual([expect.closeTo(10.5, 3), expect.closeTo(18, 3)])
  })

  it('holds the base that was pressed, though the middle of one beside it is nearer', () => {
    const beside = [...bases, { at: { x: 22.7, y: 10 }, base: inch }]
    expect(measure({ x: 21.95, y: 10 }, { x: 20, y: 30 }, beside, 0.8).from).toEqual({
      x: expect.closeTo(20, 1),
      y: expect.closeTo(11, 2),
    })
    // Between the two, the nearer edge.
    expect(measure({ x: 22.15, y: 10 }, { x: 40, y: 10 }, beside, 0.8).from.x).toBeCloseTo(23.2, 2)
  })

  it('reads round bases exactly at every angle, touching ones included', () => {
    for (const [one, two] of [
      ['r25.4', 'r25.4'],
      ['r100', 'r25'],
      ['r160', 'r25'],
    ] as const)
      for (const gap of [0, 0.1, 6])
        for (let turn = 0; turn < 360; turn += 7) {
          const [near, far] = [baseOfKey(one), baseOfKey(two)]
          const away = near.width / 2 + far.width / 2 + gap
          const to = { x: away * Math.cos((turn / 180) * Math.PI), y: away * Math.sin((turn / 180) * Math.PI) }
          const pair = [
            { at: { x: 0, y: 0 }, base: near },
            { at: to, base: far },
          ]
          expect(measure({ x: 0, y: 0 }, to, pair, 0).length).toBeCloseTo(gap, 9)
        }
  })

  it('ends on the edge of each oval, no farther apart than it says', () => {
    const oval = baseOfKey('o101.6x50.8')
    for (let turn = 0; turn < 360; turn += 15) {
      const to = { x: 5 * Math.cos((turn / 180) * Math.PI), y: 5 * Math.sin((turn / 180) * Math.PI) }
      const line = measure(
        { x: 0, y: 0 },
        to,
        [
          { at: { x: 0, y: 0 }, base: oval },
          { at: to, base: oval },
        ],
        0,
      )
      expect(Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y)).toBeCloseTo(line.length, 6)
      expect((line.from.x / 2) ** 2 + line.from.y ** 2).toBeCloseTo(1, 9)
      expect(((line.to.x - to.x) / 2) ** 2 + (line.to.y - to.y) ** 2).toBeCloseTo(1, 9)
    }
  })

  it('reads nothing between two bases that overlap', () => {
    const over = [bases[0]!, { at: { x: 10.7, y: 10 }, base: inch }]
    expect(measure({ x: 9.8, y: 10 }, { x: 11, y: 10 }, over, 0.3).length).toBeCloseTo(0, 4)
    const within = [
      { at: { x: 10, y: 10 }, base: baseOfKey('r101.6') },
      { at: { x: 10.5, y: 10 }, base: inch },
    ]
    expect(measure({ x: 8.5, y: 10 }, { x: 10.5, y: 10 }, within, 0.3).length).toBe(0)
    // Where both lie under the press, the one whose middle is nearer.
    expect(measure({ x: 10.3, y: 10 }, { x: 10, y: 20 }, over, 0.3).from.y).toBeCloseTo(10.5, 2)
  })

  it('goes from the edge of a base to a point just off it', () => {
    expect(measure({ x: 10, y: 10 }, { x: 10, y: 10.7 }, bases, 0.3).length).toBeCloseTo(0.2, 3)
  })

  it('goes from the point itself away from any base, and within a single one', () => {
    expect(measure({ x: 10, y: 20 }, { x: 10, y: 10 }, bases, 0.3).length).toBeCloseTo(9.5, 3)
    expect(measure({ x: 0, y: 0 }, { x: 3, y: 4 }, bases, 0.3)).toEqual({ from: { x: 0, y: 0 }, to: { x: 3, y: 4 }, length: 5 })
    expect(measure({ x: 19, y: 10 }, { x: 21, y: 10 }, bases, 0.3).length).toBe(2)
  })
})

it('draws a range the same distance from an oval base’s edge all the way round', () => {
  const base = baseOfKey('o101.6x50.8')
  const rim = Array.from({ length: 3_600 }, (_, step) => {
    const angle = (step / 3_600) * Math.PI * 2
    return { x: 2 * Math.cos(angle), y: Math.sin(angle) }
  })
  for (const point of rangeOutline(base, 8))
    expect(Math.min(...rim.map((edge) => Math.hypot(edge.x - point.x, edge.y - point.y)))).toBeCloseTo(8, 3)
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

describe('clashes', () => {
  const inch: PlannedBase = { key: 'r25.4', width: 1, depth: 1, standIn: false }
  const oval: PlannedBase = { key: 'o60x35', width: 60 / 25.4, depth: 35 / 25.4, standIn: false }
  const marked = (models: [number, number, PlannedBase?][], walls: Parameters<typeof clashes>[1] = []) =>
    [
      ...clashes(
        models.map(([x, y, base = inch], index) => ({ key: `m${index}`, at: { x, y }, base })),
        walls,
      ),
    ].toSorted()

  it('marks bases that overlap, and lets bases stand in contact, a drag’s hair inside it included', () => {
    expect(
      marked([
        [0, 0],
        [0.9, 0],
        [5, 0],
        [6 - 1e-5, 0],
      ]),
    ).toEqual(['m0', 'm1'])
  })

  it('reads an oval as the ellipse it is drawn as: side by side in contact, or diagonally close but clear', () => {
    expect(
      marked([
        [0, 0, oval],
        [0, 35 / 25.4, oval],
      ]),
    ).toEqual([])
    expect(
      marked([
        [0, 0, oval],
        [0, 35 / 25.4 - 0.05, oval],
      ]),
    ).toEqual(['m0', 'm1'])
    // 48mm across and 24mm down: clear of each other, though a capsule round each would overlap.
    expect(
      marked([
        [0, 0, oval],
        [48 / 25.4, 24 / 25.4, oval],
      ]),
    ).toEqual([])
  })

  it('marks a base partway through a wall, and not one touching it or standing in the open beyond it', () => {
    const wall = {
      points: [
        { x: 5, y: -5 },
        { x: 5, y: 5 },
      ],
      thickness: 0.1,
    }
    expect(
      marked(
        [
          [5.3, 0],
          [4.45, 2],
          [7, -2],
          [5, 6],
        ],
        [wall],
      ),
    ).toEqual(['m0'])
  })

  it('marks a base over the square end a wall is drawn with, and not one clear of its corner', () => {
    const wall = {
      points: [
        { x: 7, y: 5 },
        { x: 9, y: 5 },
      ],
      thickness: 0.25,
    }
    const twoInch: PlannedBase = { key: 'r50.8', width: 2, depth: 2, standIn: false }
    expect(marked([[6, 5.55, twoInch]], [wall])).toEqual(['m0'])
    expect(marked([[6, 5.75, twoInch]], [wall])).toEqual([])
  })
})

describe('sightAreas', () => {
  const footprint = (id: string, group: string | null, [minX, minY, maxX, maxY]: number[]): TerrainGeometry['areas'][number] => ({
    id,
    name: id,
    points: [
      { x: minX!, y: minY! },
      { x: maxX!, y: minY! },
      { x: maxX!, y: maxY! },
      { x: minX!, y: maxY! },
    ],
    markers: [],
    objective: null,
    group,
    measurements: [],
    parts: [],
  })
  const seen = (geometry: TerrainGeometry, centre: Point) => {
    const viewer = { centre, radius: { x: 0.63, y: 0.63 } }
    return deploymentSight({ board: geometry.board, areas: sightAreas(geometry)(viewer), viewer })
  }
  const sees = (sight: Point[][], point: Point) => sight.some((polygon) => pointInPolygon(point, polygon))

  it('lets sight on through the seam of two footprints of one ruin traced a hair apart, and stops it at the ruin’s far side', () => {
    // Real layouts' footprints of one terrain area meet along edges a few thousandths of an inch apart.
    const geometry: TerrainGeometry = {
      board: { width: 60, height: 44 },
      areas: [footprint('near', 'ruin', [20, 10, 25, 20]), footprint('far', 'ruin', [25.003, 10, 30, 20])],
    }
    const sight = seen(geometry, { x: 15, y: 15 })
    expect(sees(sight, { x: 27.5, y: 15 })).toBe(true)
    expect(sees(sight, { x: 35, y: 15 })).toBe(false)
  })

  it('lets a model just outside that ruin see across its seam but never through the ruin', () => {
    const geometry: TerrainGeometry = {
      board: { width: 60, height: 44 },
      areas: [footprint('near', 'ruin', [20, 10, 25, 20]), footprint('far', 'ruin', [25.003, 10, 30, 20])],
    }
    // Bases whose rims reach the grown outlines but not the traced footprints: against the near wall, and at the seam's
    // outer end.
    const against = seen(geometry, { x: 19.34, y: 15 })
    expect(sees(against, { x: 27.5, y: 15 })).toBe(true)
    expect(sees(against, { x: 35, y: 15 })).toBe(false)
    expect(sees(seen(geometry, { x: 25.0015, y: 9.34 }), { x: 22.5, y: 25 })).toBe(false)
  })

  it('lets a base that only overlaps a ruin’s edge, its centre outside, see through that ruin', () => {
    const geometry: TerrainGeometry = { board: { width: 60, height: 44 }, areas: [footprint('ruin', null, [20, 10, 25, 20])] }
    const through = (viewer: SightInput['viewer'], target: Point) =>
      sees(deploymentSight({ board: geometry.board, areas: sightAreas(geometry)(viewer), viewer }), target)
    expect(through({ centre: { x: 19.5, y: 15 }, radius: { x: 0.63, y: 0.63 } }, { x: 35, y: 15 })).toBe(true)
    // An oval reaches the ruin along its depth only.
    expect(through({ centre: { x: 22.5, y: 20.9 }, radius: { x: 0.3, y: 1 } }, { x: 22.5, y: 5 })).toBe(true)
    expect(through({ centre: { x: 22.5, y: 21.1 }, radius: { x: 0.3, y: 1 } }, { x: 22.5, y: 5 })).toBe(false)
  })

  it('trims a densely traced footprint and still stops sight at its far side', () => {
    // Real footprints are traced with hundreds of points; sight over them all is too slow to work out on a phone.
    const ruin = footprint('ruin', null, [20, 10, 25, 20])
    const edge = (from: Point, to: Point) =>
      Array.from({ length: 100 }, (_, step) => ({
        x: from.x + ((to.x - from.x) * step) / 100 + (step % 2) * 0.002,
        y: from.y + ((to.y - from.y) * step) / 100 + (step % 2) * 0.002,
      }))
    const points = ruin.points.flatMap((corner, index) => edge(corner, ruin.points[(index + 1) % ruin.points.length]!))
    const geometry: TerrainGeometry = { board: { width: 60, height: 44 }, areas: [{ ...ruin, points }] }
    expect(sightAreas(geometry)({ centre: { x: 15, y: 15 }, radius: { x: 0.63, y: 0.63 } })[0]![0]!.length).toBeLessThan(10)
    const sight = seen(geometry, { x: 15, y: 15 })
    expect(sees(sight, { x: 22.5, y: 15 })).toBe(true)
    expect(sees(sight, { x: 28, y: 15 })).toBe(false)
  })
})

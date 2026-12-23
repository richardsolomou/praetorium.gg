import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { battlemasterGeometry } from './rulesTerrain'

let directory: string
const id = 'terrain-01234567-89ab-cdef-0123-456789abcdef'

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-terrain-'))
  fs.mkdirSync(path.join(directory, 'layouts'))
  fs.writeFileSync(
    path.join(directory, 'layouts', `${id}.json`),
    JSON.stringify({
      layout: { id },
      terrain: [
        {
          name: 'Area AB',
          footprint: { origin: { x: 2, y: 3 }, widthIn: 5, heightIn: 3, rotationDeg: 90 },
          outline: {
            points: [
              { x: 0, y: 0 },
              { x: 5, y: 0 },
              { x: 5, y: 3 },
            ],
          },
          parts: [
            {
              name: 'AB',
              material: 'solid',
              hasRoof: false,
              origin: { x: 0, y: 0 },
              rotationDeg: 0,
              mirroredX: false,
              mirroredY: false,
              boundsWidthIn: 5,
              boundsHeightIn: 3,
              outline: null,
              walls: [
                {
                  points: [
                    { x: 0, y: 0 },
                    { x: 5, y: 0 },
                  ],
                  thicknessIn: 0.25,
                },
              ],
            },
          ],
        },
      ],
    }),
  )
})

afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

it('places terrain and walls in board coordinates', () => {
  expect(battlemasterGeometry(directory, id)?.areas[0]).toMatchObject({
    points: [
      { x: 32, y: 19 },
      { x: 32, y: 14 },
      { x: 29, y: 14 },
    ],
    parts: [
      {
        walls: [
          {
            points: [
              { x: 32, y: 19 },
              { x: 32, y: 14 },
            ],
            thickness: 0.25,
          },
        ],
      },
    ],
  })
})

it.each([
  {
    axis: 'horizontal',
    mirroredX: true,
    mirroredY: false,
    points: [
      { x: 25, y: 18 },
      { x: 30, y: 18 },
      { x: 30, y: 21 },
    ],
  },
  {
    axis: 'vertical',
    mirroredX: false,
    mirroredY: true,
    points: [
      { x: 30, y: 21 },
      { x: 25, y: 21 },
      { x: 25, y: 18 },
    ],
  },
  {
    axis: 'both',
    mirroredX: true,
    mirroredY: true,
    points: [
      { x: 25, y: 21 },
      { x: 30, y: 21 },
      { x: 30, y: 18 },
    ],
  },
])('places $axis mirrored walls and roofs within their bounds before rotating', ({ mirroredX, mirroredY, points }) => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  const part = value.terrain[0].parts[0]
  part.mirroredX = mirroredX
  part.mirroredY = mirroredY
  part.rotationDeg = 90
  part.origin = { x: 1, y: 2 }
  part.hasRoof = true
  part.outline = {
    points: [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 3 },
    ],
  }
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.parts[0]).toMatchObject({
    roof: points,
    walls: [{ points: points.slice(0, 2) }],
  })
})

it('measures a rotated footprint corner from the nearest board edges', () => {
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([
    { from: { x: 60, y: 14 }, to: { x: 32, y: 14 } },
    { from: { x: 32, y: 0 }, to: { x: 32, y: 14 } },
  ])
})

it('measures a tilted footprint from the corners that sit on the inch grid, as the printed maps do', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.terrain[0].footprint.rotationDeg = 30
  value.terrain[0].outline.points.push({ x: 0, y: 3 })
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([
    { from: { x: 60, y: 19 }, to: { x: 32, y: 19 } },
    { from: { x: 32, y: 0 }, to: { x: 32, y: 19 } },
    { from: { x: 34.83, y: 0 }, to: { x: 34.83, y: 14 } },
  ])
})

it('uses a real outline corner when a triangular footprint omits a bounding corner', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.terrain[0].footprint = { origin: { x: -20, y: 10 }, widthIn: 5, heightIn: 3, rotationDeg: 0 }
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([
    { from: { x: 0, y: 12 }, to: { x: 10, y: 12 } },
    { from: { x: 10, y: 0 }, to: { x: 10, y: 12 } },
  ])
})

it('leaves a distance off the inch grid to the drawing, as the printed maps do', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.terrain[0].footprint = { origin: { x: -20.3, y: 10 }, widthIn: 5, heightIn: 3, rotationDeg: 0 }
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([{ from: { x: 9.7, y: 0 }, to: { x: 9.7, y: 12 } }])
})

it('ends a distance a tenth of an inch off the grid on the printed whole inch', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.terrain[0].footprint = { origin: { x: -20.06, y: 10 }, widthIn: 5, heightIn: 3, rotationDeg: 0 }
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([
    { from: { x: 0, y: 12 }, to: { x: 10, y: 12 } },
    { from: { x: 10, y: 0 }, to: { x: 10, y: 12 } },
  ])
})

it('does not invent placement references when the outline is missing', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.terrain[0].outline.points = []
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.measurements).toEqual([])
})

it('does not invent objective positions from terrain names', () => {
  expect(battlemasterGeometry(directory, id)?.areas[0]?.objective).toBeNull()
})

it('anchors a terrain letter at its matching part rather than the footprint centre', () => {
  expect(battlemasterGeometry(directory, id)?.areas[0]?.markers).toEqual([{ label: 'AB', position: { x: 32, y: 16.5 } }])
})

it('leaves an ambiguous terrain part unlabelled', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.terrain[0].parts.push(structuredClone(raw.terrain[0].parts[0]))
  fs.writeFileSync(file, JSON.stringify(raw))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.markers).toEqual([])
})

it('reads objectives from the matching layout-specific source', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const slot = { archetypeA: 'purge-the-foe', archetypeB: 'reconnaissance', slotIndex: 1 }
  raw.layout = { id, chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 3 }
  fs.writeFileSync(file, JSON.stringify(raw))
  fs.writeFileSync(
    path.join(directory, 'layouts', `${id}.lite.json`),
    JSON.stringify({
      format: 'battlemaster.tts.chapter-approved-layout-lite',
      layout: { id, chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 3 },
      litePayload: {
        v: 1,
        k: 'bml',
        id,
        b: 'sf60x44',
        a: 'c',
        s: ['purge-the-foe', 'reconnaissance', 1, 3],
        i: [[0, 0.5, 5.5, 90, 0, 'c']],
      },
    }),
  )
  expect(battlemasterGeometry(directory, id)?.areas[0]?.objective).toEqual({
    position: { x: 30.5, y: 16.5 },
    group: null,
    central: true,
  })
})

it('moves an objective with the terrain a source-pinned position correction moves', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const slot = { archetypeA: 'purge-the-foe', archetypeB: 'reconnaissance', slotIndex: 1 }
  raw.layout = { id, layoutKey: 'layout-key', chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 3 }
  fs.writeFileSync(file, JSON.stringify(raw))
  fs.writeFileSync(
    path.join(directory, 'layouts', `${id}.lite.json`),
    JSON.stringify({
      format: 'battlemaster.tts.chapter-approved-layout-lite',
      layout: { id, chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 3 },
      litePayload: {
        v: 1,
        k: 'bml',
        id,
        b: 'sf60x44',
        a: 'c',
        s: ['purge-the-foe', 'reconnaissance', 1, 3],
        i: [[0, 0.5, 5.5, 90, 0, 'c']],
      },
    }),
  )
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'catalog-key' }))
  fs.writeFileSync(
    path.join(directory, 'terrain-positions.json'),
    JSON.stringify({
      format: 'praetorium.terrain-position-corrections.v1',
      battlemasterRevision: createHash('sha256').update('catalog-key').digest('hex'),
      entries: [{ layoutId: id, layoutKey: 'layout-key', area: 'area-1', name: 'Area AB', origin: { x: 3, y: 2 } }],
    }),
  )
  expect(battlemasterGeometry(directory, id)?.areas[0]?.objective).toEqual({ position: { x: 31.5, y: 17.5 }, group: null, central: true })
})

it('reads a source-pinned objective role correction, and refuses it once the source marker changes', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  const slot = { archetypeA: 'priority-assets', archetypeB: 'priority-assets', slotIndex: 1 }
  raw.layout = { id, layoutKey: 'layout-key', chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 6 }
  fs.writeFileSync(file, JSON.stringify(raw))
  const writeLite = (code: string) =>
    fs.writeFileSync(
      path.join(directory, 'layouts', `${id}.lite.json`),
      JSON.stringify({
        format: 'battlemaster.tts.chapter-approved-layout-lite',
        layout: { id, chapterApprovedSlot: slot, chapterApprovedDeploymentKey: 6 },
        litePayload: {
          v: 1,
          k: 'bml',
          id,
          b: 'sf60x44',
          a: 'c',
          s: ['priority-assets', 'priority-assets', 1, 6],
          i: [[0, 0.5, 5.5, 90, 0, code]],
        },
      }),
    )
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'catalog-key' }))
  fs.writeFileSync(
    path.join(directory, 'terrain-objective-codes.json'),
    JSON.stringify({
      format: 'praetorium.terrain-objective-code-corrections.v1',
      battlemasterRevision: createHash('sha256').update('catalog-key').digest('hex'),
      entries: [{ layoutId: id, layoutKey: 'layout-key', area: 'area-1', name: 'Area AB', from: 'n', to: 'c' }],
    }),
  )
  writeLite('n')
  expect(battlemasterGeometry(directory, id)?.areas[0]?.objective).toEqual({ position: { x: 30.5, y: 16.5 }, group: null, central: true })
  writeLite('hb')
  expect(() => battlemasterGeometry(directory, id)).toThrow(`terrain objective code correction does not match ${id}`)
})

it('draws the distances the card prints, each with its twin through the board centre, in place of its own', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const layout = JSON.parse(fs.readFileSync(file, 'utf8'))
  layout.layout.layoutKey = 'layout-key'
  layout.terrain.push({
    ...structuredClone(layout.terrain[0]),
    footprint: { origin: { x: -2, y: -3 }, widthIn: 5, heightIn: 3, rotationDeg: 270 },
  })
  fs.writeFileSync(file, JSON.stringify(layout))
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'catalog-key' }))
  const write = (layoutKey: string) =>
    fs.writeFileSync(
      path.join(directory, 'terrain-distances.json'),
      JSON.stringify({
        format: 'praetorium.terrain-printed-distances.v1',
        battlemasterRevision: createHash('sha256').update('catalog-key').digest('hex'),
        entries: [
          { layoutId: id, layoutKey, area: 'area-1', name: 'Area AB', edge: 'right', value: 28, at: 14 },
          // A deployment depth the card prints on both halves keeps one line on each.
          { layoutId: id, layoutKey, area: null, name: null, edge: 'right', value: 12, at: 43 },
          { layoutId: id, layoutKey, area: null, name: null, edge: 'left', value: 12, at: 1 },
        ],
      }),
    )
  write('layout-key')
  const geometry = battlemasterGeometry(directory, id)
  expect(geometry?.areas.map((area) => area.measurements)).toEqual([
    [{ from: { x: 60, y: 14 }, to: { x: 32, y: 14 }, printed: true }],
    [{ from: { x: 0, y: 30 }, to: { x: 28, y: 30 }, printed: true }],
  ])
  expect(geometry?.measurements).toEqual([
    { from: { x: 60, y: 43 }, to: { x: 48, y: 43 }, printed: true },
    { from: { x: 0, y: 1 }, to: { x: 12, y: 1 }, printed: true },
  ])
  write('older-layout-key')
  expect(() => battlemasterGeometry(directory, id)).toThrow('terrain-distances.json is stale')
})

it('rejects a detail with the wrong identity', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  value.layout.id = 'different'
  fs.writeFileSync(file, JSON.stringify(value))
  expect(battlemasterGeometry(directory, id)).toBeNull()
})

it('rejects an unsafe layout id', () => {
  expect(battlemasterGeometry(directory, '../other')).toBeNull()
})

it('applies a source-pinned terrain label correction to both matching areas', () => {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const layout = JSON.parse(fs.readFileSync(file, 'utf8'))
  layout.layout.layoutKey = 'layout-key'
  layout.terrain.push(structuredClone(layout.terrain[0]))
  fs.writeFileSync(file, JSON.stringify(layout))
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'catalog-key' }))
  fs.writeFileSync(
    path.join(directory, 'terrain-labels.json'),
    JSON.stringify({
      format: 'praetorium.terrain-label-corrections.v1',
      battlemasterRevision: createHash('sha256').update('catalog-key').digest('hex'),
      corrections: [{ layoutId: id, layoutKey: 'layout-key', areaName: 'Area AB', from: 'AB', to: 'EF' }],
    }),
  )
  expect(battlemasterGeometry(directory, id)?.areas.flatMap((area) => area.markers.map((marker) => marker.label))).toEqual(['EF', 'EF'])
})

it('rejects a terrain label correction from another Battlemaster revision', () => {
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'current' }))
  fs.writeFileSync(
    path.join(directory, 'terrain-labels.json'),
    JSON.stringify({ format: 'praetorium.terrain-label-corrections.v1', battlemasterRevision: 'stale', corrections: [] }),
  )
  expect(() => battlemasterGeometry(directory, id)).toThrow('terrain label corrections do not match the Battlemaster source')
})

function writeTerrainAreas(groups: { id: string; name: string }[][], revision = createHash('sha256').update('catalog-key').digest('hex')) {
  const file = path.join(directory, 'layouts', `${id}.json`)
  const layout = JSON.parse(fs.readFileSync(file, 'utf8'))
  layout.layout.layoutKey = 'layout-key'
  layout.terrain.push({ ...structuredClone(layout.terrain[0]), name: 'Barrier' }, { ...structuredClone(layout.terrain[0]), name: 'Pipe' })
  fs.writeFileSync(file, JSON.stringify(layout))
  fs.writeFileSync(path.join(directory, 'catalog.json'), JSON.stringify({ catalogKey: 'catalog-key' }))
  fs.writeFileSync(
    path.join(directory, 'terrain-areas.json'),
    JSON.stringify({
      format: 'praetorium.terrain-area-groups.v1',
      battlemasterRevision: revision,
      layouts: [{ layoutId: id, layoutKey: 'layout-key', groups }],
    }),
  )
}

it('marks footprints that form one terrain area with a shared group', () => {
  writeTerrainAreas([
    [
      { id: 'area-1', name: 'Area AB' },
      { id: 'area-2', name: 'Barrier' },
    ],
  ])
  expect(battlemasterGeometry(directory, id)?.areas.map((area) => area.group)).toEqual(['area-1', 'area-1', null])
})

it('rejects a terrain area group whose footprint no longer matches', () => {
  writeTerrainAreas([
    [
      { id: 'area-1', name: 'Area AB' },
      { id: 'area-3', name: 'Barrier' },
    ],
  ])
  expect(() => battlemasterGeometry(directory, id)).toThrow(`terrain area groups do not match ${id}`)
})

it('rejects a footprint in two terrain area groups', () => {
  writeTerrainAreas([
    [
      { id: 'area-1', name: 'Area AB' },
      { id: 'area-2', name: 'Barrier' },
    ],
    [
      { id: 'area-2', name: 'Barrier' },
      { id: 'area-3', name: 'Pipe' },
    ],
  ])
  expect(() => battlemasterGeometry(directory, id)).toThrow(`terrain area groups do not match ${id}`)
})

it('rejects terrain area groups from another Battlemaster revision', () => {
  writeTerrainAreas([], 'stale')
  expect(() => battlemasterGeometry(directory, id)).toThrow('terrain area groups do not match the Battlemaster source')
})

it('shares one geometry between reads of unchanged sources', () => {
  expect(battlemasterGeometry(directory, id)).toBe(battlemasterGeometry(directory, id))
})

it('reads a layout again after its source changes', () => {
  battlemasterGeometry(directory, id)
  const file = path.join(directory, 'layouts', `${id}.json`)
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.terrain[0].name = 'Area CD'
  fs.writeFileSync(file, JSON.stringify(raw))
  expect(battlemasterGeometry(directory, id)?.areas[0]?.name).toBe('Area CD')
})

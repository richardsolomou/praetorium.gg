import { describe, expect, it } from 'vitest'
import type { ChangeSource } from '../../src/core/catalogueChanges'
import type { CatalogueHistoryEntry } from '../../src/core/catalogueHistory'
import { type HistoryPoint, historyEntry, nextHistory } from './catalogueHistoryPlan'

const id = (digit: string) => digit.repeat(64)

const source = (points: number): ChangeSource => ({
  datasheets: [],
  detachments: [{ catalogueId: 'orks', faction: 'Orks', id: 'war-horde', name: 'War Horde', points, enhancements: [], upgrades: [] }],
})
const point = (pointId: string, definitions: string, recordedAt = 100): HistoryPoint => ({
  id: pointId,
  revisions: { definitions },
  recordedAt,
})
const recorded = (from: string, definitions: string, recordedAt: number): CatalogueHistoryEntry => ({
  from,
  revisions: { definitions },
  recordedAt,
  changes: {
    factions: [
      {
        catalogueId: 'orks',
        faction: 'Orks',
        changes: [{ kind: 'detachment-points', id: 'war-horde', name: 'War Horde', from: '1', to: '2' }],
      },
    ],
    omitted: 0,
  },
})

describe('an entry in the history', () => {
  it('names where the change started and never the snapshot it arrived in', () => {
    const newer = point(id('b'), 'd2')
    const entry = historyEntry(point(id('a'), 'd1'), newer, { factions: [], omitted: 0 })

    expect({ from: entry.from, carriesNewer: JSON.stringify(entry).includes(newer.id) }).toEqual({ from: id('a'), carriesNewer: false })
  })
})

describe('the history the next snapshot carries', () => {
  const earlier = [recorded('upstream:2026-08-01:aaaaaaaaaaaa', 'd0', 50)]

  it('appends the change since the published snapshot to that snapshot’s history', () => {
    const { history } = nextHistory({
      previous: { point: point(id('a'), 'd1'), history: earlier, source: source(1) },
      seed: null,
      next: { point: point('', 'd2', 200), source: source(2) },
    })

    expect(history?.map((entry) => [entry.from, entry.recordedAt])).toEqual([
      ['upstream:2026-08-01:aaaaaaaaaaaa', 50],
      [id('a'), 200],
    ])
  })

  it('writes the same history again when the sources did not move', () => {
    const { history, appended } = nextHistory({
      previous: { point: point(id('a'), 'd1'), history: earlier, source: source(1) },
      seed: null,
      next: { point: point('', 'd1', 200), source: source(1) },
    })

    expect({ history, appended }).toEqual({ history: earlier, appended: null })
  })

  it('starts from the seed when the published snapshot carries no history', () => {
    const { history } = nextHistory({
      previous: { point: point(id('a'), 'd1'), history: null, source: source(1) },
      seed: earlier,
      next: { point: point('', 'd2', 200), source: source(2) },
    })

    expect(history?.map((entry) => entry.from)).toEqual(['upstream:2026-08-01:aaaaaaaaaaaa', id('a')])
  })

  it('carries the history unchanged when the published snapshot cannot be compiled', () => {
    const { history, appended } = nextHistory({
      previous: { point: point(id('a'), 'd1'), history: earlier, source: null },
      seed: null,
      next: { point: point('', 'd2', 200), source: source(2) },
    })

    expect({ history, appended }).toEqual({ history: earlier, appended: null })
  })

  it('carries only the seed when the published snapshot cannot be read at all', () => {
    expect(nextHistory({ previous: null, seed: earlier, next: { point: point('', 'd2', 200), source: source(2) } }).history).toEqual(
      earlier,
    )
  })

  it('writes no history when there is neither one to carry nor a change to record', () => {
    expect(
      nextHistory({
        previous: { point: point(id('a'), 'd1'), history: null, source: source(1) },
        seed: null,
        next: { point: point('', 'd1', 200), source: source(1) },
      }).history,
    ).toBeNull()
  })
})

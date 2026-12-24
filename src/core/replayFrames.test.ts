import { describe, expect, it } from 'vitest'
import { compactReplayFrames, expandReplayFrames } from './replayFrames'

describe('replay frame changes', () => {
  it('reconstructs changed fields, growing reports, and undo frames', () => {
    const frames = [
      { view: { round: 1, players: [{ score: 0 }, { score: 0 }], hidden: { mission: 'alpha' } }, report: [{ seq: 1 }] },
      { view: { round: 1, players: [{ score: 5 }, { score: 0 }], hidden: { mission: 'alpha' } }, report: [{ seq: 1 }, { seq: 2 }] },
      { view: { round: 1, players: [{ score: 0 }, { score: 0 }] }, report: [{ seq: 1 }, { seq: 2 }, { seq: 3 }] },
    ]
    const compact = compactReplayFrames(frames)
    expect(expandReplayFrames(compact.first, compact.deltas)).toEqual(frames)
  })

  it('reconstructs shrinking arrays and replaced values', () => {
    const frames = [
      { missions: ['a', 'b'], selected: null },
      { missions: ['c'], selected: { id: 1 } },
    ]
    const compact = compactReplayFrames(frames)
    expect(expandReplayFrames(compact.first, compact.deltas)).toEqual(frames)
  })

  it('sends each frame as JSON carries it, however little the frame before differs', () => {
    const units = [{ key: 'u0', alive: 5, embarkedIn: undefined as string | undefined, picked: [undefined, 1] }]
    const frames = [
      { units, status: 'playing', note: undefined },
      { units: [{ ...units[0]!, embarkedIn: 'u1' }], status: 'playing' },
      { status: 'playing', units: [{ ...units[0]!, alive: 4 }] },
      { status: 'playing', units: [{ ...units[0]!, alive: 4 }] },
    ]
    const compact = compactReplayFrames<unknown>(frames)
    expect(expandReplayFrames(compact.first, compact.deltas).map((frame) => JSON.stringify(frame))).toEqual([
      '{"units":[{"key":"u0","alive":5,"picked":[null,1]}],"status":"playing"}',
      '{"units":[{"key":"u0","alive":5,"picked":[null,1],"embarkedIn":"u1"}],"status":"playing"}',
      '{"units":[{"key":"u0","alive":4,"picked":[null,1]}],"status":"playing"}',
      '{"units":[{"key":"u0","alive":4,"picked":[null,1]}],"status":"playing"}',
    ])
    expect(compact.deltas[2]).toEqual([])
  })

  it('keeps prior frames intact when later changes are applied', () => {
    const compact = compactReplayFrames([{ report: [1] }, { report: [1, 2] }])
    expect(expandReplayFrames(compact.first, compact.deltas)[0]).toEqual({ report: [1] })
  })
})

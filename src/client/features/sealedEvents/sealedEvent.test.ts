import { describe, expect, it } from 'vitest'
import type { SealedEventStage } from '../../../core/sealedEvent'
import { sealedEventAllowances, sealedEventNextStep } from './sealedEvent'

const STAGES: SealedEventStage[] = [
  'empty',
  'approving',
  'recruiting',
  'sizing',
  'pairing',
  'forming',
  'sealing',
  'choosing',
  'ready',
  'playing',
  'results',
]
const organizer = { organizer: true, canPlay: false }
const player = { organizer: false, canPlay: true }

describe('sealedEventNextStep', () => {
  it('gives each stage the organizer its own step', () => {
    expect(new Set(STAGES.map((stage) => sealedEventNextStep(stage, organizer, { format: '1v1', group: null }))).size).toBe(STAGES.length)
  })

  it('asks a 2v1 organizer to pair the allies', () => {
    expect(sealedEventNextStep('pairing', organizer, { format: '2v1', group: null })).toBe('Pair the allies below.')
  })

  it('asks a doubles organizer to pair teams', () => {
    expect(sealedEventNextStep('pairing', organizer, { format: '2v2', group: null })).toBe('Pair players into teams below.')
  })

  it.each(STAGES.slice(0, -2))('leaves a player to the status card when the event is %s', (stage) => {
    expect(sealedEventNextStep(stage, player, { format: '1v1', group: null })).toBeNull()
  })

  it('names the battle a 2v1 player starts', () => {
    expect(sealedEventNextStep('playing', player, { format: '2v1', group: null })).toMatch(/^Start a 2 vs 1 battle/)
  })

  it('asks nothing of a player who cannot start a battle yet', () => {
    expect(sealedEventNextStep('playing', { organizer: false, canPlay: false }, { format: '1v1', group: null })).toBeNull()
  })
})

describe('sealedEventAllowances', () => {
  it('names custom units among what lists may bring, not among the restrictions switched off', () => {
    expect(sealedEventAllowances({ format: '1v1', rosterLimit: 2_000, allowances: ['custom-units', 'warlord', 'crucible'] })).toBe(
      'Crucible and Custom units allowed · Restrictions off: Warlord',
    )
  })
})

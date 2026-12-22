import { describe, expect, it } from 'vitest'
import { verdictGate, type Verdicts } from './listVerdictCompare'

const legal = { kind: 'roster', edition: 'base', points: 1990, errors: [] }
const refused = { kind: 'battle', edition: '10th', points: 2010, errors: ['Intercessor Squad: 12 models, at most 10'] }
const before: Verdicts = { kept: legal, still: refused, never: null }

describe('the list verdict gate', () => {
  it('passes when every list keeps its verdict, points and errors', () => {
    const gate = verdictGate(before, structuredClone(before))
    expect(gate.failed).toBe(false)
    expect(gate.lines.join('\n')).not.toMatch(/\d/)
  })

  it.each([
    ['legal → refused', { ...before, kept: { ...legal, errors: ['Captain: 2 Enhancements, at most 1'] } }],
    ['refused → legal', { ...before, still: { ...refused, errors: [] } }],
    ['points change', { ...before, kept: { ...legal, points: 2005 } }],
    ['errors change', { ...before, still: { ...refused, errors: ['Intercessor Squad: 11 models, at most 10'] } }],
    ['priced before only', { ...before, kept: null }],
    ['priced after only', { ...before, never: legal }],
    ['new to this copy', { ...before, added: legal }],
  ])('fails on %s and prints no digits', (label, after: Verdicts) => {
    const gate = verdictGate(before, after)
    expect(gate.failed).toBe(true)
    expect(gate.lines).toContain(`  ${label}`)
    expect(gate.lines.join('\n')).not.toMatch(/\d/)
  })
})

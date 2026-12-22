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

  it.each<{ change: string; label: string; after: Verdicts }>([
    {
      change: 'a legal list refused',
      label: 'legal → refused',
      after: { ...before, kept: { ...legal, errors: ['Captain: 2 Enhancements, at most 1'] } },
    },
    { change: 'a refused list legal', label: 'refused → legal', after: { ...before, still: { ...refused, errors: [] } } },
    { change: 'new points', label: 'points change', after: { ...before, kept: { ...legal, points: 2005 } } },
    {
      change: 'a new error',
      label: 'errors change',
      after: { ...before, still: { ...refused, errors: ['Intercessor Squad: 11 models, at most 10'] } },
    },
    {
      change: 'an error repeated',
      label: 'errors change',
      after: { ...before, still: { ...refused, errors: [...refused.errors, ...refused.errors] } },
    },
    { change: 'a list no longer priced', label: 'priced before only', after: { ...before, kept: null } },
    { change: 'a list priced only now', label: 'priced after only', after: { ...before, never: legal } },
    { change: 'a list only in this run', label: 'new to this copy', after: { ...before, added: legal } },
    { change: 'a list missing from this run', label: 'gone from this copy', after: { kept: legal, still: refused } },
  ])('fails on $change and prints no digits', ({ label, after }) => {
    const gate = verdictGate(before, after)
    expect(gate.failed).toBe(true)
    expect(gate.lines).toContain(`  ${label}`)
    expect(gate.lines.join('\n')).not.toMatch(/\d/)
  })

  it('fails when there are no lists to compare', () => {
    expect(verdictGate({}, {}).failed).toBe(true)
  })
})

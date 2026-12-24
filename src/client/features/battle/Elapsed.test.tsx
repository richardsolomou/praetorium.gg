import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { BattleClock } from '../../../core/battleClock'
import { BehindPace, Remaining } from './Elapsed'

const MINUTE = 60_000

/** A side that has used `minutes` of its 100 by round 3, whose plan is 67. */
const used = (minutes: number): BattleClock => ({
  spans: [{ side: 0, round: 3, phase: 'end', ms: minutes * MINUTE }],
  running: null,
  paused: false,
  holder: 1,
  limitMs: 100 * MINUTE,
})

const left = (minutes: number) => renderToStaticMarkup(<Remaining clock={used(minutes)} side={0} />)
const pace = (minutes: number) => renderToStaticMarkup(<BehindPace clock={used(minutes)} side={0} />)

describe('the time a side has left', () => {
  it('is plain with more than ten minutes to go', () => {
    expect(left(89)).toContain('<span>11:00 left</span>')
  })

  it('is amber for the last ten minutes', () => {
    expect(left(90)).toContain('<span class="text-discarded">10:00 left</span>')
  })

  it('says how far over time a side is, in red', () => {
    expect(left(103)).toContain('<span class="text-destructive">3:00 over time</span>')
  })
})

describe('the pace warning', () => {
  it('says the whole minutes a side is behind', () => {
    expect(pace(73.5)).toContain('6 min behind pace')
  })

  it('stays away until a side is a full minute behind', () => {
    expect(pace(67.5)).toBe('')
  })
})

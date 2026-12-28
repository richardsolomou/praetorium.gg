import { describe, expect, it } from 'vitest'
import { rendererCrashes, rendererCrashReport } from './rendererCrashes'

describe('lost web pages', () => {
  it('stops loading a page that is lost three times within 30 seconds', () => {
    let time = 0
    const crashes = rendererCrashes(() => time)
    const lostAt = (at: number) => {
      time = at
      return crashes.lost()
    }

    expect([0, 1_500, 3_000].map(lostAt)).toEqual([false, false, true])
  })

  it('keeps loading a page that is lost now and then', () => {
    let time = 0
    const crashes = rendererCrashes(() => time)
    const lostAt = (at: number) => {
      time = at
      return crashes.lost()
    }

    expect([0, 15_000, 30_000, 45_000, 60_000].map(lostAt)).toEqual([false, false, false, false, false])
  })

  it('gives the page a fresh start once the player tries again', () => {
    const crashes = rendererCrashes(() => 0)
    crashes.lost()
    crashes.lost()
    crashes.lost()
    crashes.forget()

    expect([crashes.lost(), crashes.lost(), crashes.lost()]).toEqual([false, false, true])
  })

  it('reports nothing when the system closes the page while the app is away', () => {
    expect(rendererCrashReport({ away: true, stopped: false })).toBeNull()
    expect(rendererCrashReport({ away: true, stopped: false, didCrash: false })).toBeNull()
  })

  it.each([
    { away: false, stopped: false },
    { away: true, stopped: false, didCrash: true },
    { away: true, stopped: true },
  ])('groups every reported loss under one issue: %o', (loss) => {
    expect(rendererCrashReport(loss)).toEqual({
      recovery: loss.stopped ? 'stopped' : 'reloaded',
      did_crash: loss.didCrash ?? null,
      $exception_fingerprint: 'web-renderer',
    })
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onConnectionBack } from './connectionBack'

let page: EventTarget & { visibilityState: DocumentVisibilityState }

beforeEach(() => {
  page = Object.assign<EventTarget, { visibilityState: DocumentVisibilityState }>(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', page)
})

afterEach(() => vi.unstubAllGlobals())

const turn = (visibilityState: DocumentVisibilityState) => {
  page.visibilityState = visibilityState
  page.dispatchEvent(new Event('visibilitychange'))
}

describe('onConnectionBack', () => {
  it('retries when the network returns and each time the page comes back to the foreground', () => {
    const retries: string[] = []
    const stop = onConnectionBack(() => retries.push('retry'))

    window.dispatchEvent(new Event('online'))
    turn('hidden')
    turn('visible')
    expect(retries).toEqual(['retry', 'retry'])

    stop()
    window.dispatchEvent(new Event('online'))
    turn('visible')
    expect(retries).toEqual(['retry', 'retry'])
  })
})

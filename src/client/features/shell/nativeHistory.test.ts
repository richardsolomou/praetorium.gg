import { describe, expect, it, vi } from 'vitest'
import { historyBackStaysInTab, openedByTab, recordHistoryEntry, stepsBackToTab, tabParents } from './nativeHistory'

describe('native history back', () => {
  it('goes back to the screen that opened this one', () => {
    expect(historyBackStaysInTab(1, {})).toBe(true)
  })

  it('does not go back into the tab the player switched from', () => {
    expect(historyBackStaysInTab(1, openedByTab({ __TSR_index: 0 }))).toBe(false)
  })

  it('goes back from a screen stacked on the one the tab opened', () => {
    expect(historyBackStaysInTab(2, openedByTab({ __TSR_index: 0 }))).toBe(true)
  })

  it('does not go back into the tab the player switched from with a dialog open', () => {
    expect(historyBackStaysInTab(1, openedByTab({ __TSR_index: 1, dialogEntry: 1 }))).toBe(false)
  })

  it('has nothing behind the first screen of the session', () => {
    expect(historyBackStaysInTab(0, {})).toBe(false)
  })

  it('keeps the rest of the entry state when marking a tab switch', () => {
    expect(openedByTab({ __TSR_index: 0, rosterPane: 'picker' })).toMatchObject({ rosterPane: 'picker' })
  })
})

describe('tab parents', () => {
  it('lists the screens above a reopened screen, starting at the tab root', () => {
    expect(tabParents('/factions/necrons/detachments/awakened-dynasty', '/factions')).toEqual(['/factions', '/factions/necrons'])
  })

  it('stops at a parent in another tab', () => {
    expect(tabParents('/rosters/abc?battle=xyz', '/rosters')).toEqual([])
  })

  it('reaches More from a screen opened there', () => {
    expect(tabParents('/rules/core-rules', '/more')).toEqual(['/more', '/rules'])
  })

  it('does not climb from More into Home', () => {
    expect(tabParents('/profile', '/more')).toEqual([])
  })
})

describe('going back to a reopened tab', () => {
  const sheet = '/factions/aeldari/datasheets/wraithknight'
  const parents = tabParents(sheet, '/factions')
  // Factions opened from Home, down to a datasheet, then Home again.
  const visit = () => {
    const pushes: [string, object?][] = [
      ['/'],
      ['/factions', { tabEntry: 1 }],
      ['/factions/aeldari'],
      ['/factions/aeldari/datasheets'],
      [sheet],
      ['/', { tabEntry: 5 }],
    ]
    pushes.forEach(([pathname, state], index) => push(index, pathname, state))
  }
  const push = (index: number, pathname: string, state: object = {}) =>
    recordHistoryEntry(index > 0, { pathname, state: { ...state, __TSR_index: index, __TSR_key: `${pathname}@${index}` } })

  it('goes back to the entry the tab was left on, above its parents', () => {
    visit()
    expect(stepsBackToTab(`${sheet}@4`, parents, 5)).toBe(-1)
  })

  it('pushes the parents again once a push has dropped the entry', () => {
    visit()
    push(3, '/factions/aeldari/detachments')
    push(4, '/', { tabEntry: 4 })
    expect(stepsBackToTab(`${sheet}@4`, parents, 4)).toBeNull()
  })

  it('pushes the parents again when the entry was reached another way', () => {
    visit()
    push(2, '/search')
    push(3, sheet)
    push(4, '/', { tabEntry: 4 })
    expect(stepsBackToTab(`${sheet}@3`, parents, 4)).toBeNull()
  })

  it('pushes the parents again once the browser has let the entry go', () => {
    visit()
    for (let index = 6; index <= 54; index++) push(index, index % 2 ? '/battles' : '/', { tabEntry: index })
    expect(stepsBackToTab(`${sheet}@4`, parents, 54)).toBeNull()
  })

  it('keeps going back to the entry for as long as WebKit keeps it', () => {
    vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' })
    try {
      visit()
      for (let index = 6; index <= 54; index++) push(index, index % 2 ? '/battles' : '/', { tabEntry: index })
      expect(stepsBackToTab(`${sheet}@4`, parents, 54)).toBe(-50)
      for (let index = 55; index <= 104; index++) push(index, index % 2 ? '/battles' : '/', { tabEntry: index })
      expect(stepsBackToTab(`${sheet}@4`, parents, 104)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('goes back past the roster to the pane a phone left open on it, while that roster sits on its parents', () => {
    const roster = '/rosters/abc'
    const loadout = { rosterPane: { workspace: roster, pane: 'loadout', selectedKey: 1 }, tabEntry: 1 }
    push(0, '/')
    push(1, '/rosters', { tabEntry: 1 })
    push(2, roster, { tabEntry: 1 })
    push(3, roster, loadout)
    push(4, sheet, loadout)
    expect(stepsBackToTab(`${roster}@3`, ['/rosters'], 4)).toBe(-1)
    // A pane naming another roster is not this roster's, so the tab pushes its parents again.
    push(3, roster, { ...loadout, rosterPane: { ...loadout.rosterPane, workspace: '/rosters/other' } })
    push(4, sheet, loadout)
    expect(stepsBackToTab(`${roster}@3`, ['/rosters'], 4)).toBeNull()
  })

  it('pushes the parents again when the tab root does not stop going back', () => {
    visit()
    push(1, '/factions')
    push(2, '/factions/aeldari')
    push(3, '/factions/aeldari/datasheets')
    push(4, sheet)
    push(5, '/', { tabEntry: 5 })
    expect(stepsBackToTab(`${sheet}@4`, parents, 5)).toBeNull()
  })
})

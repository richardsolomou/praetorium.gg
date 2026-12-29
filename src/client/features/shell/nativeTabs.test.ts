import { beforeEach, describe, expect, it, vi } from 'vitest'
import { claimTabs, forgetTab, recallMoreTab, recallTab, rememberMoreTab, rememberTab, tabLocation } from './nativeTabs'

function stubSessionStorage() {
  const entries = new Map<string, string>()
  vi.stubGlobal('window', {})
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
    key: (index: number) => [...entries.keys()][index] ?? null,
    get length() {
      return entries.size
    },
  })
}

describe('native tab memory', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    stubSessionStorage()
  })

  it('names the section a location belongs to', () => {
    expect(tabLocation('/rosters/army-id')).toEqual({ section: 'rosters', href: '/rosters/army-id' })
  })

  it('keeps the query, which names what the page is showing', () => {
    expect(tabLocation('/rosters/army-id?sealedEvent=spring')?.href).toBe('/rosters/army-id?sealedEvent=spring')
  })

  it('keeps the hash that names an open pane', () => {
    expect(tabLocation('/rosters/army-id#roster-pane')?.href).toBe('/rosters/army-id#roster-pane')
  })

  it('refuses a location outside the tabbed sections', () => {
    expect(tabLocation('/profile')).toBeNull()
  })

  it('returns a tab to where it was left', () => {
    rememberTab('/factions/necrons/datasheets/overlord')
    expect(recallTab('factions')).toMatchObject({ href: '/factions/necrons/datasheets/overlord', scrollY: 0 })
  })

  it('keeps one memory per section', () => {
    rememberTab('/rosters/army-id')
    rememberTab('/factions/necrons')
    expect(recallTab('rosters')).toMatchObject({ href: '/rosters/army-id', scrollY: 0 })
  })

  it('keeps the leaderboard position behind More', () => {
    rememberTab('/leaderboard?faction=orks', { scrollY: 480 })

    expect(recallTab('leaderboard')).toMatchObject({ href: '/leaderboard?faction=orks', scrollY: 480 })
  })

  it('has nothing to recall for a section this session has not visited', () => {
    expect(recallTab('missions')).toBeNull()
  })

  it('remembers nothing for a location outside the tabbed sections', () => {
    rememberTab('/rosters/army-id')
    rememberTab('/profile')
    expect(recallTab('rosters')).toMatchObject({ href: '/rosters/army-id', scrollY: 0 })
  })

  it('remembers an open snapshot roster pane', () => {
    const rosterSnapshotPane = { workspace: '/battles/battle-id/rosters/player-id', unitKey: 'unit-id' }
    rememberTab('/battles/battle-id/rosters/player-id#roster-pane', {
      state: { rosterSnapshotPane },
    })

    expect(recallTab('battles')?.state).toEqual({ rosterSnapshotPane })
  })

  it('keeps both supported pane states and ignores unrelated router state', () => {
    const rosterPane = { workspace: '/rosters/army-id', pane: 'picker' }
    const rosterSnapshotPane = { workspace: '/battles/battle-id/rosters/player-id', unitKey: 'unit-id' }
    rememberTab('/rosters/army-id#roster-pane', {
      state: { rosterPane, rosterSnapshotPane, unrelated: 'discard me' },
    })

    expect(recallTab('rosters')?.state).toEqual({ rosterPane, rosterSnapshotPane })
  })

  it('remembers an open roster pane and each scroll region', () => {
    const rosterPane = { workspace: '/rosters/army-id', pane: 'loadout', selectedKey: 2 }
    rememberTab('/rosters/army-id#roster-pane', {
      scrollY: 120,
      regions: { roster: 240, loadout: 360 },
      state: { rosterPane },
    })

    expect(recallTab('rosters')).toEqual({
      href: '/rosters/army-id#roster-pane',
      scrollY: 120,
      regions: { roster: 240, loadout: 360 },
      state: { rosterPane },
    })
  })

  it('remembers the part of a page a link already led to, so reopening the tab keeps the place left since', () => {
    rememberTab('/groups/thursday?tab=leaderboard', { scrollY: 900, state: { ledTo: 'leaderboard' } })

    expect(recallTab('friends')).toMatchObject({ scrollY: 900, state: { ledTo: 'leaderboard' } })
  })

  it('forgets a location that turned out not to exist', () => {
    rememberTab('/rosters/deleted-army')
    forgetTab('/rosters/deleted-army')
    expect(recallTab('rosters')).toBeNull()
  })

  it('keeps a tab memory that has moved on from a missing location', () => {
    rememberTab('/rosters/army-id')
    forgetTab('/rosters/deleted-army')
    expect(recallTab('rosters')).toMatchObject({ href: '/rosters/army-id' })
  })

  it('forgets where one account left the tabs before another uses them', () => {
    const leave = () => (rememberTab('/groups/invite'), rememberTab('/rosters/army-id'), rememberMoreTab('/groups/invite'))
    const left = () => [recallTab('friends')?.href, recallTab('rosters')?.href, recallMoreTab()]
    claimTabs(null)
    leave()
    // Signing in keeps what the same reader had open signed out.
    claimTabs('alice')
    claimTabs('alice')
    expect(left()).toEqual(['/groups/invite', '/rosters/army-id', '/groups/invite'])
    claimTabs(null)
    expect(left()).toEqual([undefined, undefined, null])
  })

  it('never reopens More on a faction it held before factions had their own tab', () => {
    rememberMoreTab('/factions/necrons/datasheets/overlord')
    expect(recallMoreTab()).toBeNull()
  })

  it('never opens a tab saved before tabs had an owner', () => {
    sessionStorage.setItem('praetorium.native-tab:friends', JSON.stringify({ href: '/groups/invite', scrollY: 0, regions: {} }))
    claimTabs('bob')
    expect(recallTab('friends')).toBeNull()
  })

  it('keeps navigating when the browser refuses tab memory', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('sessionStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('full')
      },
    })
    expect(() => rememberTab('/rosters/army-id')).not.toThrow()
  })
})

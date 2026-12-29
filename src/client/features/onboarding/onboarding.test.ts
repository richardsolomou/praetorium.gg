import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onboardingTaskIds } from '../../../core/onboarding'
import {
  FIRST_ONBOARDING_STEP,
  focusAfterOnboardingNavigation,
  nextOnboardingFocus,
  onboardingFocusStorageKey,
  onboardingHrefFor,
  onboardingPage,
  onboardingPromptAtTop,
  onboardingPromptRoom,
  onboardingStepEntry,
  onboardingStepIds,
  onboardingStepPastAbsentTarget,
  ONBOARDING_UI,
  storedOnboardingFocus,
  type OnboardingStepId,
} from './onboarding'
import { onboardingTargets } from '../../onboardingTargets'

/** One address per page the guide can name, which is also what proves a step's page is reachable. */
const PAGE_ADDRESSES = [
  ['/rosters', 'rosters'],
  ['/rosters/', 'rosters'],
  ['/rosters?view=friends', 'rosters'],
  ['/rosters?view=discover', 'rosters-discover'],
  ['/rosters?view=tournament-lists', 'rosters-discover'],
  ['/rosters/new', 'new-roster'],
  ['/rosters/a-roster', 'roster'],
  ['/rosters/winning/a-list', 'roster'],
  ['/rosters/a-roster/', 'roster'],
  ['/friends', 'friends'],
  ['/battles', 'battles'],
  ['/battles/a-token', 'battle'],
  ['/battles/a-token/', 'battle'],
  ['/simulator', 'simulator'],
  ['/simulator/', 'simulator'],
  ['/', 'home'],
  ['/groups/a-group', 'group'],
  ['/collection', 'collection'],
  ['/data-updates', 'data-updates'],
  ['/data-updates/a-faction', 'data-updates'],
  ['/leaderboard', 'leaderboard'],
] as const

describe('onboarding page', () => {
  it.each(PAGE_ADDRESSES)('maps %s to %s', (path, page) => {
    expect(onboardingPage(path)).toBe(page)
  })
})

describe('onboarding steps', () => {
  it.each(onboardingTaskIds)('walks %s from its first step to a finish', (task) => {
    const walked: OnboardingStepId[] = []
    let step: OnboardingStepId | undefined = FIRST_ONBOARDING_STEP[task]
    while (step && !walked.includes(step)) {
      expect(ONBOARDING_UI[step].task).toBe(task)
      walked.push(step)
      step = ONBOARDING_UI[step].next
    }
    expect(walked.map((id) => ONBOARDING_UI[id].final === true)).toEqual(walked.map((_, index) => index === walked.length - 1))
  })

  it('belongs to a walk from some task, so no step is unreachable', () => {
    const reachable = new Set<OnboardingStepId>()
    for (const task of onboardingTaskIds) {
      let step: OnboardingStepId | undefined = FIRST_ONBOARDING_STEP[task]
      while (step && !reachable.has(step)) {
        reachable.add(step)
        step = ONBOARDING_UI[step].next
      }
    }
    expect([...reachable].toSorted()).toEqual([...onboardingStepIds].toSorted())
  })

  const producedPages = new Set(PAGE_ADDRESSES.map(([path]) => onboardingPage(path)))

  it.each(onboardingStepIds)('waits for %s on a page an address produces', (step) => {
    expect(producedPages.has(ONBOARDING_UI[step].page)).toBe(true)
  })

  it.each(onboardingStepIds)('sends the player to %s through an address the guide understands', (step) => {
    expect(onboardingPage(ONBOARDING_UI[step].href)).toBeDefined()
  })

  it('only offers to take the player on where the next step is already open or its address reaches it', () => {
    const jumps = Object.values(ONBOARDING_UI).flatMap((step) =>
      step.nextLabel && step.next ? [{ from: step, to: ONBOARDING_UI[step.next] }] : [],
    )
    expect(jumps.filter(({ from, to }) => to.page !== from.page && onboardingPage(to.href) !== to.page)).toEqual([])
  })

  it('leaves a step that can be absent somewhere to go', () => {
    expect(Object.values(ONBOARDING_UI).filter((step) => step.optional && !step.next)).toEqual([])
  })

  it('hands a step that can be absent on to one its own page holds', () => {
    const skips = Object.values(ONBOARDING_UI).flatMap((step) => (step.optional && step.next ? [[step, ONBOARDING_UI[step.next]]] : []))
    expect(skips.filter(([step, next]) => next?.page !== step?.page && onboardingPage(next?.href ?? '') !== next?.page)).toEqual([])
  })

  it('steps over a control the data need not produce', () => {
    expect(onboardingStepPastAbsentTarget('friend-requests')).toBe('friend-list')
  })

  it('strands a step whose control the screen always draws, rather than skipping it', () => {
    expect(onboardingStepPastAbsentTarget('simulator-results')).toBeUndefined()
  })

  it.each([
    ['at the foot of the screen', 800, true],
    ['above the foot of the screen', 200, false],
    ['not found', undefined, false],
  ])('moves the compact prompt to the top for a control %s: %s', (_, top, atTop) => {
    expect(onboardingPromptAtTop(top, 844)).toBe(atTop)
  })

  it.each([
    ['keeps a card that clears its control where it prefers', { top: 400, bottom: 500 }, false, {}, { above: true, scroll: 0 }],
    ['moves a card off the list it would cover', { top: 72, bottom: 500 }, false, {}, { above: false, scroll: 0 }],
    ['scrolls a list taller than the screen down under the card', { top: 72, bottom: 3000 }, false, {}, { above: true, scroll: -160 }],
    ['scrolls a list taller than the screen down under its popover', { top: 72, bottom: 3000 }, true, {}, { above: true, scroll: -160 }],
    ['scrolls a dialog on to clear a card below', { top: 128, bottom: 700 }, false, { up: 0 }, { above: false, scroll: 48 }],
    ['covers the least of a dialog that cannot scroll', { top: 128, bottom: 700 }, false, { up: 0, down: 0 }, { above: false, scroll: 0 }],
    ['covers the least of a list at the top of a page', { top: 72, bottom: 3000 }, false, { up: 0, down: 0 }, { above: true, scroll: 0 }],
  ])('%s', (_, target, attached, slack, room) => {
    expect(
      onboardingPromptRoom({
        target,
        height: 160,
        screen: { top: 64, bottom: 820 },
        gap: 8,
        attached,
        above: true,
        slack: { up: 1000, down: 1000, ...slack },
      }),
    ).toEqual(room)
  })

  it('sends a player who is already reading the step’s page nowhere', () => {
    expect(onboardingHrefFor('roster-search', 'roster')).toBeUndefined()
  })

  it('sends a player on another page to the step’s address', () => {
    expect(onboardingHrefFor('roster-search', 'battles')).toBe('/rosters')
  })

  it('sends a step whose control is nowhere back to the last address that reaches its task', () => {
    expect(onboardingStepEntry('tools-review')).toBe('tools-import')
  })

  it('leaves a step its own address reaches where it is', () => {
    expect(onboardingStepEntry('simulator-attacker')).toBe('simulator-attacker')
  })

  it('keeps community help on the public games shelf', () => {
    const community = Object.values(ONBOARDING_UI).filter((step) => step.task === 'community')
    expect([...new Set(community.map((step) => step.page))]).toEqual(['home'])
  })

  it('gives every step a control of its own, so no prompt describes a whole screen', () => {
    const steps = Object.values(ONBOARDING_UI)
    const shared = onboardingTargets.filter((target) => steps.filter((step) => step.target === target).length !== 1)
    expect(shared).toEqual([])
  })
})

/** Every `advanceOnboarding` a screen makes, as the `from->to` edge it claims to walk. */
function advancesInSource() {
  return new Set(
    [...readSource().matchAll(/advanceOnboarding\('[a-z-]+', '([a-z-]+)', '([a-z-]+)'\)/g)].map((match) => `${match[1]}->${match[2]}`),
  )
}

/** Every marker a screen writes, so a renamed target cannot silently point the guide at nothing. */
function markersInSource() {
  const found = new Map<string, number>()
  for (const match of readSource().matchAll(/\b(?:data-)?onboarding="([a-z][a-z-]*)"/g)) {
    const marker = match[1] ?? ''
    found.set(marker, (found.get(marker) ?? 0) + 1)
  }
  for (const match of readSource().matchAll(/\b(?:data-)?onboarding=\{[^}]*?'([a-z][a-z-]*)'[^}]*\}/g)) {
    const marker = match[1] ?? ''
    found.set(marker, (found.get(marker) ?? 0) + 1)
  }
  return found
}

/** Every screen and hook the guide can point at or be advanced from, read once as one string. */
function readSource() {
  const parts: string[] = []
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/(?<!\.test)\.tsx?$/.test(entry.name)) parts.push(readFileSync(path, 'utf8'))
    }
  }
  walk(join(import.meta.dirname, '..', '..'))
  walk(join(import.meta.dirname, '..', '..', '..', 'routes'))
  return parts.join('\n')
}

describe('onboarding targets', () => {
  const markers = markersInSource()

  it('marks every target a step points at', () => {
    expect([...onboardingTargets].filter((target) => !markers.has(target))).toEqual([])
  })

  it('knows every marker a screen writes', () => {
    expect([...markers.keys()].filter((marker) => !(onboardingTargets as readonly string[]).includes(marker))).toEqual([])
  })

  /**
   * One marker per target, except where one control is drawn in two shapes: the picker
   * a phone opens from its own button, the filters and results Discover and
   * Tournament lists each draw for the same guide, New battle and the Set up beside Home's first list, and the public game Home shows a
   * visitor in its public shelf and a player in Friends and public games.
   */
  it('marks one control per target, except where a screen draws that control two ways', () => {
    expect([...markers].filter(([, count]) => count > 1).toSorted(([left], [right]) => left.localeCompare(right))).toEqual([
      ['create-battle', 2],
      ['discover-filters', 2],
      ['discover-results', 2],
      ['home-public', 2],
      ['league-table', 2],
      ['roster-picker', 2],
    ])
  })

  it('moves the guide on from a control that handles its own press', () => {
    const edges = new Set(Object.entries(ONBOARDING_UI).map(([id, step]) => `${id}->${step.next ?? ''}`))
    edges.add('tools-review->tools-input')
    // Set up on Home already has its list, so it opens the battle without asking what is being played.
    edges.add('battle-start->battle-setup-size')
    expect([...advancesInSource()].filter((advance) => !edges.has(advance))).toEqual([])
  })

  it('wires up every step a press rather than an address moves on', () => {
    const pressed = Object.entries(ONBOARDING_UI).filter(
      ([, step]) => step.next && !step.nextLabel && ONBOARDING_UI[step.next].page === step.page,
    )
    const advances = advancesInSource()
    expect(pressed.filter(([id, step]) => !advances.has(`${id}->${step.next ?? ''}`)).map(([id]) => id)).toEqual([])
  })
})

describe('onboarding focus', () => {
  afterEach(() => vi.unstubAllGlobals())

  const withStoredFocus = (entries: Record<string, string>) => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => entries[key] ?? null })
  }

  it('reads the step stored for that account', () => {
    withStoredFocus({ [onboardingFocusStorageKey('alice')]: JSON.stringify({ task: 'roster', step: 'roster-picker' }) })
    expect(storedOnboardingFocus('alice')).toEqual({ task: 'roster', step: 'roster-picker' })
  })

  it('ignores a step stored for another account', () => {
    withStoredFocus({ [onboardingFocusStorageKey('alice')]: JSON.stringify({ task: 'roster', step: 'roster-picker' }) })
    expect(storedOnboardingFocus('bob')).toBeUndefined()
  })

  it('ignores a step that does not belong to its task', () => {
    withStoredFocus({ [onboardingFocusStorageKey('alice')]: JSON.stringify({ task: 'friend', step: 'roster-picker' }) })
    expect(storedOnboardingFocus('alice')).toBeUndefined()
  })

  it('ignores a step this release does not have', () => {
    withStoredFocus({ [onboardingFocusStorageKey('alice')]: JSON.stringify({ task: 'tournament', step: 'sealed-event-start' }) })
    expect(storedOnboardingFocus('alice')).toBeUndefined()
  })

  it('ignores storage a different release wrote', () => {
    withStoredFocus({ [onboardingFocusStorageKey('alice')]: '{"task":' })
    expect(storedOnboardingFocus('alice')).toBeUndefined()
  })

  it('advances only the step that is currently focused', () => {
    expect(
      nextOnboardingFocus({ task: 'roster', step: 'roster-picker' }, { task: 'roster', from: 'roster-picker', to: 'roster-list' }),
    ).toEqual({ task: 'roster', step: 'roster-list' })
  })

  it('ignores ordinary actions outside the focused guide step', () => {
    const focus = { task: 'friend', step: 'friend-start' } as const
    expect(nextOnboardingFocus(focus, { task: 'roster', from: 'roster-picker', to: 'roster-list' })).toBe(focus)
  })

  it('moves on when the player reaches the next step’s page', () => {
    expect(focusAfterOnboardingNavigation({ task: 'roster-tools', step: 'tools-review' }, 'roster')).toEqual({
      task: 'roster-tools',
      step: 'tools-finished',
    })
  })

  it('waits for the page it is expecting', () => {
    const focus = { task: 'roster-tools', step: 'tools-review' } as const
    expect(focusAfterOnboardingNavigation(focus, 'friends')).toBe(focus)
  })

  it('leaves a step whose successor shares its page to the control that opens it', () => {
    const focus = { task: 'friend', step: 'friend-start' } as const
    expect(focusAfterOnboardingNavigation(focus, 'friends')).toBe(focus)
  })
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { OfferedPatrol } from '../../../core/combatPatrol'
import { factionIndexQuery, meQuery } from '../../queries'
import { NewRosterPage } from './NewRosterPage'
import type { RosterSetupFaction } from './RosterSetupDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const patrol = (name: string): OfferedPatrol => ({ id: `combat-patrol:${name}`, name, units: 3, models: 5 })
const faction = (id: string, displayName: string, patrols: OfferedPatrol[]): RosterSetupFaction => ({
  id,
  slug: id,
  name: displayName,
  displayName,
  icon: null,
  isDefault: true,
  detachments: [
    {
      id: `${id}.host`,
      slug: 'host',
      name: `${displayName} Host`,
      points: 1,
      dispositions: [{ id: 'reconnaissance', name: 'Reconnaissance' }],
    },
  ],
  ...(patrols.length ? { patrols } : {}),
})
const factions = [
  faction('custodes', 'Custodes', [patrol('talon'), patrol('wing')]),
  faction('orks', 'Orks', [patrol('ardmob')]),
  faction('knights', 'Knights', []),
]

const start = vi.fn()
const kept = vi.hoisted(() => ({ draft: null as { id: string } | null }))
vi.mock('./guestDraft', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./guestDraft')>()),
  // The page read its device before another tab kept a roster there.
  peekGuestDraft: () => null,
  readGuestDraft: () => kept.draft,
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}))
vi.mock('./newRoster', () => ({ useNewRoster: () => ({ start, pending: false, saveError: undefined }) }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  favouriteFactions: async () => [],
}))
vi.mock('../onboarding/GuideHelp', () => ({ GuideHelp: () => null }))

async function openPage() {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(meQuery().queryKey, null)
  client.setQueryData(factionIndexQuery().queryKey, { factions } as never)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <NewRosterPage limit={2000} />
      </QueryClientProvider>,
    ),
  )
  const labelled = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
  return {
    labelled,
    press: (label: string) => act(async () => labelled(label)!.click()),
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

it('starts a points list from its faction alone, once', async () => {
  start.mockClear()
  const { press, close } = await openPage()
  try {
    await press('Build Knights')
    // The page is leaving for the builder, so a second press starts nothing.
    await press('Build Orks')
    expect(start.mock.calls).toEqual([[{ catalogueId: 'knights', detachmentIds: [], limit: 2000 }]])
  } finally {
    await close()
  }
})

it.each([
  ['its only patrol', ['Build Orks'], { catalogueId: 'orks', detachmentIds: ['combat-patrol:ardmob'], limit: 0 }],
  [
    'the patrol chosen of several',
    ['Build Custodes', 'Select wing'],
    { catalogueId: 'custodes', detachmentIds: ['combat-patrol:wing'], limit: 0 },
  ],
])('starts a Combat Patrol with %s, from the factions that have one', async (_case, presses, started) => {
  start.mockClear()
  const { labelled, press, close } = await openPage()
  try {
    await press('Battle size: Strike Force')
    await vi.waitFor(() => expect(labelled('Combat Patrol')).not.toBeNull())
    await press('Combat Patrol')
    expect(labelled('Build Knights')).toBeNull()
    for (const label of presses) {
      expect(start).not.toHaveBeenCalled()
      await press(label)
    }
    expect(start.mock.calls).toEqual([[started]])
  } finally {
    await close()
  }
})

it('keeps the roster another tab made, rather than replacing it', async () => {
  start.mockClear()
  kept.draft = { id: 'built-elsewhere' }
  const { press, close } = await openPage()
  try {
    await press('Build Orks')
    expect(start).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('This device keeps one roster')
  } finally {
    kept.draft = null
    await close()
  }
})

it('counts every detachment a chapter can take, not only the ones on its own page', async () => {
  const chapter = factions[0]! as RosterSetupFaction & { references?: { detachments: number }[] }
  chapter.references = [{ detachments: 0 }]
  const { labelled, close } = await openPage()
  try {
    expect(labelled('Build Custodes')!.textContent).toBe('Custodes1 detachment')
  } finally {
    delete chapter.references
    await close()
  }
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { CombatPatrol } from '../../../core/combatPatrol'
import { meQuery } from '../../queries'
import { EMPTY_SETUP } from './guestDraft'
import { type RosterSetup, RosterSetupDialog, type RosterSetupFaction } from './RosterSetupDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const patrol = (name: string): CombatPatrol => ({
  id: `combat-patrol:${name}`,
  name,
  units: [{ id: 'lead', name: 'Captain', models: [{ name: 'Captain', count: 1, wargear: [] }] }],
  enhancements: [],
})
const faction = (id: string, displayName: string, patrols: CombatPatrol[]): RosterSetupFaction => ({
  id,
  slug: id,
  name: displayName,
  displayName,
  icon: null,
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

vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  faction: async ({ data }: { data: { catalogueId: string } }) => factions.find((each) => each.id === data.catalogueId) ?? null,
  favouriteFactions: async () => [],
  favouriteDetachments: async () => [],
  prepareFactionUnits: () => {},
}))

it('creates a Combat Patrol once one is chosen, and goes back to a points list that needs a Detachment', async () => {
  const saved: RosterSetup[] = []
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  // Signed in, so a Detachment's heart is a toggle and not a link that needs a router.
  client.setQueryData(meQuery().queryKey, { id: 'me', name: 'Vex' } as never)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterSetupDialog
          open
          mode="create"
          guest={false}
          onOpenChange={() => {}}
          factionOptions={factions.map(({ detachments: _detachments, patrols, ...option }) => ({ ...option, patrolNames: patrols }))}
          value={EMPTY_SETUP}
          hasUnits={false}
          onSave={(setup) => void saved.push(setup)}
        />
      </QueryClientProvider>,
    ),
  )
  const click = (element: HTMLElement | null | undefined) => act(async () => element!.click())
  const pick = async (select: string, name: string) => {
    await click(document.getElementById(select))
    await click([...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) => option.textContent?.includes(name)))
  }
  const create = () => document.querySelector<HTMLButtonElement>('[data-onboarding="setup-create"]')!
  const says = (text: string) => vi.waitFor(() => expect(document.body.textContent).toContain(text))
  const createWhen = async (enabled: boolean) => {
    await vi.waitFor(() => expect(create().disabled).toBe(!enabled))
    if (enabled) await click(create())
  }
  try {
    await pick('setup-size', 'Combat Patrol')
    await says('Choose a faction to see its Combat Patrols.')

    // One of several is the player's to choose.
    await pick('setup-faction', 'Custodes')
    await says('talon')
    await createWhen(false)
    await click(document.querySelector<HTMLElement>('[aria-label="Select wing"]'))
    await createWhen(true)

    // A faction's only one is chosen already, and one without any can't be created.
    await pick('setup-faction', 'Orks')
    await says('ardmob')
    await createWhen(true)
    await pick('setup-faction', 'Knights')
    await says('Knights has no Combat Patrol.')
    await createWhen(false)

    await pick('setup-faction', 'Orks')
    await says('ardmob')
    await pick('setup-size', 'Incursion')
    await says('Orks Host')
    await createWhen(false)

    expect(saved.map(({ catalogueId, detachmentIds, disposition, limit }) => ({ catalogueId, detachmentIds, disposition, limit }))).toEqual(
      [
        { catalogueId: 'custodes', detachmentIds: ['combat-patrol:wing'], disposition: null, limit: 0 },
        { catalogueId: 'orks', detachmentIds: ['combat-patrol:ardmob'], disposition: null, limit: 0 },
      ],
    )
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})

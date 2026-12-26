// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { EMPTY_SETUP } from './guestDraft'
import type { RosterDraft } from './rosterDraft'
import { type RosterSetup, RosterSetupDialog, type RosterSetupFaction } from './RosterSetupDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let finishVerifying = () => {}
const verified = new Promise<void>((resolve) => {
  finishVerifying = resolve
})
vi.mock('./rosterSetupReview', () => ({
  reviewRosterSetup: async (source: object, setup: RosterSetup) => ({ source, candidate: { ...source, ...setup } }),
  verifySetupReview: () => verified,
}))
vi.mock('./SetupConsequences', () => ({ SetupConsequences: () => null }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  favouriteFactions: async () => [],
  favouriteDetachments: async () => [],
  prepareFactionUnits: () => {},
}))

const faction: RosterSetupFaction = {
  id: 'new-rules',
  slug: 'orks',
  name: 'Orks',
  displayName: 'Orks',
  icon: null,
  // It takes no detachment, so its hearts need no router here.
  detachments: [],
  withoutDetachments: { dispositions: [{ id: 'take-and-hold', name: 'Take and Hold' }] },
}

it('converts as Keep the original stood when confirmed, and holds it still while saving', async () => {
  const onSave = vi.fn()
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterSetupDialog
          open
          mode="convert"
          sourceCatalogueId="old-rules"
          onOpenChange={() => {}}
          factionOptions={[faction]}
          initialFaction={faction}
          value={{ ...EMPTY_SETUP, catalogueId: faction.id }}
          hasUnits
          reviewSource={{ picks: [] } as unknown as RosterDraft}
          canKeepOriginal
          onSave={onSave}
        />
      </QueryClientProvider>,
    ),
  )
  const button = (label: string) => [...document.querySelectorAll('button')].find((each) => each.textContent === label)
  const keep = () => document.querySelector<HTMLElement>('[role="switch"]')
  // The control its label points at: happy-dom presses that again for a click on the switch itself, which no browser does.
  const pressKeep = () => press(document.querySelector<HTMLLabelElement>('label:has([role="switch"])')?.control)
  const press = (element: HTMLElement | null | undefined) => act(async () => element!.click())
  try {
    await press(button('Convert roster'))
    await vi.waitFor(() => expect(keep()).not.toBeNull())
    await pressKeep()
    expect(keep()!.getAttribute('aria-checked')).toBe('true')
    await press(button('Confirm changes'))
    await vi.waitFor(() => expect(button('Saving…')).toBeDefined())
    await pressKeep()
    expect(keep()!.getAttribute('aria-checked')).toBe('true')
    expect(onSave).not.toHaveBeenCalled()
    await act(async () => finishVerifying())
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(onSave.mock.calls[0]![2]).toEqual({ keepOriginal: true })
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { FrozenArmyRules } from '../../../core/commands'
import type { Army, Side } from '../../sides'
import { ArmyThreats } from './ArmyThreats'

vi.mock('posthog-js', () => ({ posthog: { capture: () => {} } }))
// The datasheets never load, as offline once a retired rules version has left the device's download.
vi.mock('../../queries', () => ({
  combatantDatasheetsQuery: () => ({ queryKey: ['datasheets'], queryFn: () => Promise.reject(new Error('unavailable')), retry: false }),
}))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const frozenRules: FrozenArmyRules = {
  faction: { id: 'retired~faction', slug: 'faction', name: 'Faction', displayName: 'Faction', icon: null, detachments: [] },
  stratagems: [],
  keywordRules: [],
  dataslate: null,
}

async function threatsText(frozen: boolean) {
  const container = document.createElement('div')
  document.body.replaceChildren(container)
  const root = createRoot(container)
  const army = {
    playerName: 'Opponent',
    roster: {
      name: 'Army',
      text: '',
      fieldedAt: 1,
      built: { catalogueId: 'retired~faction', revision: 'rev', limit: 1000, detachmentIds: [], picks: [{ entryId: 'squad' }], units: [] },
      ...(frozen ? { frozenRules } : {}),
    },
    units: [
      {
        key: '0-squad',
        entryId: 'squad',
        name: 'Squad',
        points: 100,
        models: 5,
        alive: 5,
        damage: 0,
        destroyed: false,
        formation: 'battlefield',
      },
    ],
  } as unknown as Army
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ArmyThreats army={army} side={{ index: 1 } as Side} />
      </QueryClientProvider>,
    ),
  )
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Threats from Opponent\'s army"]')!.click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  const text = document.body.textContent ?? ''
  await act(async () => root.unmount())
  return text
}

it('tells a retired army apart from a read that may work later when its datasheets fail', async () => {
  const retired = await threatsText(true)
  expect(retired).toContain("The datasheets for this army's retired rules version are no longer available.")
  expect(retired).not.toContain('Try again')
  expect(await threatsText(false)).toContain('The datasheets could not be loaded. Try again shortly.')
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Battle } from './battle'
import { EndPracticeBattleDialog } from './EndPracticeBattle'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The service: another device of the player's moved the battle on once, between the read and the first press.
const service = vi.hoisted(() => ({ seq: 4, moved: false, sent: [] as number[] }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  openBattle: async () => ({ kind: 'battle', view: { seq: service.seq } }),
  submit: async ({ data }: { data: { expectedSeq: number } }) => {
    if (!service.moved) Object.assign(service, { moved: true, seq: service.seq + 1 })
    service.sent.push(data.expectedSeq)
    return { result: { outcome: data.expectedSeq === service.seq ? 'appended' : 'stale', seq: service.seq }, screen: null }
  },
}))

it('says when the battle changed meanwhile, and ends it on the next press', async () => {
  const onClose = vi.fn()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <EndPracticeBattleDialog battle={{ token: 'battle' } as Battle} onClose={onClose} />
      </QueryClientProvider>,
    ),
  )
  const dialog = () => document.querySelector('[role="alertdialog"]')!
  const press = () =>
    act(async () => [...dialog().querySelectorAll('button')].find((button) => button.textContent === 'End practice battle')!.click())
  await press()
  await vi.waitFor(() => act(async () => expect(dialog().textContent).toContain('The battle changed while that was saving. Try again.')))
  expect(onClose).not.toHaveBeenCalled()
  await press()
  await vi.waitFor(() => act(async () => expect(onClose).toHaveBeenCalledOnce()))
  expect(service.sent).toEqual([4, 5])
  await act(async () => root.unmount())
})

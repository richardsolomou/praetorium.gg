// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { RosterTags } from '../../../core/rosterTags'
import { configureLocalRuntime } from '../../offline/localRuntime'
import { meKey } from '../../queries/queryKeys'
import { useRosterTags } from './RosterTags'

const saveTags = vi.hoisted(() => vi.fn())
vi.mock('../../functions', async (original) => ({
  ...(await original<typeof import('../../functions')>()),
  rosterTags: async () => ({ tagged: { roster: ['Casual', 'Tournament'] } }),
  changeRosterTags: saveTags,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function TagEdits({ ownerId }: { ownerId: string }) {
  const tags = useRosterTags(ownerId, undefined)
  return (
    <>
      <button type="button" onClick={() => tags.rename('Casual', 'Practice')}>
        Save name
      </button>
      <button type="button" onClick={() => tags.delete('Tournament')}>
        Confirm deletion
      </button>
      <output>{tags.error?.message}</output>
    </>
  )
}

it('refuses a confirmed deletion waiting behind a save when another account signs in', async () => {
  vi.useFakeTimers()
  let releaseFirstSave!: (tags: RosterTags) => void
  const firstSave = new Promise<RosterTags>((resolve) => {
    releaseFirstSave = resolve
  })
  saveTags.mockReturnValueOnce(firstSave)
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } })
  configureLocalRuntime(client, () => {})
  const container = document.createElement('div')
  const root = createRoot(container)
  const signIn = (ownerId: string) => {
    client.setQueryData(meKey(), { id: ownerId })
    root.render(
      <QueryClientProvider client={client}>
        <TagEdits ownerId={ownerId} />
      </QueryClientProvider>,
    )
  }
  const step = (work: () => void) =>
    act(async () => {
      work()
      await vi.runAllTimersAsync()
    })

  try {
    await step(() => signIn('alice'))
    const buttons = container.querySelectorAll('button')
    await step(() => buttons[0]!.click())
    await step(() => buttons[1]!.click())
    expect(saveTags).toHaveBeenCalledOnce()

    await step(() => signIn('bob'))
    await step(() => releaseFirstSave({ tagged: { roster: ['Practice', 'Tournament'] } }))

    expect(container.querySelector('output')?.textContent).toBe('Another account signed in, so that tag change was not saved.')
    expect(saveTags).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    client.clear()
    vi.useRealTimers()
  }
})

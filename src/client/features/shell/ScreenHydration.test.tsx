// @vitest-environment happy-dom
import { act, Suspense, useSyncExternalStore, useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AfterScreenHydrates, ScreenHydration } from './ScreenHydration'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('restores saved answers only once the screen has hydrated from the page the server drew', async () => {
  let saved: string | null = null
  const listeners = new Set<() => void>()
  // Reads its data as a React Query observer does: while hydrating, whatever the cache holds by then.
  const Screen = () => {
    const recent = useSyncExternalStore(
      (changed) => {
        listeners.add(changed)
        return () => listeners.delete(changed)
      },
      () => saved,
      () => saved,
    )
    return <main>{recent ? <section>{recent}</section> : null}</main>
  }
  const Restore = () => {
    useEffect(() => {
      saved = 'Recent simulations'
      for (const changed of listeners) changed()
    }, [])
    return null
  }
  const app = (
    <ScreenHydration>
      <AfterScreenHydrates>
        <Restore />
      </AfterScreenHydrates>
      <Suspense>
        <Screen />
      </Suspense>
    </ScreenHydration>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(app)
  const drawn = container.querySelector('main')
  const redrawn: unknown[] = []

  await act(async () => hydrateRoot(container, app, { onRecoverableError: (error) => redrawn.push(error) }))

  expect(redrawn).toEqual([])
  expect(container.querySelector('main')).toBe(drawn)
  expect(container.textContent).toBe('Recent simulations')
})

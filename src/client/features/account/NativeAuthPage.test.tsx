// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { NativeAuthPage } from './NativeAuthPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('clears the one-time token an older page left in the address, so copying the update page shares nothing', async () => {
  window.history.replaceState(null, '', '/native-auth?complete=true#id=exchange&token=one-time-token')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  await act(async () => root.render(<NativeAuthPage />))

  expect([window.location.pathname, window.location.search, window.location.hash]).toEqual(['/native-auth', '?complete=true', ''])
  expect(container.textContent).toContain('Update Praetorium to continue')
  await act(async () => root.unmount())
})

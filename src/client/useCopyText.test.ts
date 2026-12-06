// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { useExportText } from './useCopyText'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function ExportLabel() {
  const { native } = useExportText()
  return createElement('span', null, native ? 'Copy CSV' : 'Export CSV')
}

it('hydrates the server label in the app, whose shell sets the bridge before hydration, then shows the copy label', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(createElement(ExportLabel))
  expect(container.textContent).toBe('Export CSV')

  const recovered = vi.fn()
  window.PraetoriumNative = { bridgeVersion: 3 }
  try {
    await act(async () => {
      hydrateRoot(container, createElement(ExportLabel), { onRecoverableError: recovered })
    })
  } finally {
    delete window.PraetoriumNative
  }

  expect(recovered).not.toHaveBeenCalled()
  expect(container.textContent).toBe('Copy CSV')
})

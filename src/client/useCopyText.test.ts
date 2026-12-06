// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { downloadFile } from './downloadFile'
import { useExportText } from './useCopyText'

vi.mock('./downloadFile', () => ({ downloadFile: vi.fn() }))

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

it('copies in the app from a handler the hydration render made, which still holds the server label', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(createElement(ExportLabel))
  const handlers: ReturnType<typeof useExportText>['exportText'][] = []
  function FirstExport() {
    const { exportText, native } = useExportText()
    handlers.push(exportText)
    return createElement('span', null, native ? 'Copy CSV' : 'Export CSV')
  }
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  window.PraetoriumNative = { bridgeVersion: 3 }
  try {
    await act(async () => {
      hydrateRoot(container, createElement(FirstExport))
    })
    // React replays a tap that landed while hydrating with the handler of that render.
    await act(() => handlers[0]!('a,b', { name: 'export.csv', type: 'text/csv', operation: 'test_export' }))
  } finally {
    delete window.PraetoriumNative
  }

  expect(writeText).toHaveBeenCalledWith('a,b')
  expect(downloadFile).not.toHaveBeenCalled()
})

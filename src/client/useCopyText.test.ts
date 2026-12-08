// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { downloadFile } from './downloadFile'
import { useCopyText, useExportText } from './useCopyText'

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

it('keeps the clipboard for the latest copy anywhere in the app, so an earlier copy’s slow text never replaces it', async () => {
  // A browser without `ClipboardItem`, where each copy writes its text once it arrives and a paste reads the last one.
  let pasted = ''
  const writeText = async (text: string) => void (pasted = text)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  // Two copies in different parts of a page, such as a rounds export and a list's row.
  const renders: ReturnType<typeof useCopyText>[][] = []
  function Copies() {
    renders.push([useCopyText(), useCopyText()])
    return null
  }
  const copies = () => renders.at(-1)!
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(Copies)))
  const outcome = { failure: 'Copy failed. Try again.', operation: 'test_copy' }
  let answerRounds: (text: string) => void = () => {}
  let rounds!: Promise<boolean>
  let list!: Promise<boolean>
  // Both taps land before the page renders again, so no busy button can hold the second back.
  act(() => {
    rounds = copies()[0]!.copy(new Promise<string>((resolve) => (answerRounds = resolve)), outcome)
    list = copies()[1]!.copy(Promise.resolve('Iron Tide'), outcome)
  })
  await act(async () => {
    expect(await list).toBe(true)
  })
  expect(pasted).toBe('Iron Tide')
  expect(copies()[1]!.copied).toBe(true)

  await act(async () => {
    answerRounds('Round,Table')
    expect(await rounds).toBe(false)
  })
  expect(pasted).toBe('Iron Tide')
  expect(copies()[0]!.copied).toBe(false)
  expect(copies()[1]!.copied).toBe(true)
  act(() => root.unmount())
})

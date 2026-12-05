// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { BattleNote } from './BattleNote'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('focuses an open note again without clearing its draft', () => {
  const container = document.createElement('div')
  const pencil = document.createElement('button')
  document.body.append(pencil, container)
  const root = createRoot(container)
  const send = vi.fn()
  const onClose = vi.fn()
  const open = (focusRequest: number) =>
    act(() => root.render(<BattleNote focusRequest={focusRequest} pending={false} send={send} onClose={onClose} />))

  try {
    open(1)
    const editor = container.querySelector('textarea')!
    expect(document.activeElement).toBe(editor)
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, 'Keep this draft')
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })

    pencil.focus()
    open(2)
    expect(document.activeElement).toBe(editor)
    expect(editor.value).toBe('Keep this draft')
    act(() => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(send).toHaveBeenCalledWith({ kind: 'add-note', text: 'Keep this draft' })
  } finally {
    act(() => root.unmount())
    container.remove()
    pencil.remove()
  }
})

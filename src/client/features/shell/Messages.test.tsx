// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useCountedSheet } from '../../components/openSheets'
import { Messages } from './Messages'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Sheet({ open }: { open: boolean }) {
  useCountedSheet(open)
  return null
}

const root = createRoot(document.body.appendChild(document.createElement('div')))
beforeEach(() => void vi.useFakeTimers())
afterEach(async () => {
  await act(async () => root.render(null))
  vi.useRealTimers()
})
const show = (sheet: boolean, phone = true) =>
  act(async () =>
    root.render(
      <>
        <Messages phone={phone} />
        <Sheet open={sheet} />
      </>,
    ),
  )
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
/** Sonner tells of a message that ran out once React has drawn it gone, and on the frame after. */
const pass = async (ms: number) => {
  await advance(ms)
  await advance(100)
}
const say = async (message: string) => {
  toast(message, { duration: 10_000 })
  await pass(100)
}
const shown = () => [...document.querySelectorAll('[data-sonner-toast]')].map((each) => each.textContent)
const at = () => document.querySelector('[data-sonner-toaster]')?.getAttribute('data-y-position')

it('shows a phone’s messages at the top while a sheet is open, and at the foot of the page otherwise', async () => {
  await show(true)
  await say('Over the sheet')
  expect(at()).toBe('top')
  await pass(11_000)
  await show(false)
  await say('On the page')
  expect([shown(), at()]).toEqual([['On the page'], 'bottom'])
  await pass(11_000)
  await show(false, false)
  await say('On a computer')
  expect(at()).toBe('top')
  await pass(11_000)
})

it('leaves a message where it appeared as a sheet opens, so its time never starts again', async () => {
  await show(false)
  await say('On the page')
  await pass(9_000)
  await show(true)
  expect(at()).toBe('bottom')
  await pass(2_000)
  expect(shown()).toEqual([])
  await say('Over the sheet')
  expect(at()).toBe('top')
  await pass(11_000)
})

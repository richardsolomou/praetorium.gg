// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, expect, it } from 'vitest'
import { useCountedSheet } from '../../components/openSheets'
import { Messages } from './Messages'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Sheet({ open }: { open: boolean }) {
  useCountedSheet(open)
  return null
}

const root = createRoot(document.body.appendChild(document.createElement('div')))
afterEach(() => act(async () => root.unmount()))
const show = (sheet: boolean, phone = true) =>
  act(async () =>
    root.render(
      <>
        <Messages phone={phone} />
        <Sheet open={sheet} />
      </>,
    ),
  )
/** Sonner draws a message a moment after it is told. */
const settled = (work: () => void) =>
  act(async () => {
    work()
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
const at = () => document.querySelector('[data-sonner-toaster]')?.getAttribute('data-y-position')

it('shows a phone’s messages at the top while a sheet is open, and at the foot of the page otherwise', async () => {
  await show(false)
  await settled(() => toast('On the page'))
  expect(at()).toBe('bottom')
  await show(true)
  expect(at()).toBe('top')
  await show(false)
  expect(at()).toBe('bottom')
  await show(false, false)
  expect(at()).toBe('top')
})

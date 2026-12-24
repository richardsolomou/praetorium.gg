// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { VirtualRosterRows } from './VirtualRosterRows'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PHONE_ROW = 212
const rows = Array.from({ length: 100 }, (_, index) => `list-${index}`)

afterEach(() => {
  vi.restoreAllMocks()
  window.scrollTo(0, 0)
  document.body.replaceChildren()
})

/** Opens the list with the page at a scroll, and reads which rows are drawn and how much room is kept above them. */
async function open(scroll: number) {
  window.scrollTo(0, scroll)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <VirtualRosterRows rows={rows} rowKey={(row) => row}>
        {(row) => row}
      </VirtualRosterRows>,
    ),
  )
  const read = () => {
    const drawn = [...container.querySelectorAll<HTMLElement>('[data-roster-row]')]
    return { first: drawn[0]!.dataset.rosterRow, above: (drawn[0]!.parentElement as HTMLElement).style.paddingBlockStart }
  }
  const scrollTo = (top: number) =>
    act(async () => {
      window.scrollTo(0, top)
      window.dispatchEvent(new Event('scroll'))
    })
  return { read, scrollTo, leave: () => act(async () => root.unmount()) }
}

it('draws the rows it was left on when it opens again at the same scroll, however tall they were', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(PHONE_ROW)
  const list = await open(0)
  for (let top = 0; top <= 6000; top += 500) await list.scrollTo(top)
  const left = list.read()
  await list.leave()

  const again = await open(6000)
  expect(again.read()).toEqual(left)
  expect(left.above).toBe(`${Number(left.first!.slice('list-'.length)) * PHONE_ROW}px`)
  await again.leave()
})

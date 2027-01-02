// @vitest-environment happy-dom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NEEDS_DETACHMENTS } from '../../../shared/vsDataLegality'
import { RosterBuilderFooter } from './RosterBuilderFooter'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const alone = 'must be attached to a Bodyguard unit'
const errors = [
  { entryId: 'mek', entryName: 'Mek', message: alone, waivable: true as const },
  { entryId: 'painboy', entryName: 'Painboy', message: alone, waivable: true as const },
  { entryId: 'old', entryName: 'Old Squad', message: 'is not in this rules version' },
]
const onChooseDetachments = vi.fn<() => void>()
const footer = (waivedRules: string[], shown: ComponentProps<typeof RosterBuilderFooter>['errors'] = errors, hasUnits = true) =>
  act(async () =>
    root.render(
      <RosterBuilderFooter
        loading={false}
        over={false}
        illegal
        points={365}
        limit={2_000}
        outOfDate={false}
        unchecked={false}
        hasUnits={hasUnits}
        editable
        onAddUnits={() => {}}
        saveFailed={false}
        saving={false}
        onRetrySave={() => {}}
        onChooseDetachments={onChooseDetachments}
        errors={shown}
        waivedRules={waivedRules}
        unhandled={[]}
        frozen={false}
        waivers={[]}
      />,
    ),
  )

it('lists every broken rule while the list plays by the list rules', async () => {
  await footer([])
  expect(container.textContent).toContain(`Mek: ${alone}Painboy: ${alone}`)
  expect(container.textContent).not.toContain('broken rule')
})

it('folds the rules a list switched off into one count, and still shows what blocks it', async () => {
  await footer(['list-rules'])
  const together = `Mek and Painboy: ${alone}`
  expect(container.textContent).not.toContain(together)
  expect(container.textContent).toContain('Old Squad: is not in this rules version')
  const count = [...container.querySelectorAll('button')].find((button) => button.textContent === '1 broken rule')!
  await act(async () => count.click())
  expect(container.textContent).toContain(together)
})

it('opens the Detachment picker from the problem that asks for one', async () => {
  await footer([], [{ entryId: 'army', entryName: 'Army', message: NEEDS_DETACHMENTS }])
  const choose = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Choose detachments')!
  await act(async () => choose.click())
  expect(onChooseDetachments).toHaveBeenCalledOnce()
})

it('does not call a roster with no units illegal', async () => {
  await footer([], [{ entryId: 'army', entryName: 'Army', message: NEEDS_DETACHMENTS }], false)
  expect(container.textContent).not.toMatch(/not legal|needs one to three/i)
})

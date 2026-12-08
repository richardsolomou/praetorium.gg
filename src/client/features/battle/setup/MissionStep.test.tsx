// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { gameReferencesQuery } from '../../../queries'
import type { Side } from '../../../sides'
import { MissionAnswer } from './answers'
import { MissionStep } from './MissionStep'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DISPOSITIONS = [
  { id: 'take-and-hold', name: 'Take and Hold' },
  { id: 'purge-the-foe', name: 'Purge the Foe' },
]
const CHOOSE = 'Choose a Force Disposition to set the primary.'
const WAITING = 'Waiting for the other side’s Force Disposition.'
const NO_MISSION = 'No mission for this matchup.'

/** A side offering both dispositions, with only what the Mission step reads. */
const side = (index: number, disposition: string | null) =>
  ({
    index,
    armies: [{ playerName: index ? 'Bob' : 'Alice' }],
    disposition,
    dispositionChoices: DISPOSITIONS.map((entry) => entry.id),
    mission: null,
  }) as unknown as Side

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function render(node: ReactNode) {
  const client = new QueryClient()
  client.setQueryData(gameReferencesQuery().queryKey, { dispositions: DISPOSITIONS } as never)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>))
  cleanup = async () => {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
  return container
}

async function renderStep(sides: Side[]) {
  const send = vi.fn()
  const container = await render(
    <MissionStep
      sides={sides}
      send={send}
      configure={vi.fn()}
      busy={false}
      twists={[]}
      twistId={null}
      twistPrimaryId={null}
      twistPrimaries={false}
      sharedPrimaryOwed={false}
      primaryCardFor={() => undefined}
      onRead={vi.fn()}
    />,
  )
  const panels = [...container.querySelectorAll('fieldset')].map((fieldset) => fieldset.parentElement!)
  const button = (panel: Element, name: string) => panel.querySelector<HTMLButtonElement>(`button[aria-label^="Play ${name} for"]`)!
  return { send, panels, button }
}

it('asks each undecided side for its Force Disposition instead of saying the matchup has no mission', async () => {
  const { send, panels, button } = await renderStep([side(0, null), side(1, null)])
  expect(panels).toHaveLength(2)
  for (const panel of panels) {
    expect(panel.textContent).toContain(CHOOSE)
    expect(panel.textContent).not.toContain(NO_MISSION)
    for (const name of ['Take and Hold', 'Purge the Foe']) {
      expect(button(panel, name).getAttribute('aria-pressed')).toBe('false')
      expect(button(panel, name).className).not.toContain('opacity-70')
    }
  }
  await act(async () => button(panels[0]!, 'Purge the Foe').click())
  expect(send).toHaveBeenCalledExactlyOnceWith({ kind: 'set-side-disposition', side: 0, disposition: 'purge-the-foe' })
})

it('tells a decided side it waits on the other while the other is still asked to choose', async () => {
  const { panels, button } = await renderStep([side(0, 'take-and-hold'), side(1, null)])
  const [decided, undecided] = panels as [Element, Element]
  expect(decided.textContent).toContain(WAITING)
  expect(button(decided, 'Take and Hold').getAttribute('aria-pressed')).toBe('true')
  expect(button(decided, 'Purge the Foe').className).toContain('opacity-70')
  expect(undecided.textContent).toContain(CHOOSE)
})

it('says the matchup has no mission only once both sides have chosen', async () => {
  const { panels } = await renderStep([side(0, 'take-and-hold'), side(1, 'purge-the-foe')])
  for (const panel of panels) {
    expect(panel.textContent).toContain(NO_MISSION)
    expect(panel.textContent).not.toContain(WAITING)
  }
})

it('summarises an undecided side as needing its choice and a decided one as waiting on its opponent', async () => {
  const nameDisposition = (id: string | null | undefined) => DISPOSITIONS.find((entry) => entry.id === id) ?? null
  const container = await render(
    <>
      <p data-side="0">
        <MissionAnswer side={side(0, null)} nameDisposition={nameDisposition} />
      </p>
      <p data-side="1">
        <MissionAnswer side={side(1, 'purge-the-foe')} nameDisposition={nameDisposition} />
      </p>
    </>,
  )
  const undecided = container.querySelector('[data-side="0"]')!
  expect(undecided.textContent).toBe('Choose a Force Disposition')
  expect(undecided.querySelector('.text-bone')).not.toBeNull()
  expect(container.querySelector('[data-side="1"]')!.textContent).toBe('Waiting on opponentPurge the Foe')
})

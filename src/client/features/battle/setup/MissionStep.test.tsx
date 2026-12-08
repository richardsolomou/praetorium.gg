// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { reduceBattle, type Command } from '../../../../core/battle'
import { ALICE, BOB, log, NAMES } from '../../../../core/battle.fixtures'
import { battleView } from '../../../../core/battleView'
import { type gameReferencesQuery, type QueryData } from '../../../queries'
import { sides } from '../../../sides'
import { dispositionWaits, MissionAnswer } from './answers'
import { MissionStep } from './MissionStep'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DISPOSITIONS = [
  { id: 'take-and-hold', name: 'Take and Hold', text: null },
  { id: 'purge-the-foe', name: 'Purge the Foe', text: null },
]
const REFERENCES: NonNullable<QueryData<typeof gameReferencesQuery>> = {
  dispositions: DISPOSITIONS,
  packs: [],
  secondaries: [],
  deployments: [],
}
const CHOOSE = 'Choose a Force Disposition to set the primary.'
const WAITING = 'Waiting for the other side’s Force Disposition.'
const NO_MISSION = 'No mission for this matchup.'
const NOT_CHOSEN = 'Primary not chosen yet.'

/** A list whose detachments offer both dispositions and which has not picked one. */
const army = (name: string): Command => ({
  kind: 'attach-roster',
  roster: {
    name,
    text: name,
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: null,
      disposition: null,
      dispositions: DISPOSITIONS.map((entry) => entry.id),
      units: [],
    },
  },
})

/** Alice and Bob with their lists in, then each side's disposition the log records. */
function battle(...picks: { side: number; disposition: string }[]) {
  const state = reduceBattle(
    [ALICE, BOB],
    log(
      [ALICE, army('Necrons')],
      [BOB, army('Orks')],
      ...picks.map(({ side, disposition }): [string, Command] => [side ? BOB : ALICE, { kind: 'set-side-disposition', side, disposition }]),
    ),
  )
  const seated = sides(battleView({ token: 'test' }, NAMES, state, ALICE))
  return { table: seated, wait: dispositionWaits(seated.filter((side) => side.dispositionChoices.length > 1 && !side.disposition)) }
}

type Battle = ReturnType<typeof battle>

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function render(node: ReactNode) {
  const client = new QueryClient()
  // The key gameReferencesQuery reads; its double-wrapped options lose the DataTag setQueryData would infer from.
  client.setQueryData(['game-references'], REFERENCES)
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

async function renderStep({ table, wait }: Battle, sharedPrimaryOwed = false) {
  const send = vi.fn()
  const container = await render(
    <MissionStep
      sides={table}
      send={send}
      configure={vi.fn()}
      busy={false}
      twists={[]}
      twistId={null}
      twistPrimaryId={null}
      twistPrimaries={false}
      sharedPrimaryOwed={sharedPrimaryOwed}
      dispositionWait={wait}
      primaryCardFor={() => undefined}
      onRead={vi.fn()}
    />,
  )
  return {
    send,
    // One line per side, in seating order, above its Force Disposition choice.
    lines: () => [...container.querySelectorAll('p')].map((line) => line.textContent),
    legends: () => [...container.querySelectorAll('fieldset > legend')].map((legend) => legend.textContent),
    button: (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!,
  }
}

it.each([false, true])(
  'asks each undecided side for its Force Disposition before anything else, sharedPrimaryOwed=%s',
  async (sharedPrimaryOwed) => {
    const { send, lines, legends, button } = await renderStep(battle(), sharedPrimaryOwed)
    expect(lines()).toEqual([CHOOSE, CHOOSE])
    expect(lines()).not.toContain(NO_MISSION)
    expect(lines()).not.toContain(NOT_CHOSEN)
    expect(legends()).toEqual(['Force Disposition for Alice', 'Force Disposition for Bob'])
    for (const label of ['Play Take and Hold for Alice', 'Play Purge the Foe for Alice', 'Play Take and Hold for Bob']) {
      expect(button(label).getAttribute('aria-pressed')).toBe('false')
    }
    await act(async () => button('Play Purge the Foe for Alice').click())
    expect(send).toHaveBeenCalledExactlyOnceWith({ kind: 'set-side-disposition', side: 0, disposition: 'purge-the-foe' })
  },
)

it('tells a decided side it waits on the other while the other is still asked to choose', async () => {
  const { lines, button } = await renderStep(battle({ side: 0, disposition: 'take-and-hold' }))
  expect(lines()).toEqual([WAITING, CHOOSE])
  expect(button('Play Take and Hold for Alice').getAttribute('aria-pressed')).toBe('true')
  expect(button('Play Purge the Foe for Alice').getAttribute('aria-pressed')).toBe('false')
  expect(button('Play Take and Hold for Bob').getAttribute('aria-pressed')).toBe('false')
})

const named = (id: string | null | undefined) => DISPOSITIONS.find((entry) => entry.id === id) ?? null

/** Each side's Mission answer, one per row, with its value and detail as separate lines. */
async function answers({ table, wait }: Battle) {
  const container = await render(
    <ul>
      {table.map((side) => (
        <li key={side.index}>
          <MissionAnswer side={side} dispositionWait={wait(side)} nameDisposition={named} />
        </li>
      ))}
    </ul>,
  )
  return [...container.querySelectorAll('li')].map((row) => [...row.querySelectorAll('span')].map((line) => line.textContent))
}

it('says the matchup has no mission only once both sides have chosen', async () => {
  const chosen = battle({ side: 0, disposition: 'take-and-hold' }, { side: 1, disposition: 'purge-the-foe' })
  const { lines } = await renderStep(chosen)
  expect(lines()).toEqual([NO_MISSION, NO_MISSION])
  await cleanup?.()
  expect(await answers(chosen)).toEqual([
    ['No mission yet', 'Take and Hold'],
    ['No mission yet', 'Purge the Foe'],
  ])
})

it('summarises an undecided side as needing its choice and a decided one as waiting on its opponent', async () => {
  expect(await answers(battle({ side: 1, disposition: 'purge-the-foe' }))).toEqual([
    ['Choose a disposition'],
    ['Waiting on opponent', 'Purge the Foe'],
  ])
})

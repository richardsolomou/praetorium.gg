// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type Command, reduceBattle } from '../../../../core/battle'
import { ALICE, builtRoster, log, NAMES, PLAYERS } from '../../../../core/battle.fixtures'
import { battleView } from '../../../../core/battleView'
import { datasheetFixture } from '../../../../core/datasheet.fixtures'
import { sides } from '../../../sides'
import { ReservesStep } from './ReservesStep'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ combatantDatasheetsRead: vi.fn() }))
vi.mock('../../../functions', async (importOriginal) => ({ ...(await importOriginal<object>()), ...service }))

const SQUAD = 'Battle Sisters Squad'
const splitsUnit = { selectors: ['BATTLE SISTERS SQUAD'], oneHalfKeeps: ['Cherub'] }
const main = { capacity: 6, carries: 'INFANTRY' }
const transportCapacity = { main, instead: null, conditions: [], pools: [], alternatives: [], excluded: [], space: [] }

/** A squad of ten the list tells no models apart in, beside two transports that split it. */
function army() {
  const command = builtRoster('Sisters', [SQUAD, 'Immolator', 'Immolator'], { models: 1 }) as Extract<Command, { kind: 'attach-roster' }>
  const built = command.roster.built!
  const [squad, ...transports] = built.units
  built.units = [
    { ...squad!, entryId: 'sisters', models: 10, keywords: ['INFANTRY', 'BATTLE SISTERS SQUAD'] },
    ...transports.map((transport) => ({ ...transport, entryId: 'immolator', transport: true, transportCapacity, splitsUnit })),
  ]
  built.picks = [{ entryId: 'sisters' }, { entryId: 'immolator' }, { entryId: 'immolator' }]
  return command
}
const combatant = (abilities: string[]) => ({
  selected: datasheetFixture({ abilities: abilities.map((name) => ({ id: name, name, description: null, kind: 'datasheet' })) }),
})

let sent: Command[]
let host: HTMLElement
let root: ReturnType<typeof createRoot>

function Setup() {
  const [commands, setCommands] = useState<Command[]>([army()])
  const state = reduceBattle(PLAYERS, log(...commands.map((command) => [ALICE, command] as [string, Command])))
  const view = battleView({ token: 'sample' }, NAMES, state, ALICE)
  const send = (command: Command) => {
    sent.push(command)
    setCommands((current) => [...current, command])
  }
  return <ReservesStep view={view} sides={sides(view)} send={send} problem={null} sentFrom={null} onSent={() => {}} />
}

beforeEach(async () => {
  sent = []
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.resetAllMocks()
})

const mount = () =>
  act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TooltipProvider>
          <Setup />
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  )
const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name)
const press = (name: string, within?: ParentNode) => act(async () => button(name, within)!.click())
const choice = (label: string) => host.querySelector(`fieldset[aria-label="${label}"]`)

it('waits for the unit’s abilities, then sends the transport and the half that keeps the Cherub, and opens a change on both', async () => {
  let answer: (read: unknown) => void = () => {}
  service.combatantDatasheetsRead.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  await mount()
  await press(`Split ${SQUAD}`)
  expect([button('Split unit')!.disabled, choice('Keeps the Cherub')]).toEqual([true, null])
  await act(async () => answer({ answer: [combatant(['Cherub']), null, null], fallback: false, pending: false }))
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(button('Split unit')!.disabled).toBe(false)
  })
  await press('Immolator #2', choice('Transport')!)
  await press('Other half', choice('Keeps the Cherub')!)
  await press('Split unit')
  const split = { transportKey: 'u2', models: [5], joined: [], keeps: 2 }
  expect(sent).toEqual([{ kind: 'split-unit', unitKey: 'u0', split, playerId: ALICE }])

  await press(`Change models in ${SQUAD}, half 1`)
  await press('Save')
  expect(sent.at(-1)).toEqual(sent[0])
  await press(`Rejoin ${SQUAD}, half 1`)
  expect(button(`Split ${SQUAD}`)).toBeDefined()
})

it('asks nothing about an ability the unit lacks, and refuses uneven halves until they are even or it is cancelled', async () => {
  service.combatantDatasheetsRead.mockResolvedValue({ answer: [combatant([]), null, null], fallback: false, pending: false })
  await mount()
  await press(`Split ${SQUAD}`)
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(button('Split unit')!.disabled).toBe(false)
  })
  expect(choice('Keeps the Cherub')).toBeNull()
  await press(`Fewer ${SQUAD} in the Immolator`)
  expect([button('Split unit')!.disabled, host.textContent?.includes('The halves must be 5 and 5 models.')]).toEqual([true, true])
  await press('Cancel')
  expect([button('Cancel'), sent]).toEqual([undefined, []])
})

it('still asks which half keeps the ability when the unit’s datasheet can’t be read', async () => {
  service.combatantDatasheetsRead.mockRejectedValue(new Error('offline'))
  await mount()
  await press(`Split ${SQUAD}`)
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(choice('Keeps the Cherub')).not.toBeNull()
  })
  await press('Split unit')
  expect(sent).toMatchObject([{ split: { models: [5], keeps: 1 } }])
})

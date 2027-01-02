// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, type ReactNode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { type Command, reduceBattle } from '../../../../core/battle'
import { ALICE, BOB, builtRoster, log, NAMES, PLAYERS } from '../../../../core/battle.fixtures'
import { battleView } from '../../../../core/battleView'
import { datasheetFixture } from '../../../../core/datasheet.fixtures'
import type { UnitSplit } from '../../../../core/unitSplit'
import { battleQuery } from '../../../queries'
import { sides } from '../../../sides'
import { useCommand } from '../useCommand'
import { ReservesStep } from './ReservesStep'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ combatantDatasheetsRead: vi.fn(), submit: vi.fn() }))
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

/** `practice` plays Bob's place from Alice's device. */
const viewOf = (commands: Command[], viewer = ALICE, practice = false) =>
  battleView(
    { token: 'sample' },
    NAMES,
    reduceBattle(PLAYERS, log(...commands.map((command) => [ALICE, command] as [string, Command])), undefined, practice ? [BOB] : []),
    viewer,
  )

let sent: Command[]
let host: HTMLElement
let root: ReturnType<typeof createRoot>

function Setup({ start = army(), viewer, practice }: { start?: Command; viewer?: string; practice?: boolean }) {
  const [commands, setCommands] = useState<Command[]>([start])
  const view = viewOf(commands, viewer, practice)
  const send = (command: Command) => {
    sent.push(command)
    setCommands((current) => [...current, command])
  }
  return <ReservesStep view={view} sides={sides(view)} busy={false} send={send} problem={null} sentFrom={null} onSent={() => {}} />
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

const mount = (shown: ReactNode = <Setup />, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <TooltipProvider>{shown}</TooltipProvider>
      </QueryClientProvider>,
    ),
  )
const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent) === name)
const press = (name: string, within?: ParentNode) => act(async () => button(name, within)!.click())
const choice = (label: string) => host.querySelector(`fieldset[aria-label="${label}"]`)

it('explains an excluded saved reserve plan once and offers the unit for redeployment after the roll', async () => {
  const defenders = builtRoster('Defenders', ['Aegis Defence Line', 'Infantry'])
  Object.assign(defenders.roster.built.units[0]!, {
    startingReservesExcluded: true,
    plannedStart: { formation: 'strategic-reserves' },
  })
  const show = (...commands: Command[]) => {
    const view = viewOf([defenders, ...commands])
    return mount(
      <ReservesStep view={view} sides={sides(view)} busy={false} send={() => {}} problem={null} sentFrom={null} onSent={() => {}} />,
    )
  }
  await show()
  expect(button('Hold back: Aegis Defence Line')).toBeUndefined()
  expect(button('Hold back: Infantry')?.disabled).toBe(false)
  expect(host.textContent?.match(/this unit cannot start in Strategic Reserves/g)).toHaveLength(1)

  await show({ kind: 'set-first-turn', firstPlayerId: ALICE })
  expect(button('Hold back: Aegis Defence Line')?.disabled).toBe(false)
  expect(host.textContent).not.toContain('this unit cannot start in Strategic Reserves')
})

it('redeploys a planned unit from its player’s own note into full reserves, and says it is outside the limit', async () => {
  const start = builtRoster('Necrons', ['Immortals', 'Warriors', 'Lychguard'])
  start.roster.built.strategicReserveLimit = 100
  Object.assign(start.roster.built.units[0]!, { points: 100, formation: 'strategic-reserves', deployed: false })
  Object.assign(start.roster.built.units[1]!, { points: 90, plannedStart: { formation: 'strategic-reserves', redeploys: true } })
  await mount(<Setup start={start} viewer={BOB} />)
  expect(button('Redeploy Warriors')).toBeUndefined()
  await mount(<Setup key="own" start={start} />)
  expect(button('Hold back: Warriors')?.disabled).toBe(true)
  await press('Redeploy Warriors')
  expect(sent).toEqual([{ kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves', redeploys: true, playerId: ALICE }])
  expect(button('Redeploy Warriors')).toBeUndefined()
  expect(host.querySelector('[data-reserve-unit="Warriors"]')?.textContent).toContain('Redeployed, outside the limit')
  expect(host.textContent).toContain('100/100 reserve points')
})

it('redeploys any unit on the table from one menu, which goes once the first turn is rolled', async () => {
  const start = builtRoster('Necrons', ['Immortals', 'Warriors'])
  await mount(<Setup start={start} />)
  await press('Redeploy a unit')
  const item = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) => each.textContent === 'Warriors')
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(item()).toBeDefined()
  })
  await act(async () => item()!.click())
  expect(sent).toEqual([{ kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves', redeploys: true, playerId: ALICE }])

  const view = viewOf([start, { kind: 'set-first-turn', firstPlayerId: ALICE }])
  await mount(
    <ReservesStep view={view} sides={sides(view)} busy={false} send={() => {}} problem={null} sentFrom={null} onSent={() => {}} />,
  )
  expect(button('Redeploy a unit')).toBeUndefined()
})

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

/** The squad's row, or its first half's once split. */
const squadRow = () => host.querySelector(`[data-reserve-unit="${SQUAD}"], [data-reserve-unit="${SQUAD}, half 1"]`)!
const focused = () => document.activeElement?.getAttribute('aria-label')

it('puts the focus back on the button that opened the panel, however it closes', async () => {
  service.combatantDatasheetsRead.mockResolvedValue({ answer: [combatant([]), null, null], fallback: false, pending: false })
  await mount()
  await press(`Split ${SQUAD}`)
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(button('Split unit')!.disabled).toBe(false)
  })
  await press('Cancel')
  expect(focused()).toBe(`Split ${SQUAD}`)
  await press(`Split ${SQUAD}`)
  await press('Split unit')
  expect(focused()).toBe(`Change models in ${SQUAD}, half 1`)
  await act(async () => (document.activeElement as HTMLElement).blur())
  await press(`Change models in ${SQUAD}, half 1`)
  await press('Save')
  expect(focused()).toBe(`Change models in ${SQUAD}, half 1`)
  // The button pressed goes with the halves, so the focus goes to the one that splits the unit again.
  await press(`Rejoin ${SQUAD}, half 1`)
  expect(focused()).toBe(`Split ${SQUAD}`)
})

it('keeps the focus on the half that moves under its transport', async () => {
  const start = army()
  const built = start.roster.built!
  const [squad, ...transports] = built.units
  // The squad can Deep Strike only without the captain who joined it.
  built.units = [
    { ...squad!, formationOptions: ['deep-strike'] },
    ...transports.map((transport) => ({ ...transport, splitsUnit: { selectors: splitsUnit.selectors } })),
    { key: 'u3', name: 'Captain', entryId: 'captain', points: 80, models: 1, attachedTo: 'u0', keywords: ['INFANTRY'] },
  ]
  built.picks = [...built.picks!, { entryId: 'captain', attachedTo: 0 }]
  await mount(<Setup start={start} />)
  const list = () => squadRow().closest('fieldset, section')!.getAttribute('aria-label')
  expect(list()).toBe('Battlefield')
  await press(`Split ${SQUAD}`)
  await press('Other half', choice('Captain')!)
  await press('Split unit')
  expect([list(), focused()]).toEqual(['Embarked in Immolator #1', `Change models in ${SQUAD}, half 1`])
})

describe('a split the service doesn’t take', () => {
  const split: UnitSplit = { transportKey: 'u1', models: [5], joined: [], keeps: 1 }
  const splitUnit = (over: Partial<UnitSplit> | null): Command => ({
    kind: 'split-unit',
    unitKey: 'u0',
    split: over && { ...split, ...over },
    playerId: ALICE,
  })
  const screen = (commands: Command[]) => ({ kind: 'battle' as const, view: viewOf(commands) })
  const row = squadRow

  /** The step as the battle page draws it, its presses sent to the service. */
  function Table() {
    const { data } = useQuery({ ...battleQuery('sample'), enabled: false })
    const { view } = data as ReturnType<typeof screen>
    const [sentFrom, setSentFrom] = useState<string | null>(null)
    const { send, problem, pending } = useCommand('sample', view.seq)
    return (
      <ReservesStep
        view={view}
        sides={sides(view)}
        busy={pending}
        send={send}
        problem={problem?.text ?? null}
        sentFrom={sentFrom}
        onSent={setSentFrom}
      />
    )
  }
  const openTable = (commands: Command[]) => {
    service.combatantDatasheetsRead.mockResolvedValue({ answer: [combatant(['Cherub']), null, null], fallback: false, pending: false })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(battleQuery('sample').queryKey, screen(commands) as never)
    return mount(<Table />, client)
  }
  const answers = (result: object, commands: Command[]) => service.submit.mockResolvedValueOnce({ result, screen: screen(commands) })
  const said = (text: string) =>
    vi.waitFor(async () => {
      await act(async () => {})
      expect(row().textContent).toContain(text)
    })
  const ready = (name: string) =>
    vi.waitFor(async () => {
      await act(async () => {})
      expect(button(name)?.disabled).toBe(false)
    })
  const command = () => service.submit.mock.lastCall![0].data.command

  it('leaves the unit whole with the refusal on its row, and sends the split again', async () => {
    await openTable([army()])
    answers({ outcome: 'refused', reason: 'that transport already split another unit' }, [army()])
    await press(`Split ${SQUAD}`)
    await ready('Split unit')
    await press('Split unit')
    await said('That transport already split another unit.')
    expect([button('Cancel'), focused()]).toEqual([undefined, `Split ${SQUAD}`])

    answers({ outcome: 'appended' }, [army(), splitUnit({})])
    await press(`Split ${SQUAD}`)
    await ready('Split unit')
    await press('Split unit')
    await ready(`Rejoin ${SQUAD}, half 1`)
    expect([command(), row().textContent?.includes('already split')]).toEqual([splitUnit({}), false])
  })

  it('shows the split another device made first, and opens the next change on it', async () => {
    await openTable([army(), splitUnit({})])
    answers({ outcome: 'stale' }, [army(), splitUnit({}), splitUnit({ transportKey: 'u2' })])
    await press(`Change models in ${SQUAD}, half 1`)
    await ready('Save')
    await press('Other half', choice('Keeps the Cherub')!)
    await press('Save')
    await said('That choice didn’t save. Choose it again.')
    expect(command()).toEqual(splitUnit({ keeps: 2 }))
    await press(`Change models in ${SQUAD}, half 1`)
    await ready('Save')
    expect(button('Immolator #2', choice('Transport')!)!.getAttribute('aria-pressed')).toBe('true')
  })

  it('says a redeploy didn’t save when another device held the unit back first, as it then counts in the limit', async () => {
    const start = army()
    start.roster.built!.units[0]!.plannedStart = { formation: 'strategic-reserves', redeploys: true }
    await openTable([start])
    answers({ outcome: 'stale' }, [start, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves', playerId: ALICE }])
    await press(`Redeploy ${SQUAD}`)
    await said('That choice didn’t save. Choose it again.')
    expect(command()).toMatchObject({ unitKey: 'u0', redeploys: true })
  })

  it('keeps both halves when a rejoin is refused', async () => {
    await openTable([army(), splitUnit({})])
    answers({ outcome: 'refused', reason: 'a unit is split or rejoined before the first-turn roll' }, [army(), splitUnit({})])
    await press(`Rejoin ${SQUAD}, half 1`)
    await said('A unit is split or rejoined before the first-turn roll.')
    expect([command(), host.querySelectorAll(`[data-reserve-unit^="${SQUAD}, half"]`).length]).toEqual([splitUnit(null), 2])
  })

  it.each([
    { what: 'split', before: [army()], same: splitUnit({}), presses: [`Split ${SQUAD}`, 'Split unit'], after: `Rejoin ${SQUAD}, half 1` },
    {
      what: 'rejoin',
      before: [army(), splitUnit({})],
      same: splitUnit(null),
      presses: [`Rejoin ${SQUAD}, half 1`],
      after: `Split ${SQUAD}`,
    },
  ])('says nothing when another device made the same $what first', async ({ before, same, presses, after }) => {
    await openTable(before)
    answers({ outcome: 'stale' }, [...before, same])
    for (const name of presses) {
      await ready(name)
      await press(name)
    }
    await ready(after)
    expect([command(), row().textContent?.includes('didn’t save')]).toEqual([same, false])
  })
})

it('offers a starting plan to its own player alone, places it with one press, and tells them what did not fit', async () => {
  const planned = army()
  const [squad, ride, other] = planned.roster.built!.units
  // The squad of ten never fits a transport of six.
  squad!.plannedStart = { formation: 'embarked', transportKey: ride!.key }
  other!.plannedStart = { formation: 'strategic-reserves' }
  await mount(<Setup key="opponent" start={planned} viewer={BOB} />)
  expect([button('Use starting plan'), host.textContent.includes('starting plan')]).toEqual([undefined, false])

  await mount(<Setup key="owner" start={planned} />)
  await press('Use starting plan')
  expect(sent).toEqual([{ kind: 'use-starting-plan', placements: [{ unitKey: other!.key, formation: 'strategic-reserves' }] }])
  expect(button('Use starting plan')).toBeUndefined()
  expect(host.textContent).toContain(`${SQUAD} starts on the battlefield: your plan puts it in Immolator #1, but`)

  // Moved since by its player, who needs no word of it.
  await press(`Hold back: ${SQUAD}`)
  expect(host.textContent).not.toContain('your plan puts it')
})

it('offers the plan of the list a player brought for the other side, and places it on that army', async () => {
  const planned = army()
  const other = planned.roster.built!.units[2]!
  other.plannedStart = { formation: 'strategic-reserves' }
  await mount(<Setup start={{ ...planned, playerId: BOB }} practice />)
  await press('Use starting plan')
  expect(sent).toEqual([
    { kind: 'use-starting-plan', placements: [{ unitKey: other.key, formation: 'strategic-reserves' }], playerId: BOB },
  ])
  expect(button('Use starting plan')).toBeUndefined()
})

// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { reduceBattle, type Command } from '../../../../core/battle'
import { ALICE, BOB, log, NAMES, roster } from '../../../../core/battle.fixtures'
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
  detachmentPacks: [],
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

type Entry = [player: string, command: Command]

/** The player who sends a command: a side's disposition comes from that side. */
const entry = (command: Command): Entry => [command.kind === 'set-side-disposition' && command.side ? BOB : ALICE, command]

/** Alice and Bob with their lists in, then each side's disposition the log records. */
const battle = (
  picks: { side: number; disposition: string }[] = [],
  lists: { alice: Command; bob: Command } = { alice: army('Necrons'), bob: army('Orks') },
): Entry[] => [
  [ALICE, lists.alice],
  [BOB, lists.bob],
  ...picks.map(({ side, disposition }) => entry({ kind: 'set-side-disposition', side, disposition })),
]

/** The sides as Alice sees them, folded from the log. */
const seat = (entries: readonly Entry[]) => sides(battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log(...entries)), ALICE))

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

/** The Mission step over a battle that folds each command it sends into its log, as the live battle does. */
function Table({ start, sharedPrimaryOwed }: { start: readonly Entry[]; sharedPrimaryOwed: boolean }) {
  const [entries, setEntries] = useState(start)
  const table = seat(entries)
  return (
    <MissionStep
      sides={table}
      send={(command) => setEntries((before) => [...before, entry(command)])}
      configure={vi.fn()}
      busy={false}
      twists={[]}
      twistId={null}
      twistPrimaryId={null}
      twistPrimaries={false}
      sharedPrimaryOwed={sharedPrimaryOwed}
      dispositionWait={dispositionWaits(table)}
      primaryCardFor={() => undefined}
      onRead={vi.fn()}
    />
  )
}

async function renderStep(start: readonly Entry[], sharedPrimaryOwed = false) {
  const container = await render(<Table start={start} sharedPrimaryOwed={sharedPrimaryOwed} />)
  /** A side's column, found by the heading that names it for screen readers. */
  const column = (name: string) => {
    const heading = [...container.querySelectorAll('[role="heading"], h1, h2, h3, h4, h5, h6')].find((node) => node.textContent === name)
    if (!heading) throw new Error(`No column for ${name}`)
    // Climb to the widest ancestor that still names only this side, so wrapping the heading never breaks the lookup.
    const other = name === 'Alice' ? 'Bob' : 'Alice'
    const namesOther = (element: Element) => element.textContent?.includes(other) ?? false
    let node: Element = heading
    while (node.parentElement && !namesOther(node.parentElement)) node = node.parentElement
    return node
  }
  /** A side's Force Disposition choice, found by its legend. */
  const group = (name: string) => {
    const fieldset = [...container.querySelectorAll('fieldset')].find(
      (candidate) => candidate.querySelector('legend')?.textContent === `Force Disposition for ${name}`,
    )
    if (!fieldset) throw new Error(`No Force Disposition choice for ${name}`)
    return fieldset
  }
  const pressed = (name: string, disposition: string) => {
    const button = group(name).querySelector<HTMLButtonElement>(`button[aria-label="Play ${disposition} for ${name}"]`)
    if (!button) throw new Error(`No ${disposition} for ${name}`)
    return button.getAttribute('aria-pressed')
  }
  return {
    text: (name: string) => column(name).textContent ?? '',
    pressed,
    play: (name: string, disposition: string) =>
      act(async () => group(name).querySelector<HTMLButtonElement>(`button[aria-label="Play ${disposition} for ${name}"]`)!.click()),
  }
}

it.each([false, true])(
  'asks each undecided side for its Force Disposition before anything else, sharedPrimaryOwed=%s',
  async (sharedPrimaryOwed) => {
    const { text, pressed } = await renderStep(battle(), sharedPrimaryOwed)
    for (const name of ['Alice', 'Bob']) {
      expect(text(name)).toContain(CHOOSE)
      expect(text(name)).not.toContain(NO_MISSION)
      expect(text(name)).not.toContain(NOT_CHOSEN)
      for (const disposition of ['Take and Hold', 'Purge the Foe']) expect(pressed(name, disposition)).toBe('false')
    }
  },
)

it('plays a chosen Force Disposition and leaves the side waiting on the other while the other is still asked', async () => {
  const { text, pressed, play } = await renderStep(battle())
  await play('Alice', 'Purge the Foe')
  expect(pressed('Alice', 'Purge the Foe')).toBe('true')
  expect(pressed('Alice', 'Take and Hold')).toBe('false')
  expect(text('Alice')).toContain(WAITING)
  expect(text('Alice')).not.toContain(CHOOSE)
  expect(text('Bob')).toContain(CHOOSE)
  expect(pressed('Bob', 'Purge the Foe')).toBe('false')
})

it('asks the side that owes a choice without telling a text-only list it waits', async () => {
  const { text, pressed } = await renderStep(battle([], { alice: roster('Legacy text'), bob: army('Orks') }))
  expect(text('Bob')).toContain(CHOOSE)
  expect(pressed('Bob', 'Take and Hold')).toBe('false')
  expect(text('Alice')).not.toContain(WAITING)
  expect(text('Alice')).toContain(NO_MISSION)
})

const named = (id: string | null | undefined) => DISPOSITIONS.find((candidate) => candidate.id === id) ?? null

/** Each side's Mission answer, as the text its row reads. */
async function answers(entries: readonly Entry[]) {
  const table = seat(entries)
  const wait = dispositionWaits(table)
  const container = await render(
    <ul>
      {table.map((side) => (
        <li key={side.index} data-side={side.index}>
          <MissionAnswer side={side} dispositionWait={wait(side)} nameDisposition={named} />
        </li>
      ))}
    </ul>,
  )
  return (index: number) => container.querySelector(`[data-side="${index}"]`)?.textContent ?? ''
}

it('says the matchup has no mission only once both sides have chosen', async () => {
  const chosen = battle([
    { side: 0, disposition: 'take-and-hold' },
    { side: 1, disposition: 'purge-the-foe' },
  ])
  const { text } = await renderStep(chosen)
  expect(text('Alice')).toContain(NO_MISSION)
  expect(text('Bob')).toContain(NO_MISSION)
  await cleanup?.()
  const row = await answers(chosen)
  expect(row(0)).toContain('No mission yet')
  expect(row(0)).toContain('Take and Hold')
  expect(row(0)).not.toContain('Waiting on opponent')
  expect(row(1)).toContain('No mission yet')
  expect(row(1)).toContain('Purge the Foe')
  expect(row(1)).not.toContain('Waiting on opponent')
})

it('summarises an undecided side as needing its choice and a decided one as waiting on its opponent', async () => {
  const row = await answers(battle([{ side: 1, disposition: 'purge-the-foe' }]))
  expect(row(0)).toBe('Choose a disposition')
  expect(row(1)).toContain('Waiting on opponent')
  expect(row(1)).toContain('Purge the Foe')
})

it('summarises a text-only list as having no mission yet, not as waiting on its opponent', async () => {
  const row = await answers(battle([], { alice: roster('Legacy text'), bob: army('Orks') }))
  expect(row(0)).toBe('No mission yet')
  expect(row(1)).toBe('Choose a disposition')
})

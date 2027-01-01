// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Deployment, TerrainLayout } from '../../../contracts/terrain'
import { reduceBattle, type Command, type Secondary } from '../../../core/battle'
import { battleClock } from '../../../core/battleClock'
import { ALICE, BOB, builtRoster, CAROL, log, NAMES, turns } from '../../../core/battle.fixtures'
import { battleView } from '../../../core/battleView'
import { stratagemSchema } from '../../../core/commands'
import type { MissionAward } from '../../../core/scoring'
import { textFactsOfVsData } from '../../../shared/vsDataEffects'
import { deploymentsQuery, gameReferencesQuery, terrainReferencesQuery } from '../../queries'
import { writeStoredValue } from '../../storedValue'
import { battleMatchupIds } from './battlefieldLayout'
import { Tracker } from './Tracker'
import type { SendCommand } from './useCommand'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ detachmentRules: vi.fn(), gameReferences: vi.fn(), playBothSides: vi.fn() }))
vi.mock('../../functions', async (importOriginal) => ({ ...(await importOriginal<object>()), ...service }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))

const RULES = { core: [], stratagems: [], detachments: [], enhancements: [], written: [], keywordRules: [] }
const deployment = (id: string, name: string): Deployment => ({
  id,
  name,
  description: null,
  zones: [],
  attackerTerritory: null,
  objectives: [],
})
const before = deployment('crucible-before-the-revision', 'Crucible of Battle')
const after = deployment('crucible', 'Search and Destroy')
// A layout a revision moved from the deployment the battle chose it with to another.
const layout: TerrainLayout = {
  id: 'layout-1',
  name: 'Layout 1',
  description: null,
  matchupId: 'reconnaissance-vs-reconnaissance',
  variant: null,
  deploymentId: after.id,
  pieces: [],
  geometry: { board: { width: 44, height: 60 }, areas: [] },
}
const award: MissionAward = {
  vp: 5,
  per: null,
  max: null,
  mode: 'fixed',
  group: null,
  criteria: 'Held.',
  trigger: { timing: 'end-of-turn', phase: null, playerTurn: null, roundMin: null, roundMax: null },
}
const card = (key: string): Secondary => ({ key, name: key, awards: [award] })
const deck = [card('alpha'), card('beta')]
const mission = { id: 'mission', name: 'Mission', deploymentIds: [after.id] }
const pack = { id: 'pack', name: 'Pack', twists: [], fixedSecondaryCap: null, missions: [{ ...mission, card: card('mission') }] }

type Entries = [string, Command][]
const configure: Extract<Command, { kind: 'configure-battle' }> = {
  kind: 'configure-battle',
  limit: 2000,
  missionPackId: pack.id,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: 2,
  places: [1, 1],
  clockLimitMinutes: null,
}
const armies: Entries = [
  [ALICE, configure],
  [ALICE, builtRoster('Ours', ['Plague Marines'])],
  [BOB, builtRoster('Theirs', ['Plague Marines'])],
]
type Prep = Extract<Command, { kind: 'set-prep' }>
const prep = (over: Partial<Prep> = {}): Prep => ({
  kind: 'set-prep',
  stratagems: [],
  secondaries: [],
  secondaryDeck: deck,
  primary: card('mission'),
  secondaryMode: 'tactical',
  ...over,
})
const later: Entries = [...armies, [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }]]

let unmount = async () => {}
beforeEach(() => {
  service.detachmentRules.mockResolvedValue(RULES)
  // Never answers, for a page still loading the mission packs; every other test is given them.
  service.gameReferences.mockReturnValue(new Promise(() => {}))
})
afterEach(async () => {
  await unmount()
  // Toasts are kept outside React, so one left open would show in the next test file on this worker.
  toast.dismiss()
  vi.resetAllMocks()
  // Stored values stay in memory whatever `localStorage` holds, so clear both.
  for (const kind of ['reminder-moment', 'reminders']) writeStoredValue(`praetorium.${kind}.test`, null)
  localStorage.clear()
})

/** Renders the battle page, as Alice unless told otherwise. Ticks are appended as they are made; `show` swaps in the battle as the service answers once a command is appended. */
async function renderBattle(
  start: Entries,
  {
    players = [ALICE, BOB],
    playerSides,
    viewer = ALICE,
    packsLoaded = true,
  }: { players?: string[]; playerSides?: number[]; viewer?: string; packsLoaded?: boolean } = {},
) {
  const names = [...NAMES, { id: CAROL, name: 'Carol' }].filter(({ id }) => players.includes(id))
  const battle = (entries: Entries) => ({
    view: battleView({ token: 'test' }, names, reduceBattle(players, log(...entries), playerSides), viewer, null, {
      missions: [mission, mission],
    }),
    clock: battleClock(players, log(...entries)),
  })
  const sent: Command[] = []
  const asked: Parameters<SendCommand>[1][] = []
  const first = battle(start)
  let entries = start
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(deploymentsQuery().queryKey, [before, after])
  client.setQueryData(terrainReferencesQuery(battleMatchupIds(first.view)).queryKey, { layouts: [layout], templates: [] })
  const references = {
    dispositions: [{ id: 'reconnaissance', name: 'Reconnaissance', text: null }],
    packs: [pack],
    detachmentPacks: [],
    secondaries: deck,
    deployments: [],
  }
  if (packsLoaded) client.setQueryData(gameReferencesQuery().queryKey, references as never)
  let setShown: (shown: typeof first) => void = () => {}
  const showLog = (next: Entries) => {
    entries = next
    setShown(battle(next))
  }
  function Page() {
    const [shown, set] = useState(first)
    setShown = set
    return (
      <TooltipProvider>
        <Tracker
          view={shown.view}
          clock={shown.clock}
          missions={[0, 1].map((side) => ({ side, mission: mission as never }))}
          send={(command, options) => {
            sent.push(command)
            asked.push(options)
            if (command.kind === 'set-setup-checked') showLog([...entries, [viewer, command]])
          }}
          attachRoster={async () => true}
          pending={false}
          problem={null}
        />
        <Toaster />
      </TooltipProvider>
    )
  }
  const router = createRouter({ routeTree: createRootRoute({ component: Page }), history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  unmount = async () => {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
    unmount = async () => {}
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name)
  return {
    sent,
    /** Answers the latest press, as the device showing its result or the service does. */
    answer: (reply: (options: NonNullable<Parameters<SendCommand>[1]>) => void) => act(async () => reply(asked.at(-1)!)),
    show: (next: Entries) => act(async () => showLog(next)),
    /** The battle as it stands with what another player appended. */
    adds: (...more: Entries) => act(async () => showLog([...entries, ...more])),
    button,
    press: (name: string) => act(async () => button(name)!.click()),
    open: (row: string) => act(async () => document.querySelector<HTMLButtonElement>(`[data-setup-row="${row}"] button`)!.click()),
    /** Lets answers and navigation land until `check` holds. */
    settles: (check: () => void) => vi.waitFor(() => act(async () => check()), { timeout: 5_000 }),
    page: () => document.body.textContent ?? '',
  }
}

it('explains an excluded saved reserve plan once and offers the unit for redeployment after the roll', async () => {
  const army = builtRoster('Defenders', ['Aegis Defence Line', 'Infantry'])
  Object.assign(army.roster.built.units[0]!, {
    startingReservesExcluded: true,
    plannedStart: { formation: 'strategic-reserves' },
  })
  const { page, adds, settles } = await renderBattle([armies[0]!, [ALICE, army], armies[2]!])
  const hold = (name: string) => document.querySelector<HTMLButtonElement>(`[aria-label="Hold back: ${name}"]`)
  await act(async () => document.querySelector<HTMLButtonElement>('[data-setup-row="reserves"] button:not([aria-pressed])')!.click())
  await settles(() => expect(hold('Infantry')?.disabled).toBe(false))
  expect(hold('Aegis Defence Line')).toBeNull()
  expect(page().match(/this unit cannot start in Strategic Reserves/g)).toHaveLength(1)

  await adds([ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }])
  await settles(() => expect(hold('Aegis Defence Line')?.disabled).toBe(false))
  expect(page()).not.toContain('this unit cannot start in Strategic Reserves')
})

it('lets a battle start by hand when an army’s rules don’t load, and deals its cards once they do', async () => {
  service.detachmentRules.mockRejectedValue(new Error('down'))
  const { sent, button, open, press, settles, page } = await renderBattle(armies)
  await settles(() => expect(page()).toContain('The armies’ rules didn’t load'))
  expect(button('Start battle')?.disabled).toBe(false)
  expect(sent).toEqual([])

  await open('missions')
  await settles(() => expect(button('Try again')).toBeDefined())
  service.detachmentRules.mockResolvedValue(RULES)
  await press('Try again')
  // Both sides' cards are recorded, and Start battle waits for them.
  await settles(() => expect(sent.map((command) => command.kind)).toEqual(['set-prep', 'set-prep']))
  expect(button('Start battle')?.disabled).toBe(true)
})

it('records live and missed unit-rule Stratagems at the cost paid on the board', async () => {
  const fire = 'core.fire-overwatch'
  const record = 'ability:test.inescapable-death'
  const army = builtRoster('Ours', ['Hexmark Destroyer'])
  army.roster.built.units[0]!.stratagemRules = [
    {
      key: fire,
      record,
      ability: 'Inescapable Death',
      cp: { set: 0 },
      limit: 'turn',
      armyLimit: true,
      otherUses: 'ignored',
      friendly: { withinInches: 6, recipientKeywords: ['TEST KEYWORD'], excludedKeywords: ['VEHICLE'] },
    },
  ]
  const { sent, adds, press, settles, page } = await renderBattle([
    [ALICE, configure],
    [ALICE, army],
    [BOB, builtRoster('Theirs', ['Plague Marines'])],
    [
      ALICE,
      prep({
        secondaryMode: 'fixed',
        secondaries: deck,
        stratagems: [{ key: fire, name: 'Fire Overwatch', cp: 1, limit: 'phase', phases: ['movement'], turn: 'opponent-turn' }],
      }),
    ],
    [BOB, prep({ secondaryMode: 'fixed', secondaries: deck })],
    [BOB, { kind: 'begin-battle', firstPlayerId: BOB }],
    ...turns(1, BOB),
    [ALICE, { kind: 'adjust-cp', delta: 1 }],
    [ALICE, { kind: 'use-stratagem', key: fire }],
  ])
  const find = async (selector: string, label?: string) => {
    const target = () =>
      [...document.querySelectorAll<HTMLElement>(selector)].find((element) => label === undefined || element.textContent?.includes(label))
    await settles(() => expect(target()).toBeDefined())
    return target()!
  }
  const click = async (selector: string, label?: string) => {
    const element = await find(selector, label)
    await act(async () => element.click())
  }
  await click('[aria-label="Fire Overwatch options"]')
  const range = 'Friendly TEST KEYWORD units within 6″ except VEHICLE'
  expect((await find('[role="menuitem"]', 'Inescapable Death')).textContent).toContain(range)
  const otherCosts = await find('[role="menuitem"]', 'Other CP costs')
  await act(async () => {
    otherCosts.focus()
    otherCosts.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  await click('[role="menuitem"]:not([aria-disabled="true"])', 'Use for 1 CP')
  const attributed = { kind: 'use-stratagem', key: fire, playerId: ALICE, cp: 1, ruleUse: { record, unitKey: 'u0' } }
  expect(sent.at(-1)).toEqual(attributed)

  // The live use wasn't saved. Move to Shooting and record it at the earlier moment instead.
  await adds(...turns(1, BOB))
  await click('[aria-label="Battle options"]')
  await click('[role="menuitem"]', 'Record a missed action')
  await click('#missed-stratagem')
  await click('[role="option"]', 'Fire Overwatch')
  await click('#missed-stratagem-rule')
  expect((await find('[role="option"]', 'Inescapable Death')).textContent).toContain(range)
  await click('[role="option"]', 'Inescapable Death')
  await click('[aria-label="More command points"]')
  expect(page()).toContain('Fire Overwatch for 1 CP using Inescapable Death')
  await click('#missed-stratagem-rule')
  await click('[role="option"]', 'Standard use')
  expect(page()).not.toContain('using Inescapable Death')
  await click('#missed-stratagem-rule')
  await click('[role="option"]', 'Inescapable Death')
  expect(page()).toContain('Fire Overwatch for 0 CP using Inescapable Death')
  await click('[aria-label="More command points"]')
  await press('Record missed action')
  expect(sent.at(-1)).toEqual({
    ...attributed,
    missed: { round: 1, phase: 'movement', turn: BOB },
  })
})

it('holds Start battle on a layout a revision moved, until the table uses the updated layout or clears it', async () => {
  const moved: Entries = [
    ...armies,
    [ALICE, prep()],
    [BOB, prep()],
    [ALICE, { kind: 'set-battlefield', patternId: before.id, terrainLayoutId: layout.id }],
  ]
  const { sent, show, button, open, press, settles, page } = await renderBattle(moved)
  await settles(() => expect(page()).toContain('The battlefield layout changed. Choose it again to start.'))
  expect(button('Start battle')?.disabled).toBe(true)

  await open('battlefield')
  await settles(() => expect(button('Use the updated layout')).toBeDefined())
  await press('Use the updated layout')
  expect(sent.at(-1)).toEqual({ kind: 'set-battlefield', patternId: after.id, terrainLayoutId: layout.id })
  await show([...moved, [ALICE, sent.at(-1)!]])
  expect(button('Start battle')?.disabled).toBe(false)

  await show(moved)
  expect(button('Start battle')?.disabled).toBe(true)
  await press('Clear battlefield')
  expect(sent.at(-1)).toEqual({ kind: 'set-deployment', patternId: null })
  await show([...moved, [ALICE, sent.at(-1)!]])
  expect(button('Start battle')?.disabled).toBe(false)
})

it('deals both sides’ missions only by the press that asks for it, whatever was owed or kept by hand before', async () => {
  const short: Entries = [...later, [ALICE, prep({ secondaryMode: 'fixed', secondaries: deck.slice(0, 1), primary: null })]]
  const { sent, show, button, press, settles, page } = await renderBattle(short)
  await settles(() => expect(button('Settle it now')).toBeDefined())
  expect(button('Deal mission cards')).toBeUndefined()
  await press('Settle it now')
  await settles(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Secondary missions'))

  await show([...short, [ALICE, prep({ secondaryMode: 'fixed', secondaries: deck, primary: null })]])
  await press('Keep scoring by hand')
  expect(button('Deal mission cards')).toBeUndefined()
  expect(page()).toContain('Scoring by hand')
  await press('Deal them instead')
  await settles(() => expect(button('Deal mission cards')).toBeDefined())
  expect(sent).toEqual([])

  await press('Deal mission cards')
  expect(sent).toMatchObject([
    { kind: 'set-prep', secondaryMode: 'fixed', primary: { key: 'mission' }, deals: { playerId: BOB, primary: { key: 'mission' } } },
  ])
})

it('leaves starting with open places to the player who opened the battle', async () => {
  const waiting: Entries = [[ALICE, { ...configure, places: [2, 1], playerCount: 3, teamBattle: true }]]
  const { button, settles, page } = await renderBattle(waiting, { viewer: BOB })
  await settles(() => expect(page()).toContain('Whoever opened the battle fills the open places, then it can start.'))
  expect(button('Start battle')?.disabled).toBe(true)
})

it('never says a battle plays no mission pack, nor offers only that, while the packs load', async () => {
  const { open, settles, page } = await renderBattle([[ALICE, configure]], { players: [ALICE], packsLoaded: false })
  const row = () => document.querySelector('[data-setup-row="pack"]')?.textContent
  await settles(() => expect(row()).toContain('Loading…'))
  await open('pack')
  await settles(() => expect(page()).toContain('Loading the mission packs…'))
  expect(page()).not.toContain('You score by hand: enter VP and CP')
})

it('says when a press on the opponent’s card fails', async () => {
  service.playBothSides.mockRejectedValue(new Error('Nobody else can join.'))
  const { press, button, settles } = await renderBattle(armies.slice(0, 2), { players: [ALICE] })
  await settles(() => expect(button('Track here')).toBeDefined())
  await press('Track here')
  await settles(() => expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Nobody else can join'))
  expect(button('Track here')?.disabled).toBe(false)
})

it('goes back to the checklist once every side is tracked on this device', async () => {
  service.playBothSides.mockResolvedValue(null)
  const { open, settles, page } = await renderBattle([[ALICE, configure]], { players: [ALICE] })
  const dialog = () => document.querySelector('[role="dialog"]')
  const track = () => [...(dialog()?.querySelectorAll('button') ?? [])].find((row) => row.textContent?.startsWith('Track on this device'))
  await open('place-1')
  await settles(() => expect(track()).toBeDefined())
  await act(async () => track()!.click())
  await settles(() => expect(dialog()).toBeNull())
  expect(page()).toContain('Set up the battle')
})

it('keeps a part that can’t be answered yet in its place, with nothing to press', async () => {
  const { settles } = await renderBattle([[ALICE, configure]], { players: [ALICE] })
  const battlefield = () => document.querySelector('[data-setup-row="battlefield"]')
  await settles(() => expect(battlefield()).not.toBeNull())
  expect(battlefield()!.querySelector('button')).toBeNull()
})

it('says by the folded settings when the armies make no one battle size', async () => {
  const smaller = builtRoster('Theirs', ['Plague Marines'])
  smaller.roster.built.limit = 1000
  const { settles } = await renderBattle([
    [ALICE, { ...configure, limit: null }],
    [ALICE, builtRoster('Ours', ['Plague Marines'])],
    [BOB, smaller],
  ])
  const summary = () => document.querySelector('[data-setup-fold="settings"] > summary')?.textContent
  await settles(() => expect(summary()).toContain('Choose lists that make one battle size'))
})

it('keeps a step the player ticks off in its place, done until another list is on the table', async () => {
  const { open, adds, settles, press } = await renderBattle(armies)
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>('[data-setup-checklist] [data-setup-row]')].map((row) => row.dataset.setupRow)
  const left = () => document.querySelector('[data-start-battle]')!.textContent
  const first = rows()
  const count = Number(/(\d+) left/.exec(left())![1])

  await open('reserves')
  await settles(() => expect(document.querySelector<HTMLElement>('[data-setup-row="reserves"]')!.dataset.done).toBe('true'))
  expect(rows()).toEqual(first)
  expect(left()).toContain(`${count - 1} left`)

  // Its window ticks it off as its box does.
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[data-setup-row="deploy"] button')[1]!.click())
  await settles(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('0 of 1 placed'))
  const marks = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button[aria-label^="Mark all placed: "]')]
  await act(async () => marks()[0]!.click())
  // Leaving with one army still to go down keeps the step open.
  await press('Done')
  expect(left()).toContain(`${count - 1} left`)
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[data-setup-row="deploy"] button')[1]!.click())
  await settles(() => expect(marks()).toHaveLength(1))
  await act(async () => marks()[0]!.click())
  await press('Done')
  await settles(() => expect(left()).toContain(`${count - 2} left`))

  await adds([BOB, builtRoster('Another list', ['Plague Marines'])])
  await settles(() => expect(left()).toContain(`${count} left`))
})

it('keeps the question open when a start is refused, and closes it once for one that shows', async () => {
  // Its cards recorded, as the page holds Start battle until they are.
  const { answer, button, open, press, settles } = await renderBattle([...armies, [ALICE, prep()], [BOB, prep()]])
  const dialog = () => document.querySelector('[role="dialog"]')
  const starts = () => [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.startsWith('Start, '))
  await press('Start battle')
  await settles(() => expect(dialog()?.textContent).toContain('Who goes first?'))
  await act(async () => dialog()!.querySelector<HTMLButtonElement>('fieldset button')!.click())
  await settles(() => expect(starts()).toBeDefined())
  await act(async () => starts()!.click())
  await settles(() => expect(button('Starting…')?.disabled).toBe(true))
  await answer((options) => options.complete?.(false))
  expect(starts()?.disabled).toBe(false)

  await act(async () => starts()!.click())
  await answer((options) => options.shown?.())
  await settles(() => expect(dialog()).toBeNull())
  // Another dialog opened before the service answers is the player's, so the answer leaves it open.
  await open('size')
  await settles(() => expect(dialog()?.textContent).toContain('Battle size'))
  await answer((options) => options.complete?.(true))
  expect(dialog()?.textContent).toContain('Battle size')
})

it('leaves open the dialog a player went to after dismissing the question a start was sent from', async () => {
  const { answer, open, press, settles } = await renderBattle([...armies, [ALICE, prep()], [BOB, prep()]])
  const dialog = () => document.querySelector('[role="dialog"]')
  const starts = () => [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.startsWith('Start, '))
  await press('Start battle')
  await settles(() => expect(dialog()?.textContent).toContain('Who goes first?'))
  await act(async () => dialog()!.querySelector<HTMLButtonElement>('fieldset button')!.click())
  await settles(() => expect(starts()).toBeDefined())
  await act(async () => starts()!.click())
  await act(async () => dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Close"], [data-slot="dialog-close"]')!.click())
  await settles(() => expect(dialog()).toBeNull())
  await open('size')
  await settles(() => expect(dialog()?.textContent).toContain('Battle size'))
  await answer((options) => options.shown?.())
  expect(dialog()?.textContent).toContain('Battle size')
})

it('leaves deployment open with every unit placed until the player says it is done', async () => {
  const { open, press, settles } = await renderBattle(armies)
  const done = () => document.querySelector<HTMLElement>('[data-setup-row="deploy"]')!.dataset.done
  const units = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [data-unit-tick]')]
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[data-setup-row="deploy"] button')[1]!.click())
  await settles(() => expect(units()).toHaveLength(2))
  await act(async () => units()[0]!.click())
  expect(done()).toBe('false')
  await act(async () => units()[1]!.click())
  expect(done()).toBe('false')
  await press('Done')
  expect(done()).toBe('true')

  await open('deploy')
  expect(done()).toBe('false')
})

it('leaves the missions for the player to tick off once both armies are in', async () => {
  const { press, settles } = await renderBattle(armies)
  const missions = () => document.querySelector<HTMLElement>('[data-setup-row="missions"]')!
  await settles(() => expect(missions().textContent).toContain('Tactical'))
  expect(missions().dataset.done).toBe('false')
  await act(async () => missions().querySelectorAll('button')[1]!.click())
  await settles(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Secondary missions'))
  await press('Done')
  expect(missions().dataset.done).toBe('true')
})

it('takes a tick made early back as a unit comes up, and starts afresh for a list brought again', async () => {
  const { adds, settles } = await renderBattle(armies)
  const deploy = () => document.querySelector<HTMLElement>('[data-setup-row="deploy"]')!
  const units = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] [data-unit-tick]')]
  await act(async () => deploy().querySelectorAll('button')[1]!.click())
  await settles(() => expect(units()).toHaveLength(2))
  await act(async () => units()[0]!.click())
  await act(async () => deploy().querySelector('button')!.click())
  expect(deploy().dataset.done).toBe('true')
  await act(async () => units()[0]!.click())
  expect(deploy().dataset.done).toBe('false')

  for (const at of [0, 1]) await act(async () => units()[at]!.click())
  await act(async () => deploy().querySelector('button')!.click())
  expect(deploy().dataset.done).toBe('true')
  await adds([BOB, builtRoster('Theirs', ['Plague Marines'])])
  expect(deploy().dataset.done).toBe('false')
  expect(deploy().textContent).toContain('1 of 2 units placed')
})

const leaving = { moment: 'turn-end' as const, phase: null, turn: 'opponent-turn' as const }
/** Alice's list can put its units into reserves as Bob's turn ends, and Bob goes first. */
const reservesBattle = (): Entries => {
  const army = builtRoster('Ours', ['Ophydian Destroyers', 'Immortals'])
  const reminder = { key: 'phasing', ability: 'Hyperphasing', description: '', timings: [leaving], toReserves: { timings: [leaving] } }
  return [
    [ALICE, configure],
    [ALICE, { ...army, roster: { ...army.roster, reminders: [reminder] } }],
    [BOB, builtRoster('Theirs', ['Plague Marines'])],
    [ALICE, prep()],
    [BOB, prep({ secondaryMode: 'fixed', secondaries: deck })],
    [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
    ...turns(5, BOB),
  ]
}
/** Bob's turn passed and its scoring settled, which would otherwise be asked for ahead of Alice's draw. */
const passed: Entries = [...turns(1, BOB), [ALICE, { kind: 'settle-opponent-turn' }]]

it('asks again about the units that didn’t reach reserves, and holds the draw back until they are answered for', async () => {
  const start = reservesBattle()
  const { sent, answer, show, button, press, settles } = await renderBattle(start)
  const dialog = () => document.querySelector('[role="dialog"]')?.textContent ?? ''
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')]
  await settles(() => expect(dialog()).toContain('Units to reserves'))
  expect(button('Keep all')).toBeDefined()

  for (const at of [0, 1]) await act(async () => boxes()[at]!.click())
  await press('Move 2 to reserves')
  const moves = sent.filter((command) => command.kind === 'set-unit-formation')
  expect(moves.map(({ unitKey, formation }) => [unitKey, formation])).toEqual([
    ['u0', 'strategic-reserves'],
    ['u1', 'strategic-reserves'],
  ])
  // The first landed, then Bob passed the turn before the second could.
  const partly: Entries = [...start, [ALICE, moves[0]!], ...passed]
  await show(partly)
  await answer((options) => options.complete?.(false))
  await settles(() => expect(boxes()).toHaveLength(1))
  expect(dialog()).toContain('Immortals')
  expect(dialog()).not.toContain('secondary missions')

  // It is still ticked, so the same press sends it again.
  await press('Move 1 to reserves')
  expect(sent.at(-1)).toMatchObject({ kind: 'set-unit-formation', unitKey: 'u1' })
  await show([...partly, [ALICE, sent.at(-1)!]])
  await answer((options) => options.complete?.(true))
  await settles(() => expect(dialog()).toContain('secondary missions'))
})

it('closes the window for good once the picked units moved', async () => {
  const start = reservesBattle()
  const { sent, answer, show, press, settles } = await renderBattle(start)
  const dialog = () => document.querySelector('[role="dialog"]')?.textContent ?? ''
  await settles(() => expect(dialog()).toContain('Units to reserves'))
  await act(async () => document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!.click())
  await press('Move 1 to reserves')
  const moved: Entries = [...start, [ALICE, sent.at(-1)!]]
  await show(moved)
  await answer((options) => options.complete?.(true))
  await show([...moved, ...passed])
  await settles(() => expect(dialog()).toContain('secondary missions'))
  expect(dialog()).not.toContain('Units to reserves')
})

const opened = () => document.querySelector('[role="dialog"]')?.textContent ?? ''
const ticks = () => [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')]
const toReserves = (unitKey: string): [string, Command] => [
  ALICE,
  { kind: 'set-unit-formation', unitKey, formation: 'strategic-reserves', playerId: ALICE },
]
const arriving = (early: readonly string[]) => {
  const { built, ...list } = builtRoster('Ours', ['Ophydian Destroyers', 'Immortals']).roster
  const units = built.units.map((unit) => (early.includes(unit.key) ? { ...unit, arrivesEarly: true } : unit))
  return { kind: 'attach-roster' as const, roster: { ...list, built: { ...built, units } } }
}
/** Alice's two units start in reserves, and hers is the first turn; those of `early` may arrive in round 1. */
const waitingBattle = (over: Partial<Prep> = {}, early: readonly string[] = ['u0', 'u1']): Entries => [
  [ALICE, configure],
  [ALICE, arriving(early)],
  [BOB, builtRoster('Theirs', ['Plague Marines'])],
  [ALICE, prep({ secondaryMode: 'fixed', secondaries: deck, ...over })],
  [BOB, prep({ secondaryMode: 'fixed', secondaries: deck })],
  toReserves('u0'),
  toReserves('u1'),
  [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
]

it('asks who arrives as the Movement phase starts, and again about a unit that didn’t', async () => {
  const start: Entries = [...waitingBattle(), ...turns(1, ALICE)]
  const { sent, answer, show, press, settles } = await renderBattle(start)
  await settles(() => expect(opened()).toContain('Tick the units arriving this turn.'))
  for (const tick of ticks()) await act(async () => tick.click())
  await press('Bring in 2')
  const moves = sent.filter((command) => command.kind === 'set-unit-formation')
  expect(moves.map(({ unitKey, formation }) => [unitKey, formation])).toEqual([
    ['u0', 'battlefield'],
    ['u1', 'battlefield'],
  ])
  const partly: Entries = [...start, [ALICE, moves[0]!]]
  await show(partly)
  await answer((options) => options.complete?.(false))
  await settles(() => expect(ticks()).toHaveLength(1))
  expect(opened()).toContain('Immortals')

  await press('Bring in 1')
  await show([...partly, [ALICE, sent.at(-1)!]])
  await answer((options) => options.complete?.(true))
  await settles(() => expect(opened()).not.toContain('Units from reserves'))
})

const abilityArrivalBattle = (anotherReminder = false): Entries => {
  const start = waitingBattle({}, [])
  const command = arriving([])
  const timing = { moment: 'phase-end' as const, phase: 'movement' as const, turn: 'your-turn' as const, fromRound: 1 }
  const arrival = {
    key: 'arrival',
    ability: 'Reserve ingress',
    description: '',
    timings: [timing],
    fromReserves: { timings: [timing], units: [0] },
  }
  const other = { key: 'other', ability: 'Another rule', description: '', timings: [timing] }
  start[1] = [ALICE, { ...command, roster: { ...command.roster, reminders: anotherReminder ? [arrival, other] : [arrival] } }]
  return [...start, ...turns(1, ALICE)]
}

it('retries an ability arrival and finishes the other reminder before advancing', async () => {
  const start = abilityArrivalBattle(true)
  const { sent, answer, show, press, settles } = await renderBattle(start)
  expect(opened()).not.toContain('Reserve ingress')
  await press('End the movement phase')
  await settles(() => expect(opened()).toContain('Reserve ingress'))
  expect(opened()).not.toContain('Immortals')
  expect(ticks()).toHaveLength(1)

  await act(async () => ticks()[0]!.click())
  await press('Bring in 1')
  const move = sent.at(-1)!
  expect(move).toMatchObject({ kind: 'set-unit-formation', playerId: ALICE, unitKey: 'u0', formation: 'battlefield' })
  await answer((options) => options.complete?.(false))
  await settles(() => expect(opened()).toContain('Bring in 1'))

  await press('Bring in 1')
  await show([...start, [ALICE, sent.at(-1)!]])
  await answer((options) => options.complete?.(true))
  await settles(() => expect(opened()).toContain('Another rule'))
  expect(opened()).not.toContain('Reserve ingress')
  expect(sent.some(({ kind }) => kind === 'advance')).toBe(false)
  await press('End the phase')
  expect(sent.at(-1)).toMatchObject({ kind: 'advance', playerId: ALICE })
})

it('ends the phase without moving any units when the player keeps them in reserves', async () => {
  const { sent, press, settles } = await renderBattle(abilityArrivalBattle())
  await press('End the movement phase')
  await settles(() => expect(opened()).toContain('Reserve ingress'))
  await press('Keep all in reserves')
  await settles(() => expect(opened()).not.toContain('Reserve ingress'))
  expect(sent.some(({ kind }) => kind === 'set-unit-formation')).toBe(false)
  expect(sent.at(-1)).toMatchObject({ kind: 'advance', playerId: ALICE })
})

it('disables recording a missed Stratagem when the past moments are in its excluded round', async () => {
  const stratagems = [{ key: 'ingress', name: 'Test Ingress', cp: 1, limit: 'phase' as const, excludedRounds: [1] }]
  const start: Entries = [...waitingBattle({ stratagems }, []), ...turns(1, ALICE)]
  const { button, press, settles } = await renderBattle(start)
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Test Ingress options"]')!.click())
  const missed = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Record as missed…')
  await settles(() => expect(missed()).toBeDefined())
  await act(async () => missed()!.click())
  await settles(() => expect(opened()).toContain('Record a missed action'))
  expect(document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label^="Round 1"]')?.disabled).toBe(true)
  expect(button('Record missed action')?.disabled).toBe(true)
  await press('Cancel')
})

it('asks in round 1 only about the unit that may arrive early', async () => {
  const { settles } = await renderBattle([...waitingBattle({}, ['u1']), ...turns(1, ALICE)])
  await settles(() => expect(ticks()).toHaveLength(1))
  expect(opened()).toContain('Immortals')
})

it('keeps units in reserves without moving them, and asks again the next turn', async () => {
  const start: Entries = [...waitingBattle(), ...turns(1, ALICE)]
  const { sent, show, button, press, settles } = await renderBattle(start)
  await settles(() => expect(opened()).toContain('Units from reserves'))
  await press('Keep all in reserves')
  await settles(() => expect(opened()).not.toContain('Units from reserves'))
  expect(sent.filter((command) => command.kind === 'set-unit-formation')).toEqual([])

  const next: Entries = [
    ...start,
    ...turns(5, ALICE),
    [BOB, { kind: 'settle-opponent-turn' }],
    ...turns(6, BOB),
    [ALICE, { kind: 'settle-opponent-turn' }],
    ...turns(1, ALICE),
  ]
  await show(next)
  await settles(() => expect(button('Continue to round 2')).toBeDefined())
  await press('Continue to round 2')
  await settles(() => expect(opened()).toContain('Round 2 · Movement phase'))
})

it('asks which units a Stratagem moved even once its phase has passed', async () => {
  const stratagems = [{ key: 'angelic-descent', name: 'Angelic Descent', cp: 0, limit: 'phase' as const, reserves: 'to-reserves' as const }]
  const start = waitingBattle({ stratagems }).filter(([, command]) => command.kind !== 'set-unit-formation')
  const used: Entries = [...start, [ALICE, { kind: 'use-stratagem', key: 'angelic-descent' }], ...turns(1, ALICE)]
  const { sent, answer, show, press, settles } = await renderBattle(start)
  await show(used.slice(0, -1))
  const asked = () => expect([ticks().length, opened()]).toEqual([2, expect.stringContaining('Angelic Descent')])
  await settles(asked)
  await show(used)
  await settles(asked)
  await act(async () => ticks()[1]!.click())
  await press('Move 1 to reserves')
  expect(sent.at(-1)).toMatchObject({ kind: 'set-unit-formation', unitKey: 'u1', formation: 'strategic-reserves' })
  await show([...used, [ALICE, sent.at(-1)!]])
  await answer((options) => options.complete?.(true))
  // The unit it moved can come back in this Movement phase, so that is the next question.
  await settles(() => expect(opened()).toContain('Tick the units arriving this turn.'))
}, 15_000)

it('limits a reserve Stratagem to one target and lets the player change the pick', async () => {
  const { reserveTargets, reserveSelection } = textFactsOfVsData({
    reserves: { enters: { to: 'unit' } },
    stratagemTarget: { count: 1, conditions: ['not-in-engagement-range'] },
  })
  const stratagem = stratagemSchema.parse({
    key: 'reserve-move',
    name: 'Reserve move',
    cp: 0,
    limit: 'phase',
    reserves: 'to-reserves',
    reserveTargets,
    reserveSelection,
  })
  const start = waitingBattle({ stratagems: [stratagem] }).filter(([, command]) => command.kind !== 'set-unit-formation')
  const used: Entries = [...start, [ALICE, { kind: 'use-stratagem', key: stratagem.key }]]
  const { sent, press, settles } = await renderBattle(used)
  await settles(() => {
    expect(ticks()).toHaveLength(2)
    expect(opened()).toContain('Choose units outside Engagement Range.')
  })
  await act(async () => ticks()[0]!.click())
  expect(ticks()[1]?.disabled).toBe(true)
  await act(async () => ticks()[0]!.click())
  expect(ticks()[1]?.disabled).toBe(false)
  await act(async () => ticks()[1]!.click())
  expect(ticks()[0]?.disabled).toBe(true)
  await press('Move 1 to reserves')
  expect(sent.filter(({ kind }) => kind === 'set-unit-formation')).toEqual([
    { kind: 'set-unit-formation', playerId: ALICE, unitKey: 'u1', formation: 'strategic-reserves' },
  ])
})

it('asks again about a Stratagem undone and used again', async () => {
  const stratagems = [{ key: 'angelic-descent', name: 'Angelic Descent', cp: 0, limit: 'phase' as const, reserves: 'to-reserves' as const }]
  const start = waitingBattle({ stratagems }).filter(([, command]) => command.kind !== 'set-unit-formation')
  const use: [string, Command] = [ALICE, { kind: 'use-stratagem', key: 'angelic-descent' }]
  const used: Entries = [...start, use]
  const { show, press, settles } = await renderBattle(used)
  await settles(() => expect(opened()).toContain('Angelic Descent'))
  await press('Keep all')
  await settles(() => expect(opened()).not.toContain('Angelic Descent'))
  const undone: Entries = [...used, [ALICE, { kind: 'undo', target: used.length }]]
  await show(undone)
  await show([...undone, use])
  await settles(() => expect(opened()).toContain('Angelic Descent'))
}, 15_000)

const both = 'Warhost · Seer Council'
const pathCard = (name: string) => ({
  key: name.toLowerCase().replace(' ', '-'),
  name,
  cp: 0,
  limit: 'phase' as const,
  reserves: 'to-reserves' as const,
  detachment: both,
})
const army = (name: string, detachments: string[]) => {
  const { built, ...list } = builtRoster(name, ['Guardians']).roster
  return {
    kind: 'attach-roster' as const,
    roster: { ...list, built: { ...built, detachments: detachments.map((each) => ({ name: each, points: 1 })) } },
  }
}
const allies: Entries = [
  [ALICE, { ...configure, teamBattle: true, playerCount: 3, places: [2, 1] }],
  [ALICE, army('First', ['Warhost', 'Seer Council'])],
  [CAROL, army('Second', ['Warhost'])],
  [BOB, builtRoster('Theirs', ['Plague Marines'])],
]
const seats = { players: [ALICE, BOB, CAROL], playerSides: [0, 1, 0] }

it('asks an ally about a Stratagem their own list holds, and never about one only the other ally brought', async () => {
  const start: Entries = [
    ...allies,
    [
      ALICE,
      prep({
        secondaryMode: 'fixed',
        secondaries: deck,
        stratagems: [{ ...pathCard('Shared Path'), sharedWith: ['Warhost'] }, pathCard('Seer Path')],
      }),
    ],
    [BOB, prep({ secondaryMode: 'fixed', secondaries: deck })],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    [ALICE, { kind: 'use-stratagem', key: 'seer-path' }],
  ]
  const { adds, page, settles } = await renderBattle(start, { ...seats, viewer: CAROL })
  await settles(() => expect(page()).toContain('Seer Path'))
  expect(opened()).toBe('')
  await adds([ALICE, { kind: 'use-stratagem', key: 'shared-path' }])
  await settles(() => expect(opened()).toContain('Shared Path'))
  expect(ticks()).toHaveLength(1)
}, 15_000)

it('records again who shares a Stratagem when an ally’s rules answer after its pool was recorded', async () => {
  const shared = pathCard('Shared Path')
  service.detachmentRules.mockResolvedValue({ ...RULES, stratagems: [shared] })
  const start: Entries = [...allies, [ALICE, prep({ stratagems: [shared] })], [BOB, prep({ stratagems: [shared] })]]
  const { sent, settles } = await renderBattle(start, seats)
  await settles(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ kind: 'set-prep', playerId: ALICE, stratagems: [{ key: 'shared-path', sharedWith: ['Warhost'] }] })
})

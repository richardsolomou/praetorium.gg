import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SimulatorSide } from '../../../contracts/simulatorState'
import type { UnitState } from '../../../core/battle'
import { BATTLE_PICK, type CombatRule, type CombatRuleChoice } from '../../../core/combatRules'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import type { RosterPick } from '../../../core/roster'
import { useLoadoutOptimizer } from './useLoadoutOptimizer'
import { rosterCombatant } from '../../../shared/rosterCombatRules'
import { preferenceBook } from '../../../server/combatPreferences.fixtures'
import { battleCombatRoster } from './battleCombatRoster'
import { type CombatRoster, useCombatant } from './useCombatant'
import { COMBAT_BATCH_SIZE, matchupEstimateSchema } from '../../../contracts/combatCalculation'
import {
  type CombatAnswer,
  type CombatRequest,
  combatMatchup,
  noExclusions,
  resolveCombatRequest,
  strongestWeaponPreferences,
} from '../../../core/combatMatchup'
import { estimateMatchup } from '../../../server/functions/simulation'
import { matchupInputs } from '../../../shared/matchupInputs'

const hooks = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as unknown[],
  dependencies: [] as (readonly unknown[] | undefined)[],
  effects: [] as (() => void)[],
  loading: false,
  settled: null as readonly RosterPick[] | null,
  changes: 0,
  sheets: vi.fn(),
  optimization: null as unknown,
  stream: vi.fn(),
  worker: vi.fn(),
  /** How many calculations the server's pool holds now, and the most it held at once. */
  calculating: 0,
  waiting: 0,
}))
// Only what the loadout search takes from each: the real modules load every server function, past the server's stubs below.
vi.mock('../../functions', () => ({ loadoutSearch: async () => hooks.stream() }))
vi.mock('../../queryClient', () => ({ errorMessage: (cause: Error) => cause.message }))
vi.mock('./combatWorker', () => ({
  default: function CombatWorker() {
    return hooks.worker()
  },
}))
vi.mock('react', () => ({
  useContext: () => hooks.optimization,
  createContext: () => ({}),
  // Components the hook's modules declare lazily at load; this test never renders them.
  lazy: () => () => null,
  useState: (initial: unknown) => {
    const index = hooks.cursor++
    if (!(index in hooks.slots)) hooks.slots[index] = typeof initial === 'function' ? initial() : initial
    return [
      hooks.slots[index],
      (update: unknown) => {
        const previous = hooks.slots[index]
        const next = typeof update === 'function' ? update(previous) : update
        if (!Object.is(previous, next)) hooks.changes++
        hooks.slots[index] = next
      },
    ]
  },
  useRef: (initial: unknown) => {
    const index = hooks.cursor++
    return (hooks.slots[index] ??= { current: initial })
  },
  useMemo: (factory: () => unknown, dependencies: readonly unknown[]) => {
    const index = hooks.cursor++
    if (!hooks.dependencies[index] || dependencies.some((value, at) => !Object.is(value, hooks.dependencies[index]![at]))) {
      hooks.slots[index] = factory()
      hooks.dependencies[index] = dependencies
    }
    return hooks.slots[index]
  },
  useCallback: (callback: unknown) => callback,
  // Layout effects finish before any passive effect or event handler can run, so the double runs them at once.
  useLayoutEffect: (effect: () => void, dependencies: readonly unknown[]) => {
    const index = hooks.cursor++
    if (!hooks.dependencies[index] || dependencies.some((value, at) => !Object.is(value, hooks.dependencies[index]![at]))) {
      effect()
      hooks.dependencies[index] = dependencies
    }
  },
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => {
    const index = hooks.cursor++
    if (!hooks.dependencies[index] || dependencies.some((value, at) => !Object.is(value, hooks.dependencies[index]![at]))) {
      hooks.effects.push(effect)
      hooks.dependencies[index] = dependencies
    }
  },
}))
vi.mock('../../queries', () => ({
  priceQuery: (...args: unknown[]) => ({ kind: 'price', args }),
  combatantDatasheetQuery: (...args: unknown[]) => ({ kind: 'sheets', args }),
  combatLoadoutsQuery: () => ({ kind: 'loadouts' }),
  factionQuery: () => ({ kind: 'faction' }),
}))
vi.mock('../../useSettled', () => ({ useSettled: (picks: readonly RosterPick[]) => hooks.settled ?? picks }))
// Rules here carry their words, so nothing needs loading.
vi.mock('../../sourceText', () => ({ useSourceTexts: () => ({ chosen: false, loaded: 0 }), loadedWords: (text: string) => text }))
vi.mock('@tanstack/react-query', async (actual) => ({
  replaceEqualDeep: (await actual<typeof import('@tanstack/react-query')>()).replaceEqualDeep,
  useQuery: ({ kind, args }: { kind: string; args: unknown[] }) => ({
    data:
      kind === 'price'
        ? { units: (args[4] as RosterPick[]).map((pick) => ({ entryId: pick.entryId, size: { models: 1 } })) }
        : kind === 'sheets'
          ? hooks.sheets({ catalogueId: args[0], detachmentIds: args[2], picks: args[3], pickIndex: args[4] })
          : undefined,
    isFetching: hooks.loading,
    isPlaceholderData: false,
    isError: false,
  }),
}))

// The server's side of an estimate, reading the same book.
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => ({ signal: new AbortController().signal }) }))
vi.mock('../../../server/app', () => ({ app: () => ({ catalogueFor: async () => ({}), rulesFor: async () => null }) }))
vi.mock('../../../shared/rosterCombatRules', async (actual) => ({
  ...(await actual<typeof import('../../../shared/rosterCombatRules')>()),
  datasheetCombatant: (_loaded: unknown, _rules: unknown, data: unknown) => hooks.sheets(data),
}))
vi.mock('../../../server/rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../../../server/servedVsData', () => ({ servedVsDataUnits: async () => null }))
vi.mock('../../../server/combatCalculationPool', () => ({
  combatCalculationPool: {
    calculate: async (request: CombatRequest) => {
      hooks.waiting = Math.max(hooks.waiting, ++hooks.calculating)
      await Promise.resolve()
      hooks.calculating--
      return resolveCombatRequest(request)
    },
  },
}))

const initial: SimulatorSide = {
  catalogueId: 'cat',
  pick: { entryId: 'squad' },
  rules: {},
  attached: [{ entryId: 'leader' }, { entryId: 'support' }],
  preferences: { 'attached:2:ranged:0:plasma': 'attached:2:support-spread' },
}
function render(side = initial) {
  hooks.cursor = 0
  hooks.effects = []
  const combatant = useCombatant(undefined, side)
  return { ...combatant, settle: () => hooks.effects.forEach((effect) => effect()) }
}
function battleRoster(pickIndex: number, units: { models: number; available?: boolean }[]): CombatRoster {
  return {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'squad' }, { entryId: 'leader' }],
    pickIndex,
    waivedRules: [],
    borrowedDetachmentId: null,
    optionalRules: [],
    battle: {
      units: units.map(({ models, available = true }, index) => ({
        available,
        key: String(index),
        name: String(index),
        models,
        startingModels: 5,
        damage: 0,
      })),
    },
  }
}
function renderBattle(roster: CombatRoster) {
  hooks.cursor = 0
  hooks.effects = []
  return useCombatant(roster)
}
beforeEach(() => {
  hooks.slots = []
  hooks.dependencies = []
  hooks.loading = false
  hooks.settled = null
  hooks.changes = 0
  const book = preferenceBook()
  hooks.sheets.mockImplementation((data) => rosterCombatant(book, null, data))
})

describe('a loadout search', () => {
  const chance = (wipe: number) => ({ kills: [], damage: [], wipe, meanKills: 0, meanDamage: 0 })
  /** A search of the current loadout and two rivals, whose workers answer only when told to. */
  async function searching() {
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 })
    const names = ['current', 'first', 'second']
    const candidates = names.map((name) => ({ members: [{ pickIndex: 0, pick: { entryId: 'squad', choices: { gun: name } } }] }))
    hooks.stream.mockReturnValue(
      new Response(`${JSON.stringify({ candidates, built: 3, scheduled: 3, estimated: 3, done: true, local: false })}\n`),
    )
    const asked: { answer: (wipe: number) => void }[] = []
    hooks.worker.mockImplementation(() => {
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        terminate: () => {},
        postMessage: ({ space }: { space: { candidates: typeof candidates } }) => {
          const { pickIndex, pick } = space.candidates[0]!.members[0]!
          const answer = (wipe: number) => {
            const best = { picks: [{ pickIndex, pick }], preferences: pick.choices, result: chance(wipe), ranking: chance(wipe) }
            worker.onmessage?.({ data: { optimized: { best, skipped: 0 } } })
          }
          asked.push({ answer })
        },
      }
      return worker
    })
    hooks.sheets.mockReturnValue({
      selected: datasheetFixture({ id: 'squad', name: 'Squad' }),
      models: 1,
      carriers: [],
      rules: [],
      companions: [],
      attachmentErrors: [],
      attachmentOptions: [],
    })
    const apply = vi.fn()
    hooks.optimization = { key: 'matchup', scoring: {}, preferences: {}, excluded: { ranged: [], melee: [] }, results: undefined, apply }
    const optimizer = useLoadoutOptimizer(render({ ...initial, attached: undefined, preferences: {} }))
    const finished = optimizer.optimize()
    // The current loadout is scored alone before its rivals.
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    asked[0]!.answer(0.1)
    await vi.waitFor(() => expect(asked).toHaveLength(3))
    return { optimizer, finished, first: asked[1]!, second: asked[2]!, apply }
  }
  afterEach(() => {
    hooks.optimization = null
    vi.unstubAllGlobals()
  })

  it('keeps the loadout it found first of two that tie, however soon the other is scored', async () => {
    const { finished, first, second, apply } = await searching()
    second.answer(0.5)
    first.answer(0.5)
    await finished
    expect(apply).toHaveBeenCalledExactlyOnceWith({ gun: 'first' })
  })

  it('keeps the best loadout scored when the player cancels before a slower one is', async () => {
    const { optimizer, second, apply } = await searching()
    second.answer(0.5)
    await new Promise((resolve) => setTimeout(resolve))
    optimizer.cancel()
    expect(apply).toHaveBeenCalledExactlyOnceWith({ gun: 'second' })
  })
})

describe('a link with a unit joined to an attached unit', () => {
  const chained: SimulatorSide = { ...initial, attached: [{ entryId: 'leader' }, { entryId: 'support', attachedTo: 1 }], preferences: {} }

  it('joins it to that attached unit', () => {
    expect(render(chained).picks.positioned.map((pick) => pick.attachedTo)).toEqual([undefined, 0, 1])
  })

  it('shares it joined to that attached unit', () => {
    expect(render(chained).shared?.attached).toEqual(chained.attached)
  })
})

it("fields a shared link's detachment and shares it again", () => {
  expect(render({ ...initial, detachmentIds: ['vanguard'] }).shared?.detachmentIds).toEqual(['vanguard'])
})

it('fields a chosen detachment', () => {
  render().selectDetachments(['vanguard'])
  render()
  expect(hooks.sheets).toHaveBeenLastCalledWith(expect.objectContaining({ detachmentIds: ['vanguard'] }))
})

it("leaves a chosen detachment behind for another faction's unit", () => {
  render().selectDetachments(['vanguard'])
  render().selectUnit('other', 'squad')
  expect(render().detachmentIds).toEqual([])
})

it('retains version-one preferences while the selected sheets are loading', () => {
  hooks.loading = true
  const waiting = render()
  waiting.setWeaponPreferences({})
  waiting.settle()
  expect(render().weaponPreferences).toEqual(initial.preferences)
})

it('cannot write a stale ready callback while an edit is unsettled', () => {
  render().settle()
  const before = render()
  hooks.loading = true
  render()
  before.setWeaponPreferences({})
  expect(render().weaponPreferences).toEqual(initial.preferences)
})

it('repeated identical settings keep the same stored state', () => {
  render().settle()
  const ready = render()
  const before = hooks.changes
  ready.setWeaponPreferences(ready.weaponPreferences)
  render().settle()
  render().setWeaponPreferences(ready.weaponPreferences)
  expect(hooks.changes).toBe(before)
})

it('follows the battle to a surviving unit when the selected unit is destroyed', () => {
  renderBattle(battleRoster(1, [{ models: 5 }, { models: 1 }]))
  expect(renderBattle(battleRoster(0, [{ models: 5 }, { models: 0, available: false }])).pickIndex).toBe(0)
})

it('a live casualty replaces the casualty count set in the simulator', () => {
  renderBattle(battleRoster(0, [{ models: 5 }, { models: 1 }])).setHealth({ models: 3 })
  expect(renderBattle(battleRoster(0, [{ models: 4 }, { models: 1 }])).models).toBe(4)
})

it('keeps the casualty count set in the simulator while the battle is unchanged', () => {
  renderBattle(battleRoster(0, [{ models: 5 }, { models: 1 }])).setHealth({ models: 3 })
  expect(renderBattle(battleRoster(0, [{ models: 5 }, { models: 1 }])).models).toBe(3)
})

it('detaches a leader the battle reports destroyed', () => {
  const attached = (leader: RosterPick) => ({
    ...battleRoster(0, [{ models: 5 }, { models: leader.attachedTo === undefined ? 0 : 1 }]),
    picks: [{ entryId: 'squad' }, leader],
  })
  renderBattle(attached({ entryId: 'leader', attachedTo: 0 }))
  hooks.effects.forEach((effect) => effect())
  renderBattle(attached({ entryId: 'leader' }))
  hooks.effects.forEach((effect) => effect())
  expect(renderBattle(attached({ entryId: 'leader' })).picks.positioned[1]?.attachedTo).toBeUndefined()
})

describe('a unit attached through another to a split half', () => {
  const PICKS = [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 1 }]
  const SUPPORT = 2
  /** A squad split three and two, its Leader with the second half and a Support unit with the Leader. */
  const army = (second: Partial<UnitState> = {}) => {
    const unit = (key: string, entryId: string, models: number, over: Partial<UnitState> = {}): UnitState => ({
      key,
      entryId,
      name: key,
      points: 100,
      models,
      alive: models,
      damage: 0,
      destroyed: false,
      deployed: true,
      formation: 'battlefield',
      ...over,
    })
    const splitFrom = { key: '0-squad' }
    const units = [
      unit('0-squad', 'squad', 3, { splitFrom }),
      unit('1-leader', 'leader', 1, { attachedTo: '0-half-2' }),
      unit('2-support', 'support', 1, { attachedTo: '1-leader' }),
      unit('0-half-2', 'squad', 2, { splitFrom, ...second }),
    ]
    const built = {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: 'Detachment',
      disposition: 'disposition',
      detachmentIds: ['detachment'],
      picks: PICKS,
      units: [],
    }
    const roster = battleCombatRoster({ name: 'Player', roster: { name: 'Army', text: '', built }, units })!
    return { ...roster, pickIndex: SUPPORT }
  }
  const shown = (roster: CombatRoster) => {
    renderBattle(roster)
    hooks.effects.forEach((effect) => effect())
    const { pickIndex, models, picks } = renderBattle(roster)
    return { pickIndex, models, attachedTo: picks.positioned.map((pick) => pick.attachedTo) }
  }

  it('opens the half they are with, and only them once that half falls', () => {
    expect(shown(army())).toEqual({ pickIndex: 0, models: 2, attachedTo: [undefined, 0, 1] })
    // The Leader hosts them now, though the squad's other half still stands at the place the list gave their unit.
    const fallen = army({ destroyed: true, alive: 0 })
    expect(shown(fallen)).toEqual({ pickIndex: 1, models: 1, attachedTo: [undefined, undefined, 1] })
  })
})

describe('a rule whose option the battle recorded for the unit', () => {
  const option = (name: string, keyword: string): CombatRuleChoice => ({
    label: name,
    option: name,
    armyWide: true,
    effects: [{ role: 'attacker', phases: ['ranged'], keyword }],
  })
  const doctrines: CombatRule = {
    id: 'doctrines',
    name: 'Combat Doctrines',
    source: 'Army',
    scope: 'unit',
    description: '',
    reading: {
      compiled: { choices: [option('Devastator Doctrine', 'Assault'), option('Tactical Doctrine', 'Heavy')], defaultChoice: 0 },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
    },
  }
  const recorded = (name: string): CombatRoster => {
    const roster = battleRoster(0, [{ models: 5 }, { models: 1 }])
    return {
      ...roster,
      picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }],
      battle: { units: roster.battle!.units.map((unit) => ({ ...unit, picks: { 'Combat Doctrines': [name] } })) },
    }
  }
  const given = ({ snapshot }: ReturnType<typeof renderBattle>) =>
    [snapshot!, ...snapshot!.companions].map(({ rules }) => rules.flatMap(({ effects }) => effects.map(({ keyword }) => keyword)))
  const member = (name: string, models: number) => ({
    selected: datasheetFixture({ id: name, name }),
    models,
    carriers: [{ name, models, weapons: [] }],
    rules: [doctrines],
  })
  beforeEach(() => {
    hooks.sheets.mockReturnValue({
      ...member('Squad', 5),
      companions: [{ ...member('Leader', 1), pickIndex: 1 }],
      attachmentErrors: [],
      attachmentOptions: [],
    })
  })

  it('starts on it for the whole attached unit, and follows a new one', () => {
    expect(given(renderBattle(recorded('Devastator Doctrine')))).toEqual([['Assault'], ['Assault']])
    renderBattle(recorded('Tactical Doctrine'))
    expect(given(renderBattle(recorded('Tactical Doctrine')))).toEqual([['Heavy'], ['Heavy']])
  })

  it('keeps the player’s own choice until it is put back on the battle’s, which nothing shares', () => {
    const roster = recorded('Devastator Doctrine')
    renderBattle(roster).selectRule('doctrines', 0)
    expect(given(renderBattle(roster))).toEqual([[], []])
    renderBattle(roster).selectRule('doctrines', BATTLE_PICK)
    const back = renderBattle(roster)
    expect([given(back), back.shared?.rules]).toEqual([[['Assault'], ['Assault']], {}])
  })
})

function savedRoster(pickIndex: number): CombatRoster {
  return {
    catalogueId: 'cat',
    detachmentIds: ['detachment'],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'squad' }, { entryId: 'leader', note: 'Hold the left flank' }],
    pickIndex,
    waivedRules: [],
    borrowedDetachmentId: null,
    optionalRules: [],
    saved: { source: { id: 'roster-1' }, name: 'Court of the Ankh' },
  }
}

it('shares a saved roster’s unit by roster and position, without its note', () => {
  expect(renderBattle(savedRoster(1)).shared).toEqual({
    catalogueId: 'cat',
    pick: { entryId: 'leader' },
    rules: {},
    roster: { id: 'roster-1', pickIndex: 1 },
  })
})

it('shares a revealed sealed event list’s unit by event, entrant and position', () => {
  const sealedEvent = { token: 'sealed-event-1', eventToken: 'event-1', userId: 'friend-1' }
  expect(renderBattle({ ...savedRoster(1), saved: { source: { sealedEvent }, name: 'Sealed' } }).shared?.roster).toEqual({
    sealedEvent,
    pickIndex: 1,
  })
})

it('shares an unsaved roster’s unit on its own, so a battle check can be reopened', () => {
  expect(renderBattle({ ...savedRoster(0), saved: undefined }).shared).toEqual({
    catalogueId: 'cat',
    pick: { entryId: 'squad' },
    rules: {},
    detachmentIds: ['detachment'],
  })
})

it('restores rule choices to the saved roster unit the link names', () => {
  hooks.cursor = 0
  const side: SimulatorSide = {
    catalogueId: 'cat',
    pick: { entryId: 'leader' },
    rules: { command: 2 },
    roster: { id: 'roster-1', pickIndex: 1 },
  }
  expect(useCombatant(savedRoster(1), side).ruleSelections).toEqual({ command: 2 })
})

it('is worked out by the server from the units the screen fields, with the choices and result the screen would reach', async () => {
  const weapon = (id: string, name: string, type: string, values: Record<string, string>) => ({
    id,
    name,
    type,
    count: 1,
    values: Object.entries({ A: '2', [type === 'Melee Weapons' ? 'WS' : 'BS']: '3+', S: '5', AP: '-1', D: '1', ...values }).map(
      ([characteristic, value]) => ({ name: characteristic, value }),
    ),
  })
  const member = (name: string) => ({
    selected: datasheetFixture({
      id: name,
      name,
      profiles: [
        {
          id: `${name}-model`,
          name,
          type: 'Unit',
          values: Object.entries({ T: '4', Sv: '3+', W: '2' }).map(([characteristic, value]) => ({ name: characteristic, value })),
        },
        weapon(`${name}-wide`, '➤ Plasma - wide', 'Ranged Weapons', { A: '4' }),
        weapon(`${name}-tight`, '➤ Plasma - tight', 'Ranged Weapons', { AP: '-3', D: '2' }),
        weapon(`${name}-blade`, 'Blade', 'Melee Weapons', {}),
      ],
    }),
    models: 1,
    carriers: [
      {
        name,
        models: 1,
        modelProfileIds: [`${name}-model`],
        weapons: [
          { name: 'Plasma', count: 1 },
          { name: 'Blade', count: 1 },
        ],
      },
    ],
    rules: [],
  })
  hooks.sheets.mockImplementation(({ picks }: { picks: readonly RosterPick[] }) => ({
    ...member(picks[0]!.entryId),
    companions: picks.slice(1).map(({ entryId }, at) => ({ ...member(entryId), pickIndex: at + 1 })),
    attachmentErrors: [],
    attachmentOptions: [],
  }))
  const side = (over: Partial<SimulatorSide>) => {
    hooks.slots = []
    hooks.dependencies = []
    return render({ ...initial, preferences: {}, ...over })
  }
  const attacker = side({})
  const defender = side({ attached: [{ entryId: 'leader' }] })
  // Set in another order than the server reads them in.
  const settings = {
    preferences: {},
    excluded: noExclusions(),
    allocation: [],
    adjustments: { ranged: { cover: true }, all: { woundModifier: 1, hitModifier: 1 } },
  }
  const estimate = estimateMatchup as unknown as (input: {
    data: unknown
  }) => Promise<{ inputs: string; preferences: Record<string, string>; answer: CombatAnswer } | null>
  const found = await estimate({
    data: matchupEstimateSchema.parse({ ...settings, attacker: attacker.request, defender: defender.request }),
  })
  expect(attacker.snapshot?.companions).toHaveLength(2)
  expect(found?.inputs).toBe(await matchupInputs(attacker.snapshot!, defender.snapshot!, settings, settings.adjustments))
  const preferences = await strongestWeaponPreferences(
    attacker.snapshot,
    defender.snapshot,
    settings,
    settings.adjustments,
    async (requests) => requests.map((request) => resolveCombatRequest(request)),
  )
  // Each member's plasma has a mode to pick, so the choices are the search's own.
  expect(Object.keys(preferences)).not.toEqual([])
  expect(found?.preferences).toEqual(preferences)
  const matchup = combatMatchup(attacker.snapshot, defender.snapshot, { ...settings, preferences })
  expect(found?.answer).toEqual(resolveCombatRequest({ ...matchup.request(settings.adjustments), breakdown: true }))
  // A few at a time, as the pool refuses every player's calculations once too many wait.
  expect(hooks.waiting).toBeLessThanOrEqual(COMBAT_BATCH_SIZE)
})

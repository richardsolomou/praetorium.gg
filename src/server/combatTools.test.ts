import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { decodeSimulatorState } from '../contracts/simulatorState'
import { combatUnitsFor } from '../shared/combatUnits'
import type { ReferenceCorpus } from './referenceCorpus'
import type { LoadedRules } from '../shared/rules'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

// The Intercessor Squad on a rules version VS Data alone reads, in an army whose rule Vigil VS Data holds no record of yet.
const vigil = `${spaceMarines.faction}.vigil`
// Its destroyed models fight back (Last Stand), each with one attack that destroys a model a sixth of the time: 3+ to hit, 4+ to
// wound, and a 4+ save against 2 Damage. The Sergeant's Power Fist has a keyword the simulator cannot calculate.
const lastStand = `${intercessorSquad.unit}.last-stand`
const [fists, powerFist] = [`${intercessorSquad.unit}.knives-and-fists`, `${intercessorSquad.unit}.power-fist`]
const melee = (name: string, wargear: string, keywords: string[] = []) => ({
  name,
  data: {
    formatVersion: 2,
    unit: intercessorSquad.unit,
    wargear,
    range: 'melee',
    attacks: 1,
    skill: 3,
    strength: 4,
    armourPenetration: -1,
    damage: 2,
    keywords,
  },
})
const released = vsOnlyLoaded(
  joinedRecords(squadProfileRecords, {
    definitions: {
      faction: { [spaceMarines.faction]: { name: 'Adeptus Astartes', data: { formatVersion: 2, armyRules: [vigil] } } },
      unit: { [intercessorSquad.unit]: squadRecordWith({ abilities: [lastStand] }) },
      'weapon-profile': {
        [fists]: melee('Knives and Fists', fists),
        [powerFist]: melee('Power Fist', powerFist, ['UNREAD KEYWORD']),
      },
    },
  }),
)
const loaded = vsOnlyProfiled({
  ...released,
  vsRoster: {
    ...released.vsRoster!,
    facts: {
      [`ability:${lastStand}`]: textFactsOfVsData({
        extraAttacks: [{ kind: 'after-destroyed', attack: 'fight', to: 'unit', when: 'after-attacker', destroyedBy: 'melee' }],
      }),
    },
    abilities: { records: { byId: {}, bySheet: {} }, names: { [vigil]: 'Vigil', [lastStand]: 'Last Stand' } },
  },
})
// A rules version with nothing filed: the army's rules are VS Data's records alone.
const rules: LoadedRules = {
  factionKeys: new Map(),
  byDetachment: new Map(),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
  factionNames: new Map(),
  factionIcons: new Map(),
  core: [],
  ruleDocuments: [],
  coreDetails: [],
  secondaries: [],
  primaries: [],
  missions: new Map(),
  missionTwists: new Map(),
  fixedSecondaryCaps: new Map(),
  dispositions: new Map(),
  dispositionDetails: [],
  deployments: [],
  terrainLayouts: [],
  terrainTemplates: [],
  dataslate: null,
}
const document = {
  id: 'datasheet:space-marines:intercessor-squad',
  kind: 'datasheet' as const,
  title: 'Intercessor Squad',
  faction: 'Space Marines',
  url: '/factions/space-marines/datasheets/intercessor-squad',
  sections: [],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
}
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets: [
      {
        id: intercessorSquad.entryId,
        slug: 'intercessor-squad',
        name: 'Intercessor Squad',
        catalogueId: spaceMarines.catalogueId,
        faction: 'Space Marines',
        referenceRoute: { catalogueId: 'space-marines', slug: 'intercessor-squad' },
      },
    ],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents: [document],
  byId: new Map([[document.id, document]]),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

const { reference } = vi.hoisted(() => ({ reference: { corpus: null as ReferenceCorpus | null } }))
vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => reference.corpus,
  currentFactionIds: async () => new Set([spaceMarines.catalogueId]),
}))
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
const SAVED_ROSTER = 'saved-roster'
const savedRoster = {
  ...list,
  name: 'Saved',
  disposition: null,
  limit: 2000,
  picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }],
  prep: null,
}
const PRIVATE_ROSTER = 'private-roster'
/** Its owner's plan embarks the first squad in a unit the simulator never fields, and holds the second in reserves. */
const PLANNED_ROSTER = 'planned-roster'
const [pickedSquad] = savedRoster.picks
const plannedRoster = {
  ...savedRoster,
  picks: [{ ...pickedSquad!, embarkedIn: 2 }, { ...pickedSquad!, startsIn: 'strategic-reserves' as const }, pickedSquad!],
}
const OWNER = 'owner'
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => loaded,
    rulesFor: async () => rules,
    combatUnitsFor: async () => combatUnitsFor(loaded, null),
    service: {
      rosterService: { rosterAccess: async (id: string) => (id === SAVED_ROSTER ? { roster: savedRoster } : null) },
      sealedEventService: {
        ownRoster: async (userId: string, id: string) =>
          userId !== OWNER ? null : id === PRIVATE_ROSTER ? savedRoster : id === PLANNED_ROSTER ? plannedRoster : null,
      },
    },
  }),
}))

// Served VS Data's units are read from the release on disk, which this rules version is not.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

// Counts what this thread calculates; a worker loads its own copy of the engine.
vi.mock('../core/combatMatchup', async (importOriginal) => {
  const engine = await importOriginal<typeof import('../core/combatMatchup')>()
  return { ...engine, resolveCombatRequest: vi.fn(engine.resolveCombatRequest) }
})

import { resolveCombatRequest } from '../core/combatMatchup'
import { AgentTools } from './agentTools'
import { combatToolPool } from './combatCalculationPool'
import { registerCombatTools, simulateCombat } from './combatTools'
import { registerCompareUnitsTools } from './compareUnitsTools'
import { registerRosterTools } from './rosterTools'

beforeEach(() => {
  reference.corpus = corpus
})

type Side = Parameters<typeof simulateCombat>[0]['attacker']
const squad = { faction: 'Space Marines', unit: 'Intercessor Squad' }

it('refuses while reference data is unavailable', async () => {
  reference.corpus = null
  expect(await simulateCombat({ attacker: squad, defender: squad })).toMatchObject({ isError: true })
})

it('offers the units whose names are close to a misspelt one', async () => {
  const result = await simulateCombat({ attacker: { ...squad, unit: 'Intercesor Squad' }, defender: squad })
  expect(JSON.stringify(result.content)).toContain('Similar units: Intercessor Squad.')
})

describe('the rules of a unit', () => {
  it('reports an army rule VS Data has no record of as not calculated, marked as unrecorded', async () => {
    const result = await simulateCombat({ attacker: squad, defender: squad })
    const { attacker } = result.structuredContent as { attacker: { notCalculated: { name: string; unrecorded?: true }[] } }
    expect(attacker.notCalculated.find((rule) => rule.name === 'Vigil')).toMatchObject({ unrecorded: true })
  })

  it('lists a rule that only fights back as calculated where the answer gives its figures alone, not in a melee it refuses', async () => {
    const pick = vsFirstPickOf(loaded, list, intercessorSquad.entryId)!
    /** The squad with its Sergeant's knives and fists swapped for `weapon`. */
    const sergeantWith = (weapon: string) => ({
      ...squad,
      unit: intercessorSquad.entryId,
      vs: { ...pick, options: { [`${intercessorSquad.unit}.intercessor-sergeant-knives-and-fists`]: { [weapon]: 1 } } },
    })
    const fight = async (attacker: Side, defender: Side) => {
      const answer = (await simulateCombat({ attacker, defender })).structuredContent as {
        defender: Record<'rules' | 'notCalculated', { name: string; why?: string }[]>
        melee: { status: string; fightsBack?: object[] }
      }
      const listed = (['rules', 'notCalculated'] as const).filter((key) => answer.defender[key].some((rule) => rule.name === 'Last Stand'))
      const why = answer.defender.notCalculated.find((rule) => rule.name === 'Last Stand')?.why
      return { status: answer.melee.status, fightsBack: answer.melee.fightsBack, listed, ...(why ? { why } : {}) }
    }
    // Five attacks destroy a model a sixth of the time each, and each model destroyed does the same back.
    const figures = { attackerExpectedWoundsLost: expect.closeTo(10 / 36, 3), attackerExpectedModelsDestroyed: expect.closeTo(5 / 36, 3) }
    expect({
      answered: await fight(squad, squad),
      refused: await fight(squad, sergeantWith(`${intercessorSquad.unit}.chainsword`)),
      meleeRefused: await fight(sergeantWith(powerFist), squad),
    }).toEqual({
      answered: { status: 'estimated', fightsBack: [{ rule: 'Last Stand', when: 'after-attacker', ...figures }], listed: ['rules'] },
      refused: {
        status: 'estimated',
        fightsBack: undefined,
        listed: ['notCalculated'],
        why: 'Its models carry different weapons, so which ones fell is unknown.',
      },
      meleeRefused: { status: 'refused', fightsBack: undefined, listed: ['notCalculated'] },
    })
  })
})

it('still names what a brief answer leaves out, without the wargear or the simulator link', async () => {
  const brief = (await simulateCombat({ attacker: squad, defender: squad, brief: true })).structuredContent as {
    attacker: { units: object[]; notCalculated: { name: string; unrecorded?: true }[] }
  }
  expect(brief.attacker.units).toEqual([expect.objectContaining({ name: 'Intercessor Squad', loadout: 'default' })])
  expect(brief.attacker.units[0]).not.toHaveProperty('wargear')
  expect(brief.attacker.notCalculated).toContainEqual({ name: 'Vigil', unrecorded: true })
  expect(brief).not.toHaveProperty('simulatorUrl')
})

// Every unit takes its wargear by VS Data IDs, so choices and spreads name nothing it can field.
describe('a named unit given choices or spreads', () => {
  it('fields its default loadout for empty ones, as if left out', async () => {
    const [empty, omitted] = await Promise.all([
      simulateCombat({ attacker: { ...squad, choices: {} }, defender: { ...squad, spreads: {} } }),
      simulateCombat({ attacker: squad, defender: squad }),
    ])
    expect(empty.structuredContent).toEqual(omitted.structuredContent)
  })

  it('refuses wargear in them, naming vs.options to send it in', async () => {
    const sergeant = `${intercessorSquad.unit}.intercessor-sergeant-knives-and-fists`
    const [chosen, spread] = await Promise.all([
      simulateCombat({ attacker: { ...squad, choices: { [sergeant]: `${intercessorSquad.unit}.chainsword` } }, defender: squad }),
      simulateCombat({ attacker: squad, defender: { ...squad, spreads: { [sergeant]: { [powerFist]: 1 } } } }),
    ])
    for (const answer of [chosen, spread])
      expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('vs.options') }] })
  })
})

describe('a unit of a saved roster', () => {
  it('refuses naming the unit beside the roster', async () => {
    const result = await simulateCombat({ attacker: { roster: SAVED_ROSTER, entry: 1, unit: 'Intercessor Squad' }, defender: squad })
    expect(result).toMatchObject({ isError: true })
  })

  it('estimates a unit its owner plans to start off the battlefield, in a link that doesn’t say so', async () => {
    const side = (entry: number) => ({ roster: PLANNED_ROSTER, entry })
    const result = await simulateCombat({ attacker: side(1), defender: side(2) }, async () => OWNER)
    const { simulatorUrl } = result.structuredContent as { simulatorUrl: string }
    const linked = decodeSimulatorState(simulatorUrl.split('?s=')[1])!
    expect(linked.sides.map((shared) => [shared!.pick.entryId, shared!.pick.embarkedIn, shared!.pick.startsIn])).toEqual([
      [intercessorSquad.entryId, undefined, undefined],
      [intercessorSquad.entryId, undefined, undefined],
    ])
  })

  it('reads a private roster for its owner alone, answering anyone else as for a missing roster', async () => {
    const side = { roster: PRIVATE_ROSTER, entry: 1 }
    const owned = await simulateCombat({ attacker: side, defender: squad }, async () => OWNER)
    expect(owned.structuredContent).toMatchObject({ attacker: { units: [{ name: 'Intercessor Squad', entry: 1 }] } })
    const [stranger, unsigned, missing] = await Promise.all([
      simulateCombat({ attacker: side, defender: squad }, async () => 'stranger'),
      simulateCombat({ attacker: side, defender: squad }),
      simulateCombat({ attacker: { roster: 'no-such-roster', entry: 1 }, defender: squad }, async () => OWNER),
    ])
    expect(stranger).toMatchObject({ isError: true, _meta: { 'gg.praetorium/errorType': 'not_found' } })
    expect([stranger, unsigned]).toEqual([missing, missing])
  })
})

describe('the worker the combat tools calculate on', () => {
  const tools = new AgentTools()
  registerCombatTools(tools)
  registerCompareUnitsTools(tools)

  it('leaves the thread that serves every other request free of calculations', async () => {
    vi.mocked(resolveCombatRequest).mockClear()
    const compared = await tools.execute('compare_units', { attackers: [squad], defenders: [squad] })
    expect(compared.structuredContent).toMatchObject({ defenders: [{ rows: [{ outcome: { status: 'estimated' } }] }] })
    expect(resolveCombatRequest).not.toHaveBeenCalled()
  })

  it.each([
    ['simulate_combat', { attacker: squad, defender: squad }],
    ['compare_units', { attackers: [squad], defenders: [squad] }],
  ])('answers %s that the simulator is busy when no worker settles the matchup', async (tool, input) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(combatToolPool, 'run').mockRejectedValue(new Error('The calculation service is busy.'))
    const answer = await tools.execute(tool, input)
    expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('The simulator is busy just now.') }] })
  })
})

// A tournament list at 2,000 points often holds 15 to 20 units, and one at 3,000 more, so an assistant asks for them all
// at once: a list asked in parts prices a repeated datasheet as fewer copies than the list holds.
describe('the unit options of a whole list', () => {
  const tools = new AgentTools()
  registerRosterTools(tools)
  const options = (count: number) =>
    tools.execute('get_unit_options', {
      faction: 'Space Marines',
      units: Array.from({ length: count }, () => ({ unit: 'Intercessor Squad' })),
    })

  it('reads the options of every unit of a large list in one call', async () => {
    const answer = await options(40)
    const units = (answer.structuredContent as { units: { entryId: string; choices: unknown[] }[] }).units
    expect(units).toEqual(Array.from({ length: 40 }, () => expect.objectContaining({ entryId: intercessorSquad.entryId })))
    expect(units.every((unit) => unit.choices.length > 0)).toBe(true)
    expect(answer).toMatchObject({ _meta: { 'gg.praetorium/outcome': { units: 40 } } })
  })

  it('still refuses more units than one call reads, naming how many it reads', async () => {
    const refusal = await options(41).catch((response: Response) => response.text())
    expect(refusal).toContain('expected array to have <=40 items')
  })
})

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import composition from '../../catalogue/composition.json' with { type: 'json' }
import { loadRules } from './rules'
import { hasDetachmentSemantics, missionFor } from '../shared/rules'
import type { PointsSnapshot, VsDataConstruction } from '../core/vsDataConstruction'
import type { VsDataMissionPack, VsDataStratagem, VsDataSummariesFile, VsDataTerrain } from '../shared/vsData'
import { missionPack } from './vsData.fixtures'
import { vsOnlyLoaded } from './vsOnly.fixtures'

let directory: string
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value))
}

type Records = VsDataConstruction['definitions']
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
/** The rules version's VS Data records and points, beside the seed's Space Marines (`vsOnlyLoaded`). */
let vs: { definitions: Records; factions: PointsSnapshot['factions'] }
/** Adds VS Data records and points to the rules version's. */
const recorded = (definitions: Records, factions: PointsSnapshot['factions'] = []) => {
  for (const [kind, records] of Object.entries(definitions)) vs.definitions[kind] = { ...vs.definitions[kind], ...records }
  vs.factions.push(...factions)
}
const catalogue = () => vsOnlyLoaded(vs)
const loadedRules = (options: Parameters<typeof loadRules>[1] = {}) => loadRules(directory, { catalogue: catalogue(), ...options })!
const rules = () => loadedRules()
const base = composition.editions.find((entry) => 'base' in entry && entry.base)!

const reapers: VsDataStratagem = {
  id: 'death-guard.flyblown-host.grim-reapers',
  name: 'Grim Reapers',
  detachment: 'Flyblown Host',
  cp: 1,
  phases: ['fight'],
  turn: 'any',
  type: 'battle-tactic',
  limit: 'phase',
}
const reroll: VsDataStratagem = {
  id: 'core.command-re-roll',
  name: 'Command Re-roll',
  detachment: null,
  cp: 1,
  phases: ['command', 'movement', 'shooting', 'charge', 'fight', 'end-of-turn'],
  turn: 'any',
  type: null,
  limit: 'phase',
}
const pack = missionPack({
  id: 'chapter-approved',
  name: 'Chapter Approved',
  caps: { primary: { perRound: 15, perBattle: 45 }, secondary: { perRound: 15, perBattle: 45 }, fixedSecondaryPerCard: { perBattle: 20 } },
  dispositions: [
    { id: 'chapter-approved.disruption', name: 'Disruption', aliases: [] },
    { id: 'chapter-approved.take-and-hold', name: 'Take and Hold', aliases: [] },
  ],
  deployments: [{ id: 'chapter-approved.tipping-point', name: 'Tipping Point', aliases: [] }],
  layouts: [
    {
      id: 'chapter-approved.disruption-take-and-hold-layout-a',
      name: 'Disruption / Take and Hold - Layout A',
      aliases: [],
      deployments: ['chapter-approved.tipping-point'],
    },
  ],
  primaries: [
    {
      id: 'chapter-approved.death-trap',
      name: 'Death Trap',
      aliases: [],
      pairings: [
        {
          friendly: 'chapter-approved.disruption',
          opposition: 'chapter-approved.take-and-hold',
          deployments: ['chapter-approved.tipping-point'],
          layouts: ['chapter-approved.disruption-take-and-hold-layout-a'],
        },
      ],
      awards: [
        {
          id: 'chapter-approved.death-trap.o1-s1',
          vp: 5,
          count: 'each',
          criterion: { summary: 'Gain 5 VP per objective you control.' },
          windows: [{ at: 'turn-end', turn: 'own', rounds: { from: 2, to: 3 } }],
        },
      ],
    },
  ],
  secondaries: [
    {
      id: 'chapter-approved.no-prisoners',
      name: 'No Prisoners',
      aliases: [],
      modes: ['tactical'],
      awards: [
        {
          id: 'chapter-approved.no-prisoners.o1-s1',
          vp: 4,
          count: 'once',
          modes: ['tactical'],
          criterion: { summary: 'Destroy an enemy unit.' },
          windows: [{ at: 'turn-end', turn: 'any' }],
        },
      ],
    },
  ],
})

/** The snapshot's VS Data release for the base rules version, holding these Stratagems and mission packs. */
function release({
  stratagems = [reapers, reroll],
  missionPacks = [pack],
  keywords = {},
  terrain = [],
}: {
  stratagems?: VsDataStratagem[]
  missionPacks?: VsDataMissionPack[]
  keywords?: Record<string, string>
  terrain?: VsDataTerrain[]
}) {
  const file: VsDataSummariesFile = {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: base.edition.name },
    entries: Object.fromEntries(
      stratagems.map((stratagem) => [`ability:${stratagem.id}`, [`gdc.stratagem.${stratagem.id.split('.').at(-1)}`]]),
    ),
    attributions: [],
    stratagems,
    missionPacks,
    missionActions: [],
    terrain,
    detachments: [],
    units: {},
    factions: {},
    keywords,
    coreRules: [],
    records: [],
  }
  write(path.join(directory, 'summaries', `${base.edition.id}.json`), file)
}

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-datacard-rules-'))
  write(path.join(directory, 'composition.json'), { ...composition, editions: [base] })
  const datacards = path.join(directory, 'datacards', '11th', 'gdc')
  write(path.join(datacards, 'deathguard.json'), {
    name: 'Death Guard',
    datasheets: [],
    detachments: [{ name: { en: 'Flyblown Host' }, detachmentPoints: 2, forceDisposition: { name: { en: 'Disruption' } } }],
    enhancements: [
      { id: 'relic', name: { en: 'Living Plague' }, detachment: 'Flyblown Host', cost: 20, description: { en: 'Spread disease.' } },
    ],
    stratagems: [{ id: 'grim-reapers', name: { en: 'Grim Reapers' }, detachment: 'Flyblown Host', effect: { en: 'Cut them down.' } }],
  })
  write(path.join(datacards, 'core.json'), {
    stratagems: [{ id: 'command-re-roll', name: { en: 'Command Re-roll' }, effect: { en: 'Re-roll.' } }],
  })
  vs = {
    definitions: {
      faction: { 'death-guard': record('Death Guard') },
      detachment: {
        'death-guard.flyblown-host': record('Flyblown Host', {
          faction: 'death-guard',
          dispositions: ['chapter-approved.disruption'],
          enhancements: ['death-guard.flyblown-host.living-plague'],
        }),
      },
      enhancement: {
        'death-guard.flyblown-host.living-plague': record('Living Plague', {
          detachment: 'death-guard.flyblown-host',
          type: 'model',
          eligibility: { anyOf: [{ factionKeywords: ['DEATH GUARD'] }] },
        }),
      },
    },
    factions: [
      {
        id: 'death-guard',
        detachments: [
          { id: 'death-guard.flyblown-host', dp: 2, enhancements: [{ id: 'death-guard.flyblown-host.living-plague', points: 25 }] },
        ],
        units: [],
      },
    ],
  }
  release({})
})

afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

it('loads VS Data Stratagems and mission cards by their IDs', () => {
  expect(rules()).toMatchObject({
    core: [{ key: 'core.command-re-roll', name: 'Command Re-roll' }],
    primaries: [{ key: 'chapter-approved.death-trap', name: 'Death Trap' }],
    secondaries: [{ key: 'chapter-approved.no-prisoners', name: 'No Prisoners' }],
  })
})

it('scores an end-of-battle window at the end of the battle', () => {
  const primary = { ...pack.primaries[0]!, awards: [{ ...pack.primaries[0]!.awards[0]!, windows: [{ at: 'battle-end' as const }] }] }
  release({ missionPacks: [{ ...pack, primaries: [primary] }] })
  expect(rules().primaries[0]?.awards[0]?.trigger.timing).toBe('end-of-battle')
})

it('loads pinned faction icons and maps the Astartes icon to Space Marines', () => {
  const icons = path.join(directory, 'icons')
  fs.mkdirSync(icons)
  fs.writeFileSync(path.join(icons, 'death-guard.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  fs.writeFileSync(path.join(icons, 'adeptus-astartes.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>')
  const loaded = rules()
  expect(loaded.factionIcons.get('death-guard')).toContain('data:image/svg+xml;base64,')
  expect(loaded.factionIcons.get('space-marines')).toBe(loaded.factionIcons.get('adeptus-astartes'))
})

it('loads faction icons from a legacy snapshot', () => {
  const icons = path.join(directory, 'faction-icons')
  fs.mkdirSync(icons)
  fs.writeFileSync(path.join(icons, 'necrons.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  expect(rules().factionIcons.get('necrons')).toContain('data:image/svg+xml;base64,')
})

it('loads the Colosseum battlefield the VS Data release draws', () => {
  const point = (x: number, y: number) => ({ x, y })
  release({
    terrain: [
      {
        formatVersion: 1,
        kind: 'terrain-layout',
        id: 'king-of-the-colosseum-2',
        name: 'King of the Colosseum 2.0',
        provenance: {},
        board: { width: 36, height: 36 },
        deployments: ['deployment-king-of-the-colosseum-2'],
        areas: [
          {
            id: 'centre-objective',
            footprint: { at: point(16, 16), rotation: 0 },
            outline: [point(0, 0), point(4, 0), point(4, 4)],
            group: null,
            objective: { id: 'centre-objective', at: point(2, 2) },
            parts: [],
          },
        ],
      },
      {
        formatVersion: 1,
        kind: 'deployment-map',
        id: 'deployment-king-of-the-colosseum-2',
        name: 'King of the Colosseum 2.0',
        provenance: {},
        board: { width: 36, height: 36 },
        zones: [
          { role: 'attacker', points: [point(36, 0), point(36, 36), point(28, 36), point(28, 0)] },
          { role: 'defender', points: [point(8, 0), point(8, 36), point(0, 36), point(0, 0)] },
        ],
        territories: [],
        objectives: [],
      },
    ],
  })
  const loaded = rules()
  const layout = loaded.terrainLayouts.find((entry) => entry.id === 'king-of-the-colosseum-2')
  expect(layout).toMatchObject({ matchupId: 'king-of-the-colosseum', deploymentId: 'deployment-king-of-the-colosseum-2' })
})

it('takes a Detachment’s points, dispositions and Enhancements from VS Data, its Stratagems from the release, and its card’s words', () => {
  expect(rules().detachmentDetails.get('death-guard')?.get('flyblown-host')).toMatchObject({
    points: 2,
    dispositions: ['disruption'],
    stratagems: [{ id: 'death-guard.flyblown-host.grim-reapers', cp: 1, phases: ['fight'], turn: 'either', type: 'Battle Tactic' }],
    enhancements: [
      { name: 'Living Plague', points: 25, description: expect.any(String), vsDataId: 'death-guard.flyblown-host.living-plague' },
    ],
  })
})

it('builds every Detachment from VS Data without cards, leaving their words out', () => {
  fs.rmSync(path.join(directory, 'datacards'), { recursive: true })
  const loaded = rules()
  expect([
    loaded.factionKeys.get('death-guard'),
    loaded.byDetachment
      .get('death-guard')
      ?.get('flyblown-host')
      ?.map((stratagem) => stratagem.key),
    loaded.detachmentDetails.get('death-guard')?.get('flyblown-host')?.enhancements,
  ]).toEqual([
    'death-guard',
    [reapers.id],
    [{ name: 'Living Plague', points: 25, description: null, eligibility: null, vsDataId: 'death-guard.flyblown-host.living-plague' }],
  ])
})

it('files an Enhancement VS Data types an Upgrade among the Detachment’s Upgrades', () => {
  recorded({
    detachment: {
      'death-guard.flyblown-host': record('Flyblown Host', {
        faction: 'death-guard',
        enhancements: ['death-guard.flyblown-host.living-plague', 'death-guard.flyblown-host.plague-battery'],
      }),
    },
    enhancement: {
      'death-guard.flyblown-host.plague-battery': record('Plague Battery', {
        detachment: 'death-guard.flyblown-host',
        type: 'upgrade',
        eligibility: { anyOf: [] },
      }),
    },
  })
  const detail = rules().detachmentDetails.get('death-guard')?.get('flyblown-host')
  expect([detail?.enhancements.map((card) => card.name), detail?.upgrades.map((card) => card.name)]).toEqual([
    ['Living Plague'],
    ['Plague Battery'],
  ])
})

it('leaves a Stratagem usable in any phase without a phase', () => {
  expect(rules().core[0]).toEqual({ key: 'core.command-re-roll', name: 'Command Re-roll', cp: 1, limit: 'phase', turn: 'either' })
})

it('takes the core rules’ once per phase limit where a Stratagem’s facts state none', () => {
  release({ stratagems: [{ ...reapers, limit: null }] })
  expect(rules().byDetachment.get('death-guard')?.get('flyblown-host')?.[0]?.limit).toBe('phase')
})

it('keeps a Stratagem out of the end of a turn where VS Data leaves that phase out', () => {
  release({ stratagems: [{ ...reroll, phases: ['command', 'movement', 'shooting', 'charge', 'fight'] }] })
  expect(rules().core[0]?.phases).toEqual(['command', 'movement', 'shooting', 'charge', 'fight'])
})

it('times a Stratagem by the turn each of its phases is in', () => {
  release({
    stratagems: [
      {
        ...reapers,
        phases: ['shooting', 'fight'],
        windows: [
          { phase: 'shooting', turn: 'opponent' },
          { phase: 'fight', turn: 'any' },
        ],
      },
    ],
  })
  expect(rules().byDetachment.get('death-guard')?.get('flyblown-host')?.[0]?.windows).toEqual([
    { phase: 'shooting', turn: 'opponent-turn' },
    { phase: 'fight', turn: 'either' },
  ])
})

it('fills a Detachment its release does not list from the base release’s printed cards', () => {
  write(path.join(directory, 'summaries', 'earlier.json'), {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: {},
    attributions: [],
    stratagems: [],
    records: [],
  })
  expect(
    loadedRules({ rulesVersion: 'earlier' })
      .byDetachment.get('death-guard')
      ?.get('flyblown-host')
      ?.map((card) => card.key),
  ).toEqual([reapers.id])
})

it('takes a retained Detachment’s Stratagems from its listing, and names the printed ones its release does not publish', () => {
  const card = (id: string, detachment: string): VsDataStratagem => ({ ...reapers, id, name: id, detachment })
  release({ stratagems: [reapers, card('death-guard.plague-host.tide', 'Plague Host'), reroll] })
  const retained: VsDataSummariesFile = {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: {},
    attributions: [],
    stratagems: [card('death-guard.plague-host.miasma', 'Flyblown Host')],
    missionPacks: [],
    missionActions: [],
    terrain: [],
    detachments: [
      {
        name: 'Flyblown Host',
        stratagems: ['death-guard.plague-host.miasma', 'death-guard.plague-host.tide'],
        stratagemsUnlisted: ['Rot Unbound'],
        enhancements: [],
        enhancementsUnlisted: [],
      },
    ],
    units: {},
    factions: {},
    keywords: {},
    coreRules: [],
    records: [],
  }
  write(path.join(directory, 'summaries', 'earlier.json'), retained)
  const loaded = loadedRules({ rulesVersion: 'earlier' })
  expect([
    loaded.byDetachment
      .get('death-guard')
      ?.get('flyblown-host')
      ?.map((stratagem) => stratagem.key),
    loaded.detachmentDetails
      .get('death-guard')
      ?.get('flyblown-host')
      ?.stratagems.map((stratagem) => [stratagem.name, stratagem.cp]),
  ]).toEqual([
    ['death-guard.plague-host.miasma', 'death-guard.plague-host.tide'],
    [
      ['Rot Unbound', null],
      ['death-guard.plague-host.miasma', 1],
      ['death-guard.plague-host.tide', 1],
    ],
  ])
})

it('plays a printed card its release does not publish as a release types the Game Datacards card of that name', () => {
  write(path.join(directory, 'summaries', 'earlier.json'), {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: { [`ability:${reapers.id}`]: ['gdc.stratagem.grim.reapers'] },
    attributions: [],
    stratagems: [],
    detachments: [
      { name: 'Flyblown Host', stratagems: [], stratagemsUnlisted: ['Grim Reapers'], enhancements: [], enhancementsUnlisted: [] },
    ],
    records: [],
  })
  expect(
    loadedRules({ rulesVersion: 'earlier' })
      .byDetachment.get('death-guard')
      ?.get('flyblown-host')
      ?.map((card) => card.key),
  ).toEqual([reapers.id])
})

it('plays a printed card its release does not publish as its own faction’s card of that name before another’s', () => {
  const datacards = path.join(directory, 'datacards', '11th', 'gdc')
  const deathGuard = JSON.parse(fs.readFileSync(path.join(datacards, 'deathguard.json'), 'utf8'))
  deathGuard.detachments.push({ name: { en: 'Plague Host' } })
  deathGuard.stratagems.push({ id: 'dg-rot', name: { en: 'Rot Unbound' }, detachment: 'Plague Host', effect: { en: 'Rot.' } })
  write(path.join(datacards, 'deathguard.json'), deathGuard)
  write(path.join(datacards, 'agents.json'), {
    name: 'Agents of the Imperium',
    datasheets: [],
    detachments: [{ name: { en: 'Hunters' } }],
    stratagems: [{ id: 'agents-rot', name: { en: 'Rot Unbound' }, detachment: 'Hunters', effect: { en: 'Rot.' } }],
  })
  const card = (id: string, detachment: string): VsDataStratagem => ({ ...reapers, id, name: 'Rot Unbound', detachment })
  write(path.join(directory, 'summaries', 'earlier.json'), {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: {
      'ability:agents.hunters.rot-unbound': ['gdc.stratagem.agents.rot'],
      'ability:death-guard.plague-host.rot-unbound': ['gdc.stratagem.dg.rot'],
    },
    attributions: [],
    stratagems: [card('agents.hunters.rot-unbound', 'Hunters'), card('death-guard.plague-host.rot-unbound', 'Plague Host')],
    detachments: [
      { name: 'Flyblown Host', stratagems: [], stratagemsUnlisted: ['Rot Unbound'], enhancements: [], enhancementsUnlisted: [] },
    ],
    records: [],
  })
  expect(
    loadedRules({ rulesVersion: 'earlier' })
      .byDetachment.get('death-guard')
      ?.get('flyblown-host')
      ?.map((stratagem) => stratagem.key),
  ).toEqual(['death-guard.plague-host.rot-unbound'])
})

it('names an Enhancement its release prints but does not publish, unless VS Data records it or it is an Upgrade', () => {
  write(path.join(directory, 'summaries', 'earlier.json'), {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: {},
    attributions: [],
    stratagems: [],
    detachments: [
      {
        name: 'Flyblown Host',
        stratagems: [],
        stratagemsUnlisted: [],
        enhancements: [],
        enhancementsUnlisted: ['Living Plague (Aura)', 'Plaguecaster (Upgrade)', 'Rot Charm'],
      },
    ],
    records: [],
  })
  expect(
    loadedRules({ rulesVersion: 'earlier' })
      .detachmentDetails.get('death-guard')
      ?.get('flyblown-host')
      ?.enhancements.map((enhancement) => [enhancement.name, enhancement.points]),
  ).toEqual([
    ['Living Plague', 25],
    ['Rot Charm', null],
  ])
})

it('drops a Detachment a rules version’s build does not have', () => {
  write(path.join(directory, 'summaries', 'earlier.json'), {
    release: '0.1.0',
    rulesVersion: { edition: '11th', update: 'Earlier' },
    entries: {},
    attributions: [],
    stratagems: [],
    detachments: [
      { name: 'Flyblown Host', absent: true, stratagems: [], stratagemsUnlisted: [], enhancements: [], enhancementsUnlisted: [] },
    ],
    records: [],
  })
  const loaded = loadedRules({ rulesVersion: 'earlier' })
  expect([
    loaded.byDetachment.get('death-guard')?.has('flyblown-host') ?? false,
    loaded.detachmentDetails.get('death-guard')?.has('flyblown-host') ?? false,
  ]).toEqual([false, false])
})

it('shows a Stratagem’s turn for each of its phases on its detachment’s reference', () => {
  release({
    stratagems: [
      {
        ...reapers,
        phases: ['shooting', 'fight'],
        windows: [
          { phase: 'shooting', turn: 'opponent' },
          { phase: 'fight', turn: 'any' },
        ],
      },
    ],
  })
  expect(rules().detachmentDetails.get('death-guard')?.get('flyblown-host')?.stratagems[0]?.windows).toEqual([
    { phase: 'shooting', turn: 'opponent-turn' },
    { phase: 'fight', turn: 'either' },
  ])
})

it('recognizes a detachment whose slug contains an accented name', () => {
  recorded({
    faction: { 'leagues-of-votann': record('Leagues of Votann') },
    detachment: { 'leagues-of-votann.delve-assault-shift': record('Dêlve Assault Shift', { faction: 'leagues-of-votann' }) },
  })
  expect(hasDetachmentSemantics(rules(), { faction: 'Leagues of Votann', name: 'Dêlve Assault Shift' })).toBe(true)
})

it('does not substitute an unrelated army rule for a missing faction ability', () => {
  recorded({ faction: { orks: record('Orks') } })
  write(path.join(directory, 'datacards', '11th', 'gdc', 'orks.json'), {
    name: 'Orks',
    datasheets: [{ abilities: { faction: [{ name: { en: 'Waaagh!' } }] } }],
    detachments: [],
    rules: { army: [{ name: { en: 'Da Boss' }, rules: [{ type: 'text', text: { en: 'Gain a command point.' } }] }] },
  })
  expect(rules().factionRules.has('orks')).toBe(false)
})

it('joins an army rule despite differences in name capitalization', () => {
  recorded({ faction: { drukhari: record('Drukhari') } })
  write(path.join(directory, 'datacards', '11th', 'gdc', 'drukhari.json'), {
    name: 'Drukhari',
    datasheets: [{ abilities: { faction: [{ name: { en: 'Power from Pain' } }] } }],
    detachments: [],
    rules: { army: [{ name: { en: 'Power From Pain' }, rules: [{ type: 'text', text: { en: 'Gain pain tokens.' } }] }] },
  })
  expect(rules().factionRules.get('drukhari')?.name).toBe('Power From Pain')
})

it('finds the primary from its declared force disposition pairing', () => {
  expect(missionFor(rules(), 'disruption', 'take-and-hold', 'chapter-approved')).toMatchObject({
    id: 'chapter-approved.death-trap',
    roundCap: 15,
    gameCap: 45,
    deploymentIds: ['chapter-approved.tipping-point'],
    fixedSecondaryCap: 20,
  })
})

it('keeps a selected pack from falling through to another pack', () => {
  expect(missionFor(rules(), 'disruption', 'take-and-hold', 'other-pack')).toBeNull()
})

it('schedules only scoring moments declared by the card', () => {
  expect(rules().primaries[0]?.awards).toEqual([
    {
      vp: 5,
      per: 'each',
      max: null,
      mode: null,
      group: null,
      id: 'chapter-approved.death-trap.o1-s1',
      criteria: null,
      trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: 2, roundMax: 3 },
    },
  ])
})

it('groups the tiers of an exclusive objective played the same way', () => {
  const tier = (step: number, vp: number, mode: 'fixed' | 'tactical') => ({
    id: `chapter-approved.no-prisoners.o1-s${step}`,
    vp,
    count: 'once' as const,
    modes: [mode],
    exclusive: 'o1',
    criterion: { summary: 'Hold table quarters.' },
    windows: [{ at: 'turn-end' as const, turn: 'own' as const }],
  })
  const awards = [tier(1, 2, 'fixed'), tier(2, 3, 'tactical'), tier(3, 4, 'fixed'), tier(4, 5, 'tactical')]
  release({ missionPacks: [{ ...pack, secondaries: [{ ...pack.secondaries[0]!, modes: ['fixed', 'tactical'], awards }] }] })
  expect(rules().secondaries[0]?.awards.map((award) => award.group)).toEqual([
    'chapter-approved.no-prisoners:o1:fixed',
    'chapter-approved.no-prisoners:o1:tactical',
    'chapter-approved.no-prisoners:o1:fixed',
    'chapter-approved.no-prisoners:o1:tactical',
  ])
})

it('keeps deployments named without inventing their missing polygons', () => {
  expect(rules().deployments).toEqual([
    { id: 'chapter-approved.tipping-point', name: 'Tipping Point', description: null, zones: [], attackerTerritory: null, objectives: [] },
  ])
})

it('keeps a layout unavailable when its exact terrain geometry is missing', () => {
  expect(rules().terrainLayouts).toEqual([
    expect.objectContaining({
      id: 'chapter-approved.disruption-take-and-hold-layout-a',
      matchupId: 'disruption-vs-take-and-hold',
      deploymentId: 'chapter-approved.tipping-point',
      geometry: null,
    }),
  ])
})

it('matches the pinned Battlemaster slot to its mission pack layout', () => {
  const id = 'terrain-01234567-89ab-cdef-0123-456789abcdef'
  write(path.join(directory, 'battlemaster', 'catalog.json'), { layouts: [{ id }] })
  write(path.join(directory, 'battlemaster', 'layouts', `${id}.json`), {
    layout: { id, chapterApprovedSlot: { archetypeA: 'disruption', archetypeB: 'take-and-hold', slotIndex: 1 } },
    terrain: [
      {
        name: 'Area AB',
        footprint: { origin: { x: 0, y: 0 }, widthIn: 4, heightIn: 4, rotationDeg: 0 },
        outline: {
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 4 },
          ],
        },
        parts: [],
      },
    ],
  })
  expect(rules().terrainLayouts[0]?.geometry?.areas[0]?.points).toEqual([
    { x: 30, y: 22 },
    { x: 34, y: 22 },
    { x: 34, y: 18 },
  ])
})

it('reads deployment zones and objectives from its matched Battlemaster detail', () => {
  const id = 'terrain-01234567-89ab-cdef-0123-456789abcdef'
  write(path.join(directory, 'battlemaster', 'catalog.json'), { layouts: [{ id }] })
  write(path.join(directory, 'battlemaster', 'layouts', `${id}.json`), {
    layout: { id, chapterApprovedSlot: { archetypeA: 'disruption', archetypeB: 'take-and-hold', slotIndex: 1 } },
    terrain: [
      {
        name: 'Area AB',
        footprint: { origin: { x: 0, y: 0 }, widthIn: 4, heightIn: 4, rotationDeg: 0 },
        outline: {
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 4 },
          ],
        },
        parts: [],
      },
    ],
    deployment: {
      name: 'TIPPING POINT',
      board: { widthIn: 60, heightIn: 44 },
      zones: [
        {
          role: 'attacker',
          points: [
            { x: -30, y: 22 },
            { x: -20, y: 22 },
            { x: -30, y: 12 },
          ],
        },
        {
          role: 'defender',
          points: [
            { x: 30, y: -22 },
            { x: 20, y: -22 },
            { x: 30, y: -12 },
          ],
        },
      ],
      objectives: [
        { center: { x: 0, y: 0 } },
        { center: { x: -20, y: 12 } },
        { center: { x: 20, y: -12 } },
        { center: { x: -10, y: -12 } },
        { center: { x: 10, y: 12 } },
      ],
    },
  })
  expect(rules().deployments[0]).toMatchObject({
    zones: [
      {
        player: 'attacker',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
      },
      {
        player: 'defender',
        points: [
          { x: 60, y: 44 },
          { x: 50, y: 44 },
          { x: 60, y: 34 },
        ],
      },
    ],
    objectives: [
      { x: 30, y: 22 },
      { x: 10, y: 10 },
      { x: 50, y: 34 },
      { x: 20, y: 34 },
      { x: 40, y: 10 },
    ],
  })
})

const secondary = (parts: Partial<VsDataMissionPack['secondaries'][number]>) => {
  release({ missionPacks: [{ ...pack, secondaries: [{ ...pack.secondaries[0]!, ...parts }] }] })
  return rules().secondaries[0]
}

it('does not schedule a scoring window VS Data leaves untyped', () => {
  const award = { ...pack.secondaries[0]!.awards[0]!, windows: [{ unresolved: 'not typed yet' }] }
  expect(secondary({ awards: [award] })?.awards).toEqual([])
})

it('keeps optional first-round redraws optional', () => {
  expect(secondary({ whenDrawn: { action: 'redraw', required: false, untilRound: 1 } })?.whenDrawn).toEqual({
    operation: 'redraw',
    roundMax: 1,
    required: false,
    heldCards: [],
  })
})

it('requires a first-round return only when the source requires it', () => {
  expect(secondary({ whenDrawn: { action: 'redraw', required: true, untilRound: 1 } })?.whenDrawn?.required).toBe(true)
})

it('leaves a when-drawn rule VS Data has not typed for the player to judge', () => {
  expect(secondary({ whenDrawn: { unresolved: 'not typed yet' } })?.whenDrawn).toEqual({
    operation: 'replace',
    roundMax: null,
    heldCards: [],
  })
})

it('lets a card go back while no enemy has a characteristic at a value', () => {
  const noEnemy = { entity: 'model' as const, characteristic: 'wounds' as const, min: 10 }
  expect(secondary({ whenDrawn: { action: 'redraw', required: false, ifNoEnemy: noEnemy } })?.whenDrawn).toEqual({
    operation: 'redraw',
    roundMax: null,
    required: false,
    heldCards: [],
    noEnemy,
  })
})

it('plays no cards from a pack that picks its primary by Detachment', () => {
  release({
    missionPacks: [
      pack,
      missionPack({
        id: 'combat-patrol',
        name: 'Combat Patrol',
        primaries: [{ ...pack.primaries[0]!, id: 'combat-patrol.slay', pairings: [] }],
      }),
    ],
  })
  expect(rules().primaries.map((card) => card.key)).toEqual(['chapter-approved.death-trap'])
})

it('preserves the fifth-round fallback on opponent-turn secondaries', () => {
  const award = {
    ...pack.secondaries[0]!.awards[0]!,
    windows: [{ at: 'turn-end' as const, turn: 'opponent' as const, orBattleEnd: true as const }],
  }
  expect(secondary({ awards: [award] })?.awards[0]?.trigger.timing).toBe('end-of-turn-or-final-round')
})

/** Salamanders' and Raven Guard's own Detachments, beside the Space Marines' Gladius Task Force. */
const chapters = () =>
  recorded(
    {
      faction: {
        salamanders: record('Salamanders', { parent: 'space-marines' }),
        'raven-guard': record('Raven Guard', { parent: 'space-marines' }),
      },
      detachment: {
        'salamanders.forgefathers-seekers': record("Forgefather's Seekers", {
          faction: 'salamanders',
          dispositions: ['chapter-approved.priority-assets'],
          enhancements: ['salamanders.forgefathers-seekers.forged-relic'],
        }),
        'raven-guard.shadowmark-talon': record('Shadowmark Talon', { faction: 'raven-guard' }),
      },
      enhancement: {
        'salamanders.forgefathers-seekers.forged-relic': record('Forged Relic', {
          detachment: 'salamanders.forgefathers-seekers',
          type: 'model',
          eligibility: { anyOf: [] },
        }),
      },
    },
    [
      {
        id: 'salamanders',
        detachments: [
          {
            id: 'salamanders.forgefathers-seekers',
            dp: 2,
            enhancements: [{ id: 'salamanders.forgefathers-seekers.forged-relic', points: 15 }],
          },
        ],
        units: [],
      },
    ],
  )

it('files chapter-specific detachments under their declared faction, with the words their parent’s cards print', () => {
  chapters()
  write(path.join(directory, 'datacards', '11th', 'gdc', 'marines.json'), {
    name: 'Adeptus Astartes',
    datasheets: [],
    detachments: [
      {
        name: { en: "Forgefather's Seekers" },
        faction: 'Salamanders',
        detachmentPoints: 2,
        forceDisposition: { name: { en: 'Priority Assets' } },
      },
      { name: { en: 'Gladius Task Force' }, detachmentPoints: 3, forceDisposition: { name: { en: 'Take and Hold' } } },
    ],
    enhancements: [
      {
        id: 'relic',
        name: { en: 'Forged Relic' },
        detachment: "Forgefather's Seekers",
        cost: 15,
        description: { en: 'Protect the bearer.' },
      },
    ],
  })
  release({
    stratagems: [
      { ...reapers, id: 'salamanders.forgefathers-seekers.seek-the-relics', name: 'Seek the Relics', detachment: "Forgefather's Seekers" },
    ],
  })
  const loaded = rules()
  expect(loaded.detachmentDetails.get('salamanders')?.get('forgefathers-seekers')).toMatchObject({
    points: 2,
    dispositions: ['priority-assets'],
    enhancements: [{ name: 'Forged Relic', points: 15, description: expect.any(String) }],
    stratagems: [{ name: 'Seek the Relics' }],
  })
})

it('does not publish chapter-specific detachments as generic parent rules', () => {
  chapters()
  expect(rules().detachmentReferences.get('adeptus-astartes')?.has('forgefathers-seekers')).toBe(false)
})

it('inherits the parent’s Detachments without leaking another chapter’s', () => {
  chapters()
  expect([...rules().detachmentReferences.get('salamanders')!.keys()].sort()).toEqual(['forgefathers-seekers', 'gladius-task-force'])
})

it('offers no Stratagems from a snapshot that holds no VS Data release', () => {
  fs.rmSync(path.join(directory, 'summaries'), { recursive: true })
  expect(loadedRules().byDetachment.get('death-guard')?.get('flyblown-host') ?? []).toEqual([])
})

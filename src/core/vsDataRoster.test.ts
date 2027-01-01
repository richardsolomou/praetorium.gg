import { describe, expect, it } from 'vitest'
import { VS_ENHANCEMENT, vsUnitChoices, vsUnitToggles } from './unitChoices'
import { type VsDataConstruction, vsDataDefinitions } from './vsDataConstruction'
import {
  checkVsRoster,
  countedEnhancements,
  enhancementAdmits,
  keywordsOf,
  priceVsRoster,
  type VsRoster,
  vsAbilityBearers,
  vsHeldAbilities,
  vsUnitAllowance,
} from './vsDataRoster'
import { record, releaseOf } from './vsRecord.fixtures'

const construction: VsDataConstruction = {
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  definitions: {
    faction: {
      host: record('Host', {}),
      other: record('Other', {}),
      chapter: record('Chapter', { parent: 'host', excludedDetachments: ['host.guard'] }),
      titan: record('Titan', { withoutDetachments: { warlords: ['titan.engine.engine'] } }),
      // Three in one Detachment and no limit in another, as Death Jesters take in Ghosts of the Webway and The Yncarne in Devoted
      // of Ynnead.
      band: record('Band', {
        unitLimits: [{ keywords: ['CHARACTER'], max: 1, detachments: [{ detachment: 'band.revel', max: 3 }, { detachment: 'band.wild' }] }],
      }),
      keep: record('Keep', {
        allies: [
          {
            units: ['band.boss', 'host.walker'],
            oneLimit: true,
            limits: [
              { keywords: ['CHARACTER'], battleSize: 'small', max: 3 },
              { keywords: ['VEHICLE'], battleSize: 'small', max: 3 },
            ],
          },
        ],
      }),
      // Either kind of leader, never both, as T'au takes Commander Farsight or an Ethereal.
      cadre: record('Cadre', {
        unitLimits: [{ keywords: ['COMMANDER', 'ETHEREAL'], anyOf: [['COMMANDER'], ['ETHEREAL']], exclusive: true }],
      }),
      court: record('Court', {
        allies: [
          {
            units: ['band.boss', 'band.retinue'],
            limits: [
              { keywords: ['CHARACTER'], battleSize: 'small', max: 1, free: [{ keywords: ['CHARACTER'], per: ['CREW'] }] },
              { keywords: ['CHARACTER'], battleSize: 'large', max: 2, free: [{ keywords: ['CHARACTER'], per: ['CREW'] }] },
            ],
          },
        ],
      }),
    },
    'battle-size': {
      small: record('Small', { points: 500, enhancements: 1 }),
      large: record('Large', { points: 1000, enhancements: 2 }),
    },
    detachment: {
      'host.guard': record('Guard', { faction: 'host' }),
      'host.sworn': record('Sworn', { faction: 'host', warlords: ['host.oracle.oracle'] }),
      'host.watch': record('Watch', { faction: 'host', exclusiveEnhancements: { keywords: ['CHARACTER', 'INFANTRY'] } }),
      'band.revel': record('Revel', { faction: 'band' }),
      'band.wild': record('Wild', { faction: 'band' }),
    },
    unit: {
      'host.walker': record('Walker', { faction: 'host', keywords: ['VEHICLE'], sizes: [1] }),
      'host.captain': record('Captain', {
        faction: 'host',
        keywords: ['CHARACTER', 'INFANTRY'],
        sizes: [1],
        abilities: ['host.rider.charge'],
      }),
      'host.hero': record('Hero', { faction: 'host', keywords: ['CHARACTER', 'EPIC HERO', 'INFANTRY'], sizes: [1] }),
      'host.lord': record('Lord', { faction: 'host', keywords: ['CHARACTER', 'EPIC HERO', 'INFANTRY'], sizes: [1] }),
      'host.rider': record('Rider', {
        faction: 'host',
        keywords: ['INFANTRY', 'CHARACTER'],
        sizes: [1],
        conditionalKeywords: [{ keywords: ['MOUNTED'], replaces: ['INFANTRY'], when: { wargear: 'host.rider.bike' } }],
        abilities: ['host.rider.charge', 'host.rider.oath'],
      }),
      'host.oracle': record('Oracle', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }),
      'host.agent': record('Agent', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }),
      'host.envoy': record('Envoy', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }),
      'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
      'host.pack': record('Pack', { faction: 'host', keywords: ['INFANTRY'], sizes: [6] }),
      // Fixed to two compositions, its team standing in for two troopers, as the Death Korps Grenadier Squad is.
      'host.platoon': record('Platoon', {
        faction: 'host',
        keywords: ['INFANTRY'],
        sizes: [9, 10],
        compositions: [
          { 'host.platoon.sergeant': { min: 1, max: 1 }, 'host.platoon.trooper': { min: 9, max: 9 } },
          {
            'host.platoon.sergeant': { min: 1, max: 1 },
            'host.platoon.trooper': { min: 7, max: 7 },
            'host.platoon.team': { min: 1, max: 1 },
          },
        ],
      }),
      'titan.engine': record('Engine', { faction: 'titan', keywords: ['TITANIC'], sizes: [1] }),
      'band.boss': record('Boss', {
        faction: 'band',
        keywords: ['CHARACTER', 'INFANTRY'],
        sizes: [1],
        limits: [{ battleSize: 'large', perRoster: 2 }],
      }),
      'band.retinue': record('Retinue', { faction: 'band', keywords: ['INFANTRY'], sizes: [2] }),
      'court.crew': record('Crew', { faction: 'court', keywords: ['INFANTRY'], sizes: [1] }),
      'cadre.commander': record('Commander', { faction: 'cadre', keywords: ['CHARACTER', 'COMMANDER'], sizes: [1] }),
      'cadre.ethereal': record('Ethereal', { faction: 'cadre', keywords: ['CHARACTER', 'ETHEREAL'], sizes: [1] }),
    },
    model: {
      'host.walker.walker': record('Walker', {
        unit: 'host.walker',
        min: 1,
        max: 1,
        wargear: { 'host.walker.claw': 1, 'host.walker.cannon': 2 },
      }),
      'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { 'host.captain.shield': 1 } }),
      'host.hero.hero': record('Hero', { unit: 'host.hero', min: 1, max: 1, wargear: {} }),
      'host.lord.lord': record('Lord', { unit: 'host.lord', min: 1, max: 1, wargear: {}, warlord: 'required' }),
      'host.rider.rider': record('Rider', { unit: 'host.rider', min: 1, max: 1, wargear: {} }),
      'host.oracle.oracle': record('Oracle', { unit: 'host.oracle', min: 1, max: 1, wargear: {}, warlord: false }),
      'host.agent.agent': record('Agent', { unit: 'host.agent', min: 1, max: 1, wargear: {} }),
      'host.envoy.envoy': record('Envoy', { unit: 'host.envoy', min: 1, max: 1, wargear: {} }),
      'host.squad.leader': record('Leader', { unit: 'host.squad', min: 1, max: 1, keywords: ['CHARACTER'], wargear: {} }),
      'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 4, max: 4, wargear: {} }),
      'host.pack.hunter': record('Hunter', { unit: 'host.pack', min: 3, max: 6, wargear: {} }),
      'host.pack.hound': record('Hound', { unit: 'host.pack', min: 0, max: 3, wargear: {} }),
      'host.platoon.sergeant': record('Sergeant', { unit: 'host.platoon', min: 1, max: 1, wargear: {} }),
      'host.platoon.trooper': record('Trooper', { unit: 'host.platoon', min: 7, max: 9, wargear: {} }),
      'host.platoon.team': record('Team', { unit: 'host.platoon', min: 0, max: 1, wargear: {} }),
      'titan.engine.engine': record('Engine', { unit: 'titan.engine', min: 1, max: 1, wargear: {} }),
      'band.boss.boss': record('Boss', { unit: 'band.boss', min: 1, max: 1, wargear: {} }),
      'band.retinue.master': record('Master', { unit: 'band.retinue', min: 1, max: 1, keywords: ['CHARACTER'], wargear: {} }),
      'band.retinue.follower': record('Follower', { unit: 'band.retinue', min: 1, max: 1, wargear: {} }),
      'court.crew.hand': record('Hand', { unit: 'court.crew', min: 1, max: 1, keywords: ['CREW'], wargear: {} }),
    },
    'roster-option': {
      // Vows only a chapter's army takes, as a Crucible character's in a Black Templars army.
      'host.envoy.vows': record('Vows', {
        unit: 'host.envoy',
        choose: { min: 0, max: 1 },
        choices: ['host.envoy.vow'],
        requires: { factions: ['chapter'] },
      }),
      'host.rider.mount': record('Mount', { unit: 'host.rider', choose: { min: 0, max: 1 }, choices: ['host.rider.bike'] }),
      'host.walker.cannons': record('Cannons', {
        unit: 'host.walker',
        carrier: 'host.walker.walker',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.walker.cannon': 2 },
        choices: ['host.walker.two-lances'],
      }),
    },
    wargear: {
      'host.walker.claw': record('Claw', {}),
      'host.envoy.vow': record('Vow', {}),
      'host.rider.bike': record('Bike', { rules: ['host.rider.charge'] }),
      'host.walker.cannon': record('Cannon', {}),
      'host.walker.lance': record('Lance', { rules: ['host.walker.skewer'] }),
      'host.walker.two-lances': record('2 Lance', { includes: { 'host.walker.lance': 2 } }),
      'host.captain.shield': record('Shield', { rules: ['host.captain.ward'] }),
    },
    enhancement: {
      'host.guard.relic': record('Relic', {
        detachment: 'host.guard',
        type: 'model',
        eligibility: { anyOf: [{ keywords: ['INFANTRY'] }] },
      }),
      'host.guard.crown': record('Crown', {
        detachment: 'host.guard',
        type: 'model',
        eligibility: { anyOf: [{ keywords: ['INFANTRY'] }], epicHeroes: true },
      }),
      'host.guard.mark': record('Mark', {
        detachment: 'host.guard',
        type: 'upgrade',
        eligibility: { anyOf: [{ keywords: ['INFANTRY'] }], nonCharacters: true },
      }),
      'host.guard.drill': record('Drill', {
        detachment: 'host.guard',
        type: 'upgrade',
        perRoster: 2,
        eligibility: { anyOf: [{ keywords: ['INFANTRY'] }], nonCharacters: true },
      }),
    },
  },
  points: [
    {
      id: 'test',
      factions: [
        {
          id: 'host',
          detachments: [
            {
              id: 'host.guard',
              dp: 1,
              enhancements: [
                { id: 'host.guard.relic', points: 15 },
                { id: 'host.guard.crown', points: 10 },
                { id: 'host.guard.drill', upgrade: true, points: 5 },
              ],
            },
          ],
          units: [
            {
              id: 'host.walker',
              name: 'Walker',
              tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 100 }] }],
              wargear: [{ item: 'host.walker.lance', points: 5 }],
            },
            {
              id: 'host.captain',
              name: 'Captain',
              tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }],
              wargear: [{ item: 'host.captain.shield', points: 20 }],
            },
            {
              id: 'host.agent',
              name: 'Agent',
              tiers: [
                {
                  copies: { from: 1 },
                  costs: [
                    { composition: 'in an army of Host', models: 1, points: 40 },
                    { composition: 'as Imperium', models: 1, points: 50 },
                    { composition: 'in the Guard Detachment', models: 1, points: 30 },
                  ],
                },
              ],
            },
            {
              id: 'host.envoy',
              name: 'Envoy',
              tiers: [
                {
                  copies: { from: 1 },
                  costs: [
                    { composition: 'in an army of Other', models: 1, points: 20 },
                    { composition: '1 Envoy', models: 1, points: 25 },
                  ],
                },
              ],
            },
            {
              id: 'host.pack',
              name: 'Pack',
              tiers: [
                {
                  copies: { from: 1 },
                  costs: [
                    { composition: 'three and three', models: 6, points: 115, mix: { 'host.pack.hunter': 3, 'host.pack.hound': 3 } },
                    { composition: 'six', models: 6, points: 170, mix: { 'host.pack.hunter': 6 } },
                  ],
                },
              ],
            },
            { id: 'host.platoon', name: 'Platoon', tiers: [{ copies: { from: 1 }, costs: [{ models: 10, points: 110 }] }] },
          ],
        },
      ],
    },
  ],
}
const definitions = vsDataDefinitions(construction)
const roster = (units: VsRoster['units'], faction = 'host', detachments = ['host.guard']): VsRoster => ({
  faction,
  detachments,
  battleSize: 'small',
  units,
})

describe('priceVsRoster', () => {
  it('charges a priced item for each one a bundle the unit takes holds', () => {
    const walker = { unit: 'host.walker', options: { 'host.walker.cannons': { 'host.walker.two-lances': 1 } } }
    expect(priceVsRoster(definitions, roster([walker])).points).toBe(110)
  })

  it('offers a bundle at what taking it charges, though only its parts have a price', () => {
    const offered = vsUnitChoices(definitions, { unit: 'host.walker' }).find((choice) => choice.key === 'host.walker.cannons')
    expect(offered?.options).toEqual([expect.objectContaining({ id: 'host.walker.two-lances', points: 10 })])
  })

  it('charges a priced item a model carries by default', () => {
    expect(priceVsRoster(definitions, roster([{ unit: 'host.captain' }])).points).toBe(80)
  })

  describe('with an item priced through the option that adds it', () => {
    const spare = 'host.captain.spare'
    /** The Captain, who carries one Shield and can add another, with the Shield at `prices`. */
    const book = (prices: { option?: string; points: number }[]) =>
      vsDataDefinitions({
        ...construction,
        definitions: {
          ...construction.definitions,
          'roster-option': {
            [spare]: record('Spare', { unit: 'host.captain', choose: { min: 0, max: 1 }, choices: ['host.captain.shield'] }),
          },
        },
        points: [
          {
            id: 'test',
            factions: [
              {
                id: 'host',
                detachments: [],
                units: [
                  {
                    id: 'host.captain',
                    name: 'Captain',
                    tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }],
                    wargear: prices.map((price) => ({ item: 'host.captain.shield', ...price })),
                  },
                ],
              },
            ],
          },
        ],
      })
    const plain = { unit: 'host.captain' }
    const armed = { ...plain, options: { [spare]: { 'host.captain.shield': 1 } } }

    it.each([
      { shape: 'beside its own price', prices: [{ points: 5 }, { option: spare, points: 20 }], alone: 65, added: 85 },
      { shape: 'listed before its own price', prices: [{ option: spare, points: 20 }, { points: 5 }], alone: 65, added: 85 },
      { shape: 'and nowhere else', prices: [{ option: spare, points: 20 }], alone: 60, added: 80 },
    ])('charges the option’s price $shape for only the copies it adds', ({ prices, alone, added }) => {
      const priced = book(prices)
      expect(priceVsRoster(priced, roster([plain])).points).toBe(alone)
      expect(priceVsRoster(priced, roster([armed])).points).toBe(added)
      const offered = vsUnitChoices(priced, plain).find((choice) => choice.key === spare)
      expect(offered?.options).toEqual([expect.objectContaining({ id: 'host.captain.shield', points: 20 })])
    })
  })

  it('prices a unit at the row naming one of the roster’s Detachments', () => {
    expect(priceVsRoster(definitions, roster([{ unit: 'host.agent' }])).points).toBe(30)
  })

  it('prices a unit at its own army’s row without that Detachment', () => {
    expect(priceVsRoster(definitions, roster([{ unit: 'host.agent' }], 'host', [])).points).toBe(40)
  })

  it('never prices a unit at a row naming another army', () => {
    expect(priceVsRoster(definitions, roster([{ unit: 'host.envoy' }])).points).toBe(25)
  })

  it('prices a unit in another faction’s army at the row for other armies', () => {
    expect(priceVsRoster(definitions, roster([{ unit: 'host.agent' }], 'other', [])).points).toBe(50)
  })

  it('prices a unit at the row whose mix its model counts are', () => {
    const pack = { unit: 'host.pack', models: { 'host.pack.hunter': 6, 'host.pack.hound': 0 } }
    expect(priceVsRoster(definitions, roster([pack])).points).toBe(170)
  })

  it('prices each composition of a unit fixed to them at the one row its table prints', () => {
    const platoon = (models: Record<string, number>) => priceVsRoster(definitions, roster([{ unit: 'host.platoon', models }])).units[0]
    expect(platoon({ 'host.platoon.sergeant': 1, 'host.platoon.trooper': 9 })).toMatchObject({ points: 110, unpriced: [] })
    expect(platoon({ 'host.platoon.sergeant': 1, 'host.platoon.trooper': 7, 'host.platoon.team': 1 })).toMatchObject({
      points: 110,
      unpriced: [],
    })
  })
})

describe('keywordsOf', () => {
  const mounted = { unit: 'host.rider', models: { 'host.rider.rider': 1 }, options: { 'host.rider.mount': { 'host.rider.bike': 1 } } }

  it('gives a unit the keywords its wargear brings', () => {
    expect(keywordsOf(definitions, roster([mounted]), mounted)).toContain('MOUNTED')
  })

  it('takes away the keywords that wargear replaces', () => {
    expect(keywordsOf(definitions, roster([mounted]), mounted)).not.toContain('INFANTRY')
  })

  it('gives a unit read by its size alone no keyword by wargear', () => {
    const sized = { unit: 'host.rider', size: 1 }
    expect(keywordsOf(definitions, roster([sized]), sized)).toEqual(['INFANTRY', 'CHARACTER'])
  })
})

describe('checkVsRoster', () => {
  const codes = (...army: Parameters<typeof roster>) => checkVsRoster(definitions, roster(...army)).map((problem) => problem.code)

  it('counts an ally a Character model leads towards an allied CHARACTER limit', () => {
    expect(codes([{ unit: 'band.boss' }, { unit: 'band.retinue' }], 'court', [])).toContain('ally-limit')
  })

  it('frees an allied CHARACTER for each unit whose model holds the keyword the allowance names', () => {
    expect(codes([{ unit: 'band.boss' }, { unit: 'band.boss' }, { unit: 'court.crew' }], 'court', [])).not.toContain('ally-limit')
  })

  it('counts a unit a Character model leads towards a CHARACTER limit', () => {
    expect(codes([{ unit: 'band.boss' }, { unit: 'band.retinue' }], 'band', [])).toContain('unit-limit')
  })

  it('refuses an Enhancement to a unit that is not a Character', () => {
    expect(codes([{ unit: 'host.agent', enhancement: 'host.guard.relic' }])).toEqual(['enhancement-keywords'])
  })

  it('refuses an Enhancement to an Epic Hero', () => {
    expect(codes([{ unit: 'host.hero', enhancement: 'host.guard.relic' }])).toEqual(['enhancement-keywords'])
  })

  it('gives an Epic Hero an Enhancement that admits them', () => {
    expect(codes([{ unit: 'host.hero', enhancement: 'host.guard.crown' }])).toEqual([])
  })

  it('counts an upgrade’s first copy towards the Enhancement limit', () => {
    expect(
      codes([
        { unit: 'host.captain', enhancement: 'host.guard.relic' },
        { unit: 'host.agent', enhancement: 'host.guard.drill' },
      ]),
    ).toEqual(['enhancement-limit'])
  })

  it('leaves an upgrade’s further copies outside the Enhancement limit', () => {
    const drilled = { unit: 'host.agent', enhancement: 'host.guard.drill' }
    expect(codes([drilled, drilled])).toEqual([])
  })

  it('refuses a second copy of an upgrade whose facts allow one', () => {
    const marked = { unit: 'host.agent', enhancement: 'host.guard.mark' }
    expect(codes([marked, marked])).toEqual(['enhancement-repeated'])
  })

  it('refuses the Warlord to a model its datasheet keeps from the role', () => {
    expect(codes([{ unit: 'host.oracle', warlord: 'host.oracle.oracle' }])).toEqual(['warlord-ineligible'])
  })

  // A SUPREME COMMANDER must be the Warlord, unless another one is.
  it('needs a model that must be the Warlord to hold it beside a Warlord who need not', () => {
    const lord = { unit: 'host.lord', models: { 'host.lord.lord': 1 } }
    const required = (units: VsRoster['units']) => codes(units).filter((code) => code === 'warlord-required')
    expect(required([lord, { unit: 'host.hero', warlord: 'host.hero.hero' }])).toEqual(['warlord-required'])
    expect(required([{ ...lord, warlord: 'host.lord.lord' }, { unit: 'host.hero' }])).toEqual([])
    expect(required([{ ...lord, warlord: 'host.lord.lord' }, lord])).toEqual([])
  })

  it('gives the Warlord to such a model where a Detachment grants it', () => {
    expect(codes([{ unit: 'host.oracle', warlord: 'host.oracle.oracle' }], 'host', ['host.sworn'])).toEqual([])
  })

  it('keeps a unit a Detachment claims to that Detachment’s Enhancements', () => {
    expect(codes([{ unit: 'host.captain', enhancement: 'host.guard.relic' }], 'host', ['host.guard', 'host.watch'])).toEqual([
      'enhancement-exclusive',
    ])
  })

  it('refuses an upgrade beyond the copies it allows', () => {
    const drilled = { unit: 'host.agent', enhancement: 'host.guard.drill' }
    expect(codes([drilled, drilled, drilled])).toEqual(['enhancement-repeated'])
  })

  it('refuses Enhancements beyond the battle size’s limit', () => {
    expect(
      codes([
        { unit: 'host.captain', enhancement: 'host.guard.relic' },
        { unit: 'host.captain', enhancement: 'host.guard.crown' },
      ]),
    ).toEqual(['enhancement-limit'])
  })

  it('refuses an option only another army takes', () => {
    const sworn = { unit: 'host.envoy', models: { 'host.envoy.envoy': 1 }, options: { 'host.envoy.vows': { 'host.envoy.vow': 1 } } }
    expect(codes([sworn])).toContain('option-unavailable')
    expect(codes([sworn], 'chapter', [])).not.toContain('option-unavailable')
  })

  it('refuses a parent’s Detachment the faction excludes', () => {
    expect(codes([], 'chapter')).toEqual(['detachment-excluded'])
  })

  it('refuses any Detachment to a faction that takes none', () => {
    const engine = { unit: 'titan.engine', warlord: 'titan.engine.engine' }
    expect(codes([engine], 'titan')).toContain('detachment-count')
  })

  it('needs the Warlord of a faction without Detachments to be one it names', () => {
    expect(codes([{ unit: 'titan.engine' }], 'titan', [])).toEqual(['warlord-required'])
  })

  it('gives an Enhancement to a squad whose leader is a Character', () => {
    expect(codes([{ unit: 'host.squad', enhancement: 'host.guard.relic' }])).toEqual([])
  })

  it('lets a squad’s Character leader be the Warlord', () => {
    expect(codes([{ unit: 'host.squad', warlord: 'host.squad.leader' }])).toEqual([])
  })
})

describe('vsUnitAllowance', () => {
  it('allows another allied CHARACTER for each unit holding the keyword its allowance names', () => {
    expect(vsUnitAllowance(definitions, roster([{ unit: 'court.crew' }], 'court', []), 'band.boss').limit).toBe(2)
  })

  it('names the keywords that lift the ally limit holding a unit back', () => {
    expect(vsUnitAllowance(definitions, roster([], 'court', []), 'band.boss').unlockedBy).toBe('Crew')
  })

  it('takes no unit of an ally entry beside members of another of its limits where they must share one', () => {
    expect(vsUnitAllowance(definitions, roster([{ unit: 'host.walker' }], 'keep', []), 'band.boss').limit).toBe(0)
  })

  it('counts the roster’s other units against a shared keyword limit', () => {
    expect(vsUnitAllowance(definitions, roster([{ unit: 'band.retinue' }], 'band', []), 'band.boss').limit).toBe(0)
  })

  it('takes no unit of one alternative of an exclusive limit beside a unit of the other', () => {
    expect(vsUnitAllowance(definitions, roster([{ unit: 'cadre.ethereal' }], 'cadre', []), 'cadre.commander').limit).toBe(0)
    expect(vsUnitAllowance(definitions, roster([{ unit: 'cadre.commander' }], 'cadre', []), 'cadre.commander').limit).toBeNull()
  })

  it('raises or lifts a shared keyword limit in the Detachments that change it', () => {
    const boss = (detachment: string) =>
      vsUnitAllowance(definitions, roster([{ unit: 'band.retinue' }], 'band', [detachment]), 'band.boss').limit
    expect([boss('band.revel'), boss('band.wild')]).toEqual([2, null])
  })

  it('reads an ally limit at the list’s battle size, naming no unit to add where its own limit holds it there too', () => {
    // Two Characters at the large size, one at the small; the Boss's own limit is two as well, so a Crew would not help.
    // A Retinue, a Character by its master, takes one of the large size's two.
    const large = (units: VsRoster['units']) => ({ ...roster(units, 'court', []), battleSize: 'large' })
    expect([
      vsUnitAllowance(definitions, large([]), 'band.boss'),
      vsUnitAllowance(definitions, large([{ unit: 'band.retinue' }]), 'band.boss'),
    ]).toEqual([
      { limit: 2, unlockedBy: null },
      { limit: 1, unlockedBy: 'Crew' },
    ])
  })
})

describe('countedEnhancements', () => {
  const relic = construction.definitions.enhancement!['host.guard.relic']!
  const given = (name: string, more: Record<string, unknown> = {}) => ({
    ...relic,
    name,
    data: { ...relic.data, automatic: true, ...more },
  })
  const giving = vsDataDefinitions({
    ...construction,
    definitions: {
      ...construction.definitions,
      enhancement: {
        ...construction.definitions.enhancement,
        'host.guard.aura': given('Aura', { eligibility: { anyOf: [{ keywords: ['VEHICLE'] }] } }),
        'host.guard.spark': given('Spark', { eligibility: { anyOf: [{ keywords: ['VEHICLE'] }] }, outsideLimit: true }),
      },
    },
  })

  it('counts each Enhancement once, with those a Detachment gives a unit and none outside the limit', () => {
    const drilled = { unit: 'host.agent', enhancement: 'host.guard.drill' }
    const units = [{ unit: 'host.captain', enhancement: 'host.guard.relic' }, drilled, drilled]
    expect(countedEnhancements(giving, roster(units))).toBe(2)
    expect(countedEnhancements(giving, roster([...units, { unit: 'host.walker' }]))).toBe(3)
  })
})

describe('vsHeldAbilities', () => {
  const rider = { unit: 'host.rider', models: { 'host.rider.rider': 1 } }

  it('holds the abilities the wargear a unit carries brings', () => {
    expect(vsHeldAbilities(definitions, { unit: 'host.captain', models: { 'host.captain.captain': 1 } })).toContain('host.captain.ward')
  })

  it('holds a unit’s own ability that no wargear brings', () => {
    expect(vsHeldAbilities(definitions, rider)).toContain('host.rider.oath')
  })

  it('holds its own ability though another unit’s wargear brings it, as a copied upgrade gives a printed ability', () => {
    expect(vsHeldAbilities(definitions, { unit: 'host.captain', models: { 'host.captain.captain': 1 } })).toContain('host.rider.charge')
  })

  it('holds an ability some wargear brings only with that wargear, though the unit names it', () => {
    expect(vsHeldAbilities(definitions, rider)).not.toContain('host.rider.charge')
  })
})

describe('vsAbilityBearers', () => {
  const carriers = (picked: Parameters<typeof vsAbilityBearers>[1], ability: string) =>
    vsAbilityBearers(definitions, picked, ability).map(({ model }) => model.id)

  it('finds the model fielded with the wargear that brings an ability', () => {
    expect(carriers({ unit: 'host.captain', models: { 'host.captain.captain': 1 } }, 'host.captain.ward')).toEqual(['host.captain.captain'])
  })

  it('finds the carrier of an option whose choice includes the wargear that brings an ability', () => {
    const walker = {
      unit: 'host.walker',
      models: { 'host.walker.walker': 1 },
      options: { 'host.walker.cannons': { 'host.walker.two-lances': 1 } },
    }
    expect(carriers(walker, 'host.walker.skewer')).toEqual(['host.walker.walker'])
  })

  it('finds none for an option that names no carrier', () => {
    const mounted = { unit: 'host.rider', models: { 'host.rider.rider': 1 }, options: { 'host.rider.mount': { 'host.rider.bike': 1 } } }
    expect(carriers(mounted, 'host.rider.charge')).toEqual([])
  })
})

describe('a unit holding an upgrade that removes a keyword', () => {
  const mounted = vsDataDefinitions(
    releaseOf({
      faction: { host: record('Host', {}) },
      detachment: { 'host.guard': record('Guard', { faction: 'host' }) },
      unit: {
        'host.rider': record('Rider', {
          faction: 'host',
          keywords: ['CHARACTER', 'INFANTRY'],
          sizes: [1],
          wargear: { 'host.rider.steed': 1 },
        }),
      },
      model: { 'host.rider.rider': record('Rider', { unit: 'host.rider', min: 1, max: 1, wargear: {} }) },
      wargear: { 'host.rider.steed': record('Steed', { rules: ['host.rider.mount'] }) },
      enhancement: {
        'host.guard.relic': record('Relic', {
          detachment: 'host.guard',
          type: 'model',
          eligibility: { anyOf: [{ keywords: ['INFANTRY'] }] },
        }),
      },
    }),
    new Map([
      [
        'host.rider.mount',
        { removed: [{ keyword: 'INFANTRY', recipient: 'bearer' }], granted: [{ keyword: 'MOUNTED', recipient: 'bearer' }] },
      ],
    ]),
  )
  const picked = { unit: 'host.rider', models: { 'host.rider.rider': 1 } }
  const list: VsRoster = { faction: 'host', detachments: ['host.guard'], units: [picked] }

  it('is no longer admitted to an INFANTRY Enhancement', () =>
    expect(enhancementAdmits(mounted, mounted.get('enhancement', 'host.guard.relic')!, picked, keywordsOf(mounted, list, picked))).toBe(
      false,
    ))
})

it('requires the eligible bearer to carry the recorded wargear', () => {
  const unit = 'host.team'
  const bearer = `${unit}.leader`
  const companion = `${unit}.escort`
  const wargear = `${unit}.pistol`
  const enhancement = 'host.guard.relic'
  const admits = (carrier: string) => {
    const team = vsDataDefinitions(
      releaseOf({
        faction: { host: record('Host', {}) },
        detachment: { 'host.guard': record('Guard', { faction: 'host' }) },
        unit: { [unit]: record('Team', { faction: 'host', keywords: [], sizes: [2] }) },
        model: Object.fromEntries(
          [bearer, companion].map((id) => [
            id,
            record(id, {
              unit,
              min: 1,
              max: 1,
              keywords: id === bearer ? ['CHARACTER'] : [],
              wargear: id === carrier ? { [wargear]: 1 } : {},
            }),
          ]),
        ),
        wargear: { [wargear]: record('Renamed pistol', {}) },
        enhancement: {
          [enhancement]: record('Relic', {
            type: 'model',
            detachment: 'host.guard',
            eligibility: { anyOf: [{}], requiredWargear: ['Old pistol'], requiredWargearOnBearer: true, requiredWargearIds: [wargear] },
          }),
        },
      }),
    )
    const picked = { unit, models: { [bearer]: 1, [companion]: 1 }, enhancement }
    const carriesRelic = { faction: 'host', detachments: ['host.guard'], units: [picked] }
    return [
      enhancementAdmits(team, team.get('enhancement', enhancement)!, picked, keywordsOf(team, carriesRelic, picked)),
      !checkVsRoster(team, carriesRelic).some(({ code }) => code === 'enhancement-keywords'),
    ]
  }
  expect(admits(bearer)).toEqual([true, true])
  expect(admits(companion)).toEqual([false, false])
})

describe('a unit an upgrade makes a CHARACTER', () => {
  const flown = vsDataDefinitions(
    releaseOf({
      faction: { host: record('Host', {}) },
      detachment: { 'host.wing': record('Wing', { faction: 'host' }) },
      unit: {
        'host.jet': record('Jet', { faction: 'host', keywords: ['AIRCRAFT'], sizes: [1] }),
        'host.ace': record('Ace', { faction: 'host', keywords: ['CHARACTER', 'AIRCRAFT'], sizes: [1] }),
      },
      model: {
        'host.jet.jet': record('Jet', { unit: 'host.jet', min: 1, max: 1, wargear: {} }),
        'host.ace.ace': record('Ace', { unit: 'host.ace', min: 1, max: 1, wargear: {} }),
      },
      enhancement: {
        'host.wing.boss': record('Boss', {
          detachment: 'host.wing',
          type: 'upgrade',
          eligibility: { anyOf: [{ keywords: ['AIRCRAFT'] }], nonCharacters: true },
        }),
        'host.wing.crown': record('Crown', {
          detachment: 'host.wing',
          type: 'model',
          eligibility: { anyOf: [{ keywords: ['AIRCRAFT'] }] },
        }),
        'host.wing.ace': record('Ace', { detachment: 'host.wing', type: 'model', eligibility: { anyOf: [{ keywords: ['AIRCRAFT'] }] } }),
      },
    }),
    new Map(
      ['host.wing.boss', 'host.wing.crown'].map(
        (id) => [id, { removed: [], granted: [{ keyword: 'Character', recipient: 'unit', held: true as const }] }] as const,
      ),
    ),
  )
  const jet = { unit: 'host.jet', models: { 'host.jet.jet': 1 }, enhancement: 'host.wing.boss' }
  const list = (picked: VsRoster['units'][number]): VsRoster => ({ faction: 'host', detachments: ['host.wing'], units: [picked] })
  const codes = (picked: VsRoster['units'][number]) => checkVsRoster(flown, list(picked)).map((problem) => problem.code)

  it('is refused the Warlord, which is chosen before upgrades', () => {
    expect(codes({ ...jet, warlord: 'host.jet.jet' })).toContain('warlord-ineligible')
  })

  it('is offered no Warlord toggle', () => {
    expect(vsUnitToggles(flown, jet, { roster: list(jet) })).toEqual([])
  })

  it('still lets a CHARACTER holding an Enhancement be the Warlord', () => {
    expect(codes({ unit: 'host.ace', models: { 'host.ace.ace': 1 }, enhancement: 'host.wing.ace', warlord: 'host.ace.ace' })).not.toContain(
      'warlord-ineligible',
    )
  })

  it('is offered no Enhancement, which needs a CHARACTER before its upgrade', () => {
    expect(vsUnitChoices(flown, jet, { roster: list(jet) }).some((choice) => choice.key === VS_ENHANCEMENT)).toBe(false)
  })

  it('is refused an Enhancement only that Enhancement makes it eligible for', () => {
    expect(codes({ unit: 'host.jet', models: { 'host.jet.jet': 1 }, enhancement: 'host.wing.crown' })).toContain('enhancement-keywords')
  })
})

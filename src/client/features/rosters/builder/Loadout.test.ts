import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Loadout } from './Loadout'
import { ModelCard } from './ModelCard'
import { EitherChoice, WargearRow } from './LoadoutControls'
import { WeaponSummary } from '../../../components/DatasheetProfiles'
import type { Datasheet } from '../../../../contracts/catalogue'
import { combatantDatasheetQuery, loadoutDatasheetsQuery } from '../../../queries'
import type { LoadoutUnit } from './loadoutModel'
import type { loadoutDatasheets } from '../../../../server/functions'
import { datasheetFixture } from '../../../../core/datasheet.fixtures'
import type { CustomUnit } from '../../../../core/customUnits'
import { ruleUnitsQuery } from '../../../queries/references'
import type { VsDataInvulnerableSave } from '../../../../shared/vsData'

/** The loadout panel for a unit whose datasheet carries these profiles. */
function loadoutMarkup(
  unit: LoadoutUnit | null,
  profiles: Datasheet['profiles'] = [],
  loading = false,
  props: Partial<Parameters<typeof Loadout>[0]> = {},
) {
  const queryClient = new QueryClient()
  const picks = [{ entryId: unit?.entryId ?? 'unit' }]
  if (unit) {
    const sheet: Datasheet = datasheetFixture({
      id: unit.entryId,
      slug: unit.entryId,
      name: unit.name,
      points: unit.points,
      profiles,
    })
    const data: NonNullable<Awaited<ReturnType<typeof loadoutDatasheets>>> = {
      selected: sheet,
      available: sheet,
      carriers: [],
    }
    queryClient.setQueryData(loadoutDatasheetsQuery('catalogue', unit.entryId, [], picks, 0).queryKey, data)
  }
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(Loadout, {
        catalogueId: 'catalogue',
        unit,
        loading,
        detachmentIds: [],
        picks,
        pickIndex: 0,
        onChoose: () => undefined,
        onSpread: () => undefined,
        ...props,
      }),
    ),
  )
}

it.each(['dual', 'gun'])('shows every bundle profile before choosing when %s is selected', (chosen) => {
  const markup = renderToStaticMarkup(
    createElement(EitherChoice, {
      choice: {
        key: 'weapons',
        name: 'Heavy weapons',
        chosen,
        optional: false,
        carried: false,
        room: 1,
        uniform: false,
        owner: null,
        options: [
          {
            id: 'dual',
            name: 'Dual fists + 2 Projectors',
            pieces: ['Dual fists', 'Projectors'],
            pieceCounts: [
              { name: 'Dual fists', count: 1 },
              { name: 'Projectors', count: 2 },
            ],
            count: chosen === 'dual' ? 1 : 0,
            points: 0,
            min: 0,
            max: 1,
          },
          {
            id: 'gun',
            name: 'Cannon + Fist + Projectors',
            pieces: ['Cannon', 'Fist', 'Projectors'],
            pieceCounts: [
              { name: 'Cannon', count: 1 },
              { name: 'Fist', count: 1 },
              { name: 'Projectors', count: 1 },
            ],
            count: chosen === 'gun' ? 1 : 0,
            points: 0,
            min: 0,
            max: 1,
          },
        ],
      },
      unitName: 'Walker',
      editable: true,
      onChoose: () => undefined,
      abilities: [],
      rules: [],
      weapons: ['Dual fists', 'Projectors', 'Cannon', 'Fist'].map((name) => ({
        id: name,
        name,
        type: 'Ranged Weapons',
        values: [
          { name: 'Range', value: '24"' },
          { name: 'A', value: name === 'Cannon' ? '12' : '3' },
        ],
      })),
    }),
  )
  expect(markup.match(/>Range</g)).toHaveLength(5)
  expect(markup).toContain('aria-label="Select Dual fists + 2 Projectors"')
  expect(markup).toContain('aria-label="Select Cannon + Fist + Projectors"')
  expect(markup).toContain('2× Projectors')
})

it.each([true, false])('offers one composition control when fixed sizes are %s', (fixedSizes) => {
  const choice = (key: string, names: string[]) => ({
    key,
    name: key,
    chosen: names[0]!,
    optional: false,
    carried: false,
    room: 1,
    uniform: false,
    owner: null,
    options: names.map((name, index) => ({ id: name, name, count: index === 0 ? 1 : 0, points: 0, min: 0, max: 1 })),
  })
  const unit: LoadoutUnit = {
    entryId: 'unit',
    name: 'Squad',
    points: 180,
    size: { min: 2, max: 3, models: 2, resizable: true, ...(fixedSizes ? { options: [2, 3] } : {}) },
    toggles: [],
    models: [],
    choices: [choice('Unit Composition', ['2 models', '3 models']), choice('Vexilla', ['Vexilla'])],
  }
  const markup = loadoutMarkup(unit)
  expect(markup).toContain('Select Vexilla')
  expect(markup.includes('Select 3 models')).toBe(!fixedSizes)
})

it('lists weapons a chosen bundle replaced among the equipped weapons of a unit without model cards', () => {
  const gun = (name: string, count: number) => ({ id: name, name, type: 'Ranged Weapons', count, values: [{ name: 'A', value: '6' }] })
  const unit: LoadoutUnit = {
    entryId: 'walker',
    name: 'Walker',
    points: 190,
    size: { min: 1, max: 1, models: 1, resizable: false },
    toggles: [],
    models: [],
    choices: [
      {
        key: 'cannons',
        name: 'Replace excruciator cannons',
        chosen: 'cannons',
        optional: false,
        carried: false,
        room: 1,
        uniform: false,
        owner: null,
        options: [
          {
            id: 'cannons',
            name: 'Two excruciator cannons',
            pieceCounts: [{ name: 'Excruciator cannon', count: 2 }],
            count: 1,
            points: 0,
            min: 0,
            max: 1,
          },
        ],
      },
    ],
  }
  const markup = loadoutMarkup(unit, [gun('Missile launcher', 1), gun('Excruciator cannon', 2)])
  // Carried, it has a row of its own beside the choice that named it.
  expect(markup).toContain('aria-label="Excruciator cannon"')
})

describe('a unit read in battle', () => {
  const weapon = (name: string, type: string) => ({ id: name, name, type, values: [{ name: 'A', value: '2' }] })
  const unit: LoadoutUnit = {
    entryId: 'squad',
    name: 'Squad',
    points: 60,
    size: { min: 5, max: 5, models: 5, resizable: false },
    toggles: [],
    models: [],
    choices: [],
  }
  const markup = () =>
    loadoutMarkup(unit, [weapon('Lasgun', 'Ranged Weapons'), weapon('Chainsword', 'Melee Weapons')], false, {
      showOptions: false,
      standing: { fallen: (carries) => carries('Chainsword'), sought: (carries) => carries('Lasgun'), left: () => undefined },
    })
  const tag = (name: string) => markup().slice(markup().lastIndexOf('<div', markup().indexOf(`>${name}<`)), markup().indexOf(`>${name}<`))

  it('marks a weapon nobody standing carries', () => {
    expect(tag('Chainsword')).toContain('data-fallen="true"')
  })

  it('marks the weapon of the models a player asked to see', () => {
    expect(tag('Lasgun')).toContain('data-sought="true"')
  })
})

it('groups firing profiles under one weapon within a paired loadout', () => {
  const markup = renderToStaticMarkup(
    createElement(WargearRow, {
      name: 'Blade and Blaster',
      pieces: ['Blade', 'Blaster'],
      count: 1,
      abilities: [],
      rules: [],
      weapons: ['Blade', '➤ Blaster - Focused', '➤ Blaster - Dispersed'].map((name) => ({
        id: name,
        name,
        type: 'Ranged Weapons',
        values: [{ name: 'A', value: '2' }],
      })),
    }),
  )
  expect(markup).toContain('aria-label="Blaster profiles"')
  expect(markup).toContain('2 profiles')
  expect(markup).toContain('Focused')
  expect(markup).toContain('Dispersed')
  expect(markup).not.toContain('aria-label="blade profiles"')
})

it('keeps loadout weapon stats visible without a collapse control', () => {
  const markup = renderToStaticMarkup(
    createElement(WargearRow, {
      name: 'Rifle',
      count: 1,
      abilities: [],
      rules: [],
      weapons: [{ id: 'rifle', name: 'Rifle', type: 'Ranged Weapons', values: [{ name: 'Range', value: '24"' }] }],
    }),
  )

  expect(markup).toContain('Range')
  expect(markup).not.toContain('aria-expanded')
  expect(markup).not.toContain('hidden=""')
})

it('omits a loadout container when its nested choices already control every piece', () => {
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(ModelCard, {
        model: {
          name: 'Leader',
          fixed: [],
          members: [{ id: 'leader', choiceKey: null, baseCount: 1 }],
          rows: [
            { name: 'Blade and Rifle', pieces: ['Blade', 'Rifle'], choiceKey: 'weapons', optionId: 'pair' },
            { name: 'Blade', choiceKey: 'weapons/pair/melee', optionId: 'blade' },
            { name: 'Rifle', choiceKey: 'weapons/pair/ranged', optionId: 'rifle' },
          ],
        },
        choices: [
          { key: 'weapons', id: 'pair', name: 'Blade and Rifle' },
          { key: 'weapons/pair/melee', id: 'blade', name: 'Blade' },
          { key: 'weapons/pair/ranged', id: 'rifle', name: 'Rifle' },
        ].map(({ key, id, name }) => ({
          key,
          name,
          chosen: id,
          optional: false,
          carried: false,
          room: 1,
          uniform: false,
          owner: null,
          options: [{ id, name, count: 1, points: 0, min: 0, max: 1 }],
        })),
        stands: null,
        weapons: [],
        abilities: [],
        rules: [],
        editable: true,
        onChoose: () => undefined,
        onSpread: () => undefined,
      }),
    ),
  )

  expect(markup).not.toContain('Blade and Rifle')
  expect(markup).toContain('>Blade</span>')
  expect(markup).toContain('>Rifle</span>')
})

it('keeps the weapons of an inactive customizable loadout in separate boxes', () => {
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(ModelCard, {
        model: {
          name: 'Leader',
          fixed: [],
          members: [{ id: 'leader', choiceKey: null, baseCount: 1 }],
          rows: [
            { name: 'Blade and Rifle', pieces: ['Blade', 'Rifle'], separatePieces: true, choiceKey: 'weapons', optionId: 'pair' },
            { name: 'Great axe', choiceKey: 'weapons', optionId: 'axe' },
          ],
        },
        choices: [
          {
            key: 'weapons',
            name: 'Weapons',
            chosen: 'axe',
            optional: false,
            carried: false,
            room: 1,
            uniform: false,
            owner: { id: 'leader', name: 'Leader', profile: null },
            options: [
              { id: 'pair', name: 'Blade and Rifle', count: 0, points: 0, min: 0, max: 1, default: true },
              { id: 'axe', name: 'Great axe', count: 1, points: 0, min: 0, max: 1 },
            ],
          },
        ],
        stands: null,
        weapons: [],
        abilities: [],
        rules: [],
        editable: true,
        onChoose: () => undefined,
        onSpread: () => undefined,
      }),
    ),
  )

  expect(markup).not.toContain('Blade and Rifle')
  expect(markup).toContain('aria-label="More Blade"')
  expect(markup).toContain('aria-label="More Rifle"')
  expect(markup.match(/<li /g)).toHaveLength(3)
})

describe('loadout loading state', () => {
  it('does not ask for a selection while the selected unit is resolving', () => {
    const markup = loadoutMarkup(null, [], true)

    expect(markup).toContain('aria-label="Loading loadout"')
    expect(markup).not.toContain('Select a unit from the roster')
  })
})

it('counts a carried weapon once when it has alternate profiles', () => {
  const markup = renderToStaticMarkup(
    createElement(WeaponSummary, {
      title: 'Ranged weapons',
      rules: [],
      weapons: ['➤ Blaster - Focused', '➤ Blaster - Dispersed'].map((name) => ({
        id: name,
        name,
        count: 2,
        type: 'Ranged Weapons',
        values: [],
      })),
    }),
  )
  expect(markup).toContain('<span class="readout text-faint">2</span>')
})

it("reads an allied unit's battle choices with its list's book, as the simulator reads the list", () => {
  // An ally is read with its own book, and the list's names the Detachments and rules its choices come from.
  const queryClient = new QueryClient()
  const unit: LoadoutUnit = {
    entryId: 'ally',
    name: 'Ally',
    points: 60,
    size: { min: 1, max: 1, models: 1, resizable: false },
    toggles: [],
    models: [],
    choices: [],
  }
  const picks = [{ entryId: 'ally', catalogueId: 'ally-book' }]
  const sheet = datasheetFixture({ id: 'ally', slug: 'ally', name: 'Ally', points: 60, profiles: [] })
  const sheets: NonNullable<Awaited<ReturnType<typeof loadoutDatasheets>>> = {
    selected: sheet,
    available: sheet,
    carriers: [],
  }
  queryClient.setQueryData(loadoutDatasheetsQuery('ally-book', 'ally', [], picks, 0, undefined, false, 'list-book').queryKey, sheets)
  const stances = {
    id: 'army:stances',
    name: 'Battle Stances',
    source: 'Army rule',
    scope: 'unit',
    description:
      'At the start of the battle round, you can select one of the Battle Stances below. Until the end of the battle round, that Battle Stance is active for your army, and all units from your army that have the Battle Stances ability gain the relevant abilities shown below.\n\n### HOLD STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[HEAVY]** ability.\n\n### ADVANCE STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[ASSAULT]** ability.',
  }
  queryClient.setQueryData(combatantDatasheetQuery('list-book', 'ally', [], picks, 0).queryKey, {
    rules: [stances],
    battleChoiceAllowances: [],
  } as never)
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(Loadout, {
        catalogueId: 'ally-book',
        listCatalogueId: 'list-book',
        battleChoices: 'roster:list',
        unit,
        detachmentIds: [],
        picks,
        pickIndex: 0,
        onChoose: () => undefined,
        onSpread: () => undefined,
      }),
    ),
  )
  expect([markup.includes('aria-label="In battle"'), markup.includes('Battle Stances')]).toEqual([true, true])
})

describe('a pick no catalogue datasheet stands for', () => {
  const unit: LoadoutUnit = {
    entryId: 'vs:armiger',
    name: 'Armiger',
    points: 140,
    size: { min: 1, max: 1, models: 1, resizable: false },
    toggles: [],
    models: [],
    choices: [],
  }
  const picks = [{ entryId: unit.entryId, catalogueId: 'ally-book' }]
  const markup = (queryClient: QueryClient) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Loadout, {
          catalogueId: 'ally-book',
          listCatalogueId: 'list-book',
          unit,
          detachmentIds: [],
          picks,
          pickIndex: 0,
          onChoose: () => undefined,
          onSpread: () => undefined,
          unavailable: createElement('p', null, 'No loadout read'),
        }),
      ),
    )

  it('asks for its loadout rather than standing in for it before any answer', () => {
    const shown = markup(new QueryClient())
    expect([shown.includes('aria-label="Loading loadout"'), shown.includes('No loadout read')]).toEqual([true, false])
  })

  it('shows the loadout read from its VS build, with its own book and its list’s', () => {
    const queryClient = new QueryClient()
    const sheet = datasheetFixture({
      id: unit.entryId,
      slug: '',
      name: unit.name,
      points: null,
      profiles: [{ id: 'cannon', name: 'Test Cannon', type: 'Ranged Weapons', count: 1, values: [{ name: 'A', value: '2' }] }],
    })
    const sheets: NonNullable<Awaited<ReturnType<typeof loadoutDatasheets>>> = {
      selected: sheet,
      available: sheet,
      carriers: [],
    }
    queryClient.setQueryData(
      loadoutDatasheetsQuery('ally-book', unit.entryId, [], picks, 0, undefined, false, 'list-book').queryKey,
      sheets,
    )
    expect(markup(queryClient)).toContain('aria-label="Test Cannon"')
  })
})

describe('a customised unit in the pane', () => {
  const unit: LoadoutUnit = {
    entryId: 'captain',
    name: 'Captain',
    points: 90,
    size: { min: 1, max: 1, models: 1, resizable: false },
    toggles: [],
    models: [],
    choices: [],
  }
  const custom = { units: { captain: { toughness: 6, invulnerable: 3 } }, weapons: { bolter: { strength: 5 } } }
  const profiles = (toughness: string, invulnerable: string | null, strength: string, weapon = 'bolter'): Datasheet['profiles'] => [
    {
      id: 'vs:captain',
      name: 'Captain',
      type: 'Unit',
      values: ['M:6"', `T:${toughness}`, 'SV:3+', 'W:5', 'LD:6+', 'OC:1', ...(invulnerable ? [`InSv:${invulnerable}`] : [])].map(
        (value) => {
          const [name, figure] = value.split(':') as [string, string]
          return { name, value: figure }
        },
      ),
    },
    {
      id: weapon,
      name: 'Bolter',
      type: 'Ranged Weapons',
      values: ['Range:24"', 'A:2', 'BS:2+', `S:${strength}`, 'AP:-1', 'D:2'].map((value) => {
        const [name, figure] = value.split(':') as [string, string]
        return { name, value: figure }
      }),
    },
  ]
  /** The pane for the customised Captain, its datasheet read with the customisation and, for the steppers, without. */
  function pane(
    customStats: Parameters<typeof Loadout>[0]['customStats'],
    {
      shown = profiles('6', '3+', '5'),
      printed = profiles('4', '4+', '4'),
      stored = custom,
      persistedRoster,
      typed,
    }: {
      shown?: Datasheet['profiles']
      printed?: Datasheet['profiles']
      stored?: CustomUnit
      persistedRoster?: { id: string }
      /** Saves VS Data holds for the Captain against some attacks, which the statline leaves out. */
      typed?: VsDataInvulnerableSave[]
    } = {},
  ) {
    const queryClient = new QueryClient()
    if (typed)
      queryClient.setQueryData(ruleUnitsQuery(null).queryKey, {
        units: { captain: { id: 'captain', sizes: [], models: [], options: [], invulnerableSaves: typed } },
        aliases: {},
        abilities: {},
      })
    const sheet = (values: Datasheet['profiles']) => {
      const read = datasheetFixture({ id: 'captain', slug: 'captain', name: 'Captain', points: 90, profiles: values })
      return { selected: read, available: read, carriers: [] }
    }
    const picks = [{ entryId: 'captain', custom: stored }]
    queryClient.setQueryData(loadoutDatasheetsQuery('catalogue', 'captain', [], picks, 0, persistedRoster).queryKey, sheet(shown))
    queryClient.setQueryData(loadoutDatasheetsQuery('catalogue', 'captain', [], [{ entryId: 'captain' }], 0).queryKey, sheet(printed))
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Loadout, {
          catalogueId: 'catalogue',
          unit,
          detachmentIds: [],
          picks,
          pickIndex: 0,
          onChoose: () => undefined,
          onSpread: () => undefined,
          persistedRoster,
          customStats: { ...customStats, custom: stored },
        }),
      ),
    )
  }
  const count = (markup: string, text: string) => markup.split(text).length - 1
  /** Whether the button `label` can be pressed: its own tag has no `disabled`, which its classes' `disabled:` variants also spell. */
  const pressable = (markup: string, label: string) => {
    const tag = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(markup)?.[0]
    return tag !== undefined && !/\sdisabled=""/.test(tag)
  }
  /** The Invuln stepper's count, and whether its Reset and Fewer can be pressed. */
  const invuln = (markup: string) => {
    const at = markup.indexOf('data-step="invulnerable save"')
    const stepper = markup.slice(at, markup.indexOf('aria-label="More invulnerable save"', at))
    return {
      count: /aria-label="invulnerable save modifier"[^>]*>(?:<[^>]+>)*([^<]+)</.exec(stepper)?.[1],
      reset: pressable(stepper, 'Reset invulnerable save'),
      fewer: pressable(stepper, 'Fewer invulnerable save'),
    }
  }
  /** Each row of the pane's saves, without the ids that differ from render to render. */
  const savesRows = (markup: string) => {
    const rows: string[] = []
    for (let at = markup.indexOf('data-slot="invulnerable-save"'); at >= 0;) {
      const start = markup.lastIndexOf('<', at)
      const tag = /^<(\w+)/.exec(markup.slice(start))![1]!
      const tags = new RegExp(`<(/?)${tag}\\b`, 'g')
      tags.lastIndex = start
      let depth = 0
      let close = start
      for (let found = tags.exec(markup); found; found = tags.exec(markup)) {
        depth += found[1] ? -1 : 1
        close = found.index
        if (!depth) break
      }
      const end = markup.indexOf('>', close) + 1
      rows.push(markup.slice(start, end).replace(/\s(id|aria-describedby|aria-controls|aria-labelledby)="[^"]*"/g, ''))
      at = markup.indexOf('data-slot="invulnerable-save"', end)
    }
    return rows
  }
  /** The Captain's line as read with an Enhancement giving it `roll`, over none it prints. */
  const enhanced = (roll: string) =>
    profiles('4', roll, '4').map((profile) => ({
      ...profile,
      values: profile.values.map((value) => (value.name === 'InSv' ? { ...value, baseValue: '', modifiers: ['Voidstone'] } : value)),
    }))
  const rangedAndMelee: VsDataInvulnerableSave[] = [
    { profile: 'captain', roll: 6, against: 'ranged' },
    { profile: 'captain', roll: 4, against: 'melee' },
  ]

  it('reads as main’s pane outside customise mode, its changed figures marked and nothing to change them', () => {
    const markup = pane({ custom })
    expect(markup).not.toContain('aria-label="Change ')
    expect(markup).not.toContain('Customis')
    expect(markup).toContain('T 6, modified from 4 by Custom')
    expect(markup).toContain('S 5, modified from 4 by Custom')
    expect(markup).toContain('Invulnerable save 3+, modified from 4+ by Custom')
    expect(count(markup, 'data-slot="invulnerable-save"')).toBe(1)
  })

  it('changes each figure and weapon in customise mode, the invulnerable save set beside the statline and shown as outside it', () => {
    const markup = pane({ custom, onChange: () => undefined })
    expect(markup).toContain('aria-label="Change T, 6"')
    // Each weapon figure opens its own stepper, as the statline's do, named by its weapon.
    expect(markup).toContain('aria-label="Change Bolter S, 5"')
    expect(markup).not.toContain('Customis')
    expect(markup).toContain('>Invuln<')
    expect(savesRows(markup)).toEqual(savesRows(pane({ custom })))
  })

  it('marks a shared list’s changed figures from the datasheet, not from the customised read it shares a key with', () => {
    const markup = pane({ custom }, { persistedRoster: { id: 'saved' } })
    expect(markup).toContain('T 6, modified from 4 by Custom')
  })

  it('keeps a save the datasheet does not print changed, so it can be reset, once the pane reads it back', () => {
    const markup = pane(
      { custom, onChange: () => undefined },
      { shown: profiles('4', '6+', '4'), printed: profiles('4', null, '4'), stored: { units: { captain: { invulnerable: 6 } } } },
    )
    expect(markup).toMatch(/aria-label="Reset invulnerable save"(?![^>]*disabled)/)
  })

  it.each(['4+', '3+'])('keeps a stored 4+ changeable in customise mode once an Enhancement gives the unit %s', (roll) => {
    const stored = { units: { captain: { invulnerable: 4 } } }
    const markup = pane({ custom: stored, onChange: () => undefined }, { shown: enhanced(roll), printed: enhanced(roll), stored })
    // The stepper sets the unit's own save, whatever an Enhancement gives: the stored roll, Reset, and None below it.
    expect(invuln(markup)).toEqual({ count: '4+', reset: true, fewer: true })
  })

  it('keeps None for a unit holding saves against ranged and melee attacks and given one by an Enhancement', () => {
    const shown = enhanced('5+')
    const markup = pane({ custom: {}, onChange: () => undefined }, { shown, printed: shown, stored: {}, typed: rangedAndMelee })
    expect(invuln(markup)).toMatchObject({ reset: false, fewer: true })
  })

  it.each([
    ['an Enhancement’s', enhanced('5+'), undefined],
    ['an Enhancement’s, beside saves against ranged and melee attacks,', enhanced('5+'), rangedAndMelee],
    ['saves against ranged and melee attacks', profiles('4', null, '4'), rangedAndMelee],
  ])('shows %s save in customise mode as outside it', (_, shown, typed) => {
    const options = { shown, printed: shown, stored: {}, typed }
    const rows = savesRows(pane({ custom: {} }, options))
    expect(rows.length).toBeGreaterThan(0)
    expect(savesRows(pane({ custom: {}, onChange: () => undefined }, options))).toEqual(rows)
  })

  it('changes the copy of a weapon an Enhancement improves on its printed line', () => {
    const upgraded = 'bolter|upgraded:relic'
    const markup = pane(
      { custom, onChange: () => undefined },
      {
        shown: profiles('4', '4+', '6', upgraded),
        printed: profiles('4', '4+', '4', upgraded),
        stored: { weapons: { bolter: { strength: 6 } } },
      },
    )
    expect(markup).toMatch(/aria-label="Change Bolter S, 6"[^>]*bg-custom\/10/)
  })
})

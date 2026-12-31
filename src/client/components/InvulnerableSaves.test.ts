import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { InvulnerableSaveRows, saveLines, shownSaves } from './InvulnerableSaves'

const profile = (value: string, modifiers?: string[]) => ({
  id: 'paladin',
  name: 'Knight Paladin',
  type: 'Unit',
  values: [{ name: 'InSv', value, ...(modifiers ? { modifiers } : {}) }],
})
const typed = [{ profile: 'imperial-knights.knight-paladin', roll: 5, against: 'ranged' as const }]

it('shows VS Data’s typed save in place of the catalogue’s figure', () =>
  expect(shownSaves({ profiles: [profile('5+*')] }, typed).map(({ value, scope }) => [value, scope])).toEqual([
    ['5+', 'Against ranged attacks'],
  ]))

it('shows the catalogue’s figure where VS Data has no save for the unit', () =>
  expect(shownSaves({ profiles: [profile('5+*')] }, undefined).map(({ value }) => value)).toEqual(['5+*']))

it('shows a save the roster grants as the catalogue projects it', () =>
  expect(shownSaves({ profiles: [profile('4+', ['Enhancement'])] }, typed).map(({ value }) => value)).toEqual(['4+']))

it('shows each of a profile’s saves with the attacks it is against', () =>
  expect(
    shownSaves({ profiles: [profile('4+* / 6+')] }, [
      { profile: 'drukhari.wyches', roll: 6, against: 'ranged' },
      { profile: 'drukhari.wyches', roll: 4, against: 'melee' },
    ]).map(({ value, scope }) => [value, scope]),
  ).toEqual([
    ['6+', 'Against ranged attacks'],
    ['4+', 'Against melee attacks'],
  ]))

it('shows a save only some models bear by those models, apart from the line they share', () =>
  expect(
    shownSaves(
      {
        profiles: [{ id: 'voidreaver', name: 'Corsair Voidreaver', type: 'Unit', values: [] }],
        bearerSaves: [{ model: 'Voidreaver Felarch', bearers: 1, value: '4+', source: 'Mistshield' }],
      },
      undefined,
    ).map(({ model, value }) => [model, value]),
  ).toEqual([['Voidreaver Felarch (Mistshield)', '4+']]))

it('keeps a bearer’s save on its bearers beside VS Data’s typed saves for the unit', () =>
  expect(
    shownSaves(
      {
        profiles: [profile('5+*')],
        bearerSaves: [{ model: 'Knight Paladin', bearers: 1, value: '4+', source: 'Ion shield' }],
      },
      typed,
    ).map(({ model, value }) => [model, value]),
  ).toEqual([
    [undefined, '5+'],
    ['Knight Paladin (Ion shield)', '4+'],
  ]))

it('marks a save only a customisation sets, keeping VS Data’s typed saves for the other lines', () => {
  const custom = {
    id: 'vs:drukhari.wyches',
    name: 'Wyches',
    type: 'Unit',
    values: [{ name: 'InSv', value: '3+', baseValue: '6+', modifiers: ['Custom'] }],
  }
  const other = { id: 'vs:drukhari.hekatrix', name: 'Hekatrix', type: 'Unit', values: [{ name: 'InSv', value: '6+' }] }
  expect(
    shownSaves({ profiles: [custom, other], customSaves: ['drukhari.wyches'] }, [
      { profile: 'drukhari.wyches', roll: 6, against: 'ranged' },
      { profile: 'drukhari.hekatrix', roll: 4, against: 'melee' },
    ]).map(({ value, customFrom }) => [value, customFrom]),
  ).toEqual([
    ['4+', undefined],
    ['3+', '6+'],
  ])
})

it('leaves a save an Enhancement changes unmarked, a customised one too', () => {
  expect(shownSaves({ profiles: [profile('4+', ['Iron Halo'])] }, typed).map(({ customFrom }) => customFrom)).toEqual([undefined])
  expect(shownSaves({ profiles: [profile('4+', ['Custom', 'Iron Halo'])] }, typed).map(({ customFrom }) => customFrom)).toEqual([undefined])
})

it('shows a save a custom unit sets in place of VS Data’s for its line', () =>
  expect(
    shownSaves({ profiles: [{ ...profile('5+'), id: 'vs:drukhari.wyches' }], customSaves: ['drukhari.wyches'] }, [
      { profile: 'drukhari.wyches', roll: 6, against: 'ranged' },
      { profile: 'drukhari.wyches', roll: 4, against: 'melee' },
    ]).map(({ value }) => value),
  ).toEqual(['5+']))

const lines = (...args: Parameters<typeof saveLines>) =>
  saveLines(...args).map(({ holders, figures }) => [holders, figures.map(({ value }) => value)])

it('shows a save every model holds once, naming none', () =>
  expect(
    lines(
      [
        { key: 'dragon', model: 'Fire Dragon', value: '5+' },
        { key: 'exarch', model: 'Fire Dragon Exarch', value: '5+' },
      ],
      ['Fire Dragon', 'Fire Dragon Exarch'],
    ),
  ).toEqual([[[], ['5+']]]))

it('names the holders of a save that some of the unit’s models lack', () =>
  expect(lines([{ key: 'exarch', model: 'Exarch', value: '5+' }], ['Guardian', 'Exarch'])).toEqual([[['Exarch'], ['5+']]]))

it('names the models of each save where they differ', () =>
  expect(
    lines(
      [
        { key: 'guardian', model: 'Guardian', value: '5+' },
        { key: 'exarch', model: 'Exarch', value: '4+' },
      ],
      ['Guardian', 'Exarch'],
    ),
  ).toEqual([
    [['Guardian'], ['5+']],
    [['Exarch'], ['4+']],
  ]))

it('puts ranged and melee saves on one line, and a save with a condition on its own', () => {
  const summary = { blocks: [{ paragraph: [{ text: 'While leading a unit.' }] }], questions: [] }
  expect(
    lines(
      [
        { key: 'ranged', value: '6+', scope: 'Against ranged attacks' },
        { key: 'melee', value: '4+', scope: 'Against melee attacks' },
        { key: 'conditional', value: '3+', summary },
      ],
      ['Wych'],
    ),
  ).toEqual([
    [[], ['6+', '4+']],
    [[], ['3+']],
  ])
})

it('reads the catalogue’s ranged and melee saves as VS Data’s, so nothing moves when those load', () =>
  expect(lines([{ key: 'wych', value: '6+ (Ranged) / 4+ (Melee)' }], ['Wych'])).toEqual([[[], ['6+', '4+']]]))

it('stands each save of a unit of several models in its table’s Save column', () => {
  const saves = [
    { key: 'ranged', value: '5+', scope: 'Against ranged attacks' },
    { key: 'melee', value: '4+', scope: 'Against melee attacks' },
    {
      key: 'conditional',
      model: 'Howling Banshee Exarch',
      value: '3+',
      summary: { blocks: [{ paragraph: [{ text: 'While leading a unit.' }] }], questions: [] },
    },
  ]
  const rows = createElement(InvulnerableSaveRows, {
    saves,
    models: ['Howling Banshee', 'Howling Banshee Exarch'],
    look: 'pane',
    columns: ['movement', 'toughness', 'save', 'wounds', 'leadership', 'objective-control'],
  })
  const markup = renderToStaticMarkup(createElement('table', null, createElement('tbody', null, rows)))
  const cells = markup
    .split('<tr')
    .slice(1)
    .map((row) => [...row.matchAll(/<td(?: colSpan="(\d)")?/gi)].map((cell) => Number(cell[1] ?? 1)))
  expect(cells).toEqual([
    [2, 1, 3],
    [2, 1, 3],
    [2, 1, 3],
    // The condition's own row, right under its save.
    [7],
  ])
  expect(markup).toMatch(/Howling Banshee Exarch.*3\+.*While leading a unit\./)
})

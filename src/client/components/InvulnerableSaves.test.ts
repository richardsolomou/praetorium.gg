import { expect, it } from 'vitest'
import { shownSaves } from './InvulnerableSaves'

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

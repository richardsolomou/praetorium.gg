import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { EitherChoice, OptionAbilities, SpecialChoice, SpreadChoice } from './LoadoutControls'
import { ruleSummariesQuery, ruleUnitsQuery } from '../../../queries/references'
import type { VsDataUnits } from '../../../../shared/vsData'

const said = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
const owners = {
  support: 'marines-catalogue#@space-marines.deathwatch-support',
  spear: 'marines-catalogue#@deathwatch.black-spear-task-force',
}
const choice = (option: { description?: string }) => ({
  key: 'enhancements',
  name: 'Enhancements',
  chosen: 'beacon',
  optional: true,
  carried: true,
  room: 1,
  uniform: true,
  owner: null,
  kind: 'enhancement' as const,
  options: [{ id: 'beacon', name: 'Beacon Angelis', points: 25, count: 1, min: 0, max: 1, detachment: 'spear', ...option }],
})
const shown = (option: { description?: string }) => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {},
    aliases: {},
    abilities: {
      'space-marines.deathwatch-support.beacon-angelis': said('Deathwatch Support beacon.'),
      'deathwatch.black-spear-task-force.beacon-angelis': said('Black Spear beacon.'),
    },
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  client.setQueryData(ruleSummariesQuery('2df30069').queryKey, { records: {}, texts: {}, entries: {} })
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(SpecialChoice, {
        choice: choice(option),
        unitName: 'Captain',
        editable: false,
        onChoose: () => {},
        detachmentRuleOwners: owners,
      }),
    ),
  )
}

it('explains an enhancement by the record of the list’s detachment it belongs to, not another detachment’s of that name', () => {
  const markup = shown({ description: '⟦2df30069:plain:47ec78527ac7a330⟧' })
  expect([markup.includes('Black Spear beacon.'), markup.includes('Deathwatch Support beacon.')]).toEqual([true, false])
})

it('explains an enhancement the catalogue prints no text for by its detachment’s record', () =>
  expect(shown({})).toContain('Black Spear beacon.'))

it('gives a wargear rule no heading when it only repeats its option’s name, spelt with the other apostrophe', () =>
  expect(
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(OptionAbilities, {
          option: { name: 'Pech’ra' },
          abilities: [{ id: 'pechra', name: "Pech'ra", description: 'Rule text.', kind: 'wargear' }],
          rules: [],
        }),
      ),
    ),
  ).not.toContain('Pech'))

it('says a unit-wide choice’s place before its name, picked or counted', () => {
  const grapnels = {
    key: 'grapnels',
    name: 'Grapnel launchers',
    chosen: '',
    optional: true,
    carried: false,
    room: 1,
    uniform: false,
    owner: null,
    slotLabel: 'Back',
    options: [{ id: 'grapnel', name: 'Grapnel launcher', points: 0, count: 0, min: 0, max: 1 }],
  }
  const described = { weapons: [], abilities: [], rules: [] }
  const text = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
    renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, element)).replace(/<[^>]+>/g, '')

  expect([
    text(createElement(EitherChoice, { choice: grapnels, unitName: 'Reivers', editable: false, onChoose: () => {}, ...described })),
    text(createElement(SpreadChoice, { choice: { ...grapnels, room: 5 }, editable: false, onSpread: () => {}, ...described })),
  ]).toEqual([expect.stringContaining('Back · Grapnel launchers'), expect.stringContaining('Back · Grapnel launchers')])
})

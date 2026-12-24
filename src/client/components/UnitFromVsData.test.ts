import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ruleUnitsPartQuery, ruleUnitsQuery } from '../queries/references'
import { vsDataUnitSchema } from '../../shared/vsData'
import { SummaryById } from './RuleText'
import { unitOption } from '../../shared/vsDataUnitLines'
import {
  DatasheetUnit,
  datasheetUnit,
  unitTransport,
  useDatasheetAbilitySummary,
  useVsDataSummaries,
  useVsDataUnit,
} from './UnitFromVsData'
import { VS_DATA_INDEX, vsDataPart } from '../../shared/vsDataParts'
import type { VsDataUnits } from '../../shared/vsData'

it('bolds the keywords a transport carries, as BSData prints them', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: {
        loads: [[{ count: 'models', limit: 12, selectors: ['ASTRA MILITARUM INFANTRY'] }]],
        excluded: [{ selectors: ['ARTILLERY'] }],
      },
    }),
  ).toEqual([
    [{ text: 'Carries 12 ' }, { text: 'ASTRA MILITARUM INFANTRY', bold: true }, { text: ' models.' }],
    [{ text: 'Cannot carry ' }, { text: 'ARTILLERY', bold: true }, { text: ' models.' }],
  ])
})

it('names the units an exclusion excepts', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { excluded: [{ selectors: ['YNNARI'], except: ['ASURYANI'] }] },
  })
  expect(unitTransport(unit)).toEqual([
    [
      { text: 'Cannot carry ' },
      { text: 'YNNARI', bold: true },
      { text: ' models, except ' },
      { text: 'ASURYANI', bold: true },
      { text: ' models.' },
    ],
  ])
})

it('reads an exclusion by Wounds alone', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { excluded: [{ moreWoundsThan: 3, except: ['CHARACTER'] }] },
  })
  expect(unitTransport(unit)).toEqual([
    [{ text: 'Cannot carry models with more than 3 Wounds, except ' }, { text: 'CHARACTER', bold: true }, { text: ' models.' }],
  ])
})

it('refuses an exclusion naming neither selectors nor Wounds', () => {
  expect(
    vsDataUnitSchema.safeParse({ sizes: [], models: [], options: [], transport: { excluded: [{ except: ['CHARACTER'] }] } }).success,
  ).toBe(false)
})

it('names the Wounds above which a model takes more space', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: { space: [{ moreWoundsThan: 1, size: 3 }] },
  })
  expect(unitTransport(unit)).toEqual([[{ text: 'Each model with more than 1 Wound takes the space of 3 models.' }]])
})

it('names the cap within an allowance, as a Sokar-pattern Stormbird’s one Rhino', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: {
      loads: [
        [{ count: 'models', limit: 55, selectors: ['ADEPTUS ASTARTES INFANTRY', 'RHINO'], upTo: [{ limit: 1, selectors: ['RHINO'] }] }],
      ],
      space: [{ selectors: ['RHINO'], size: 25 }],
    },
  })
  expect(unitTransport(unit)).toEqual([
    [
      { text: 'Carries 55 ' },
      { text: 'ADEPTUS ASTARTES INFANTRY', bold: true },
      { text: ' or ' },
      { text: 'RHINO', bold: true },
      { text: ' models (up to 1 ' },
      { text: 'RHINO', bold: true },
      { text: ' model).' },
    ],
    [{ text: 'RHINO', bold: true }, { text: ' models take the space of 25 models.' }],
  ])
})

it('says a transport seats some models by their Wounds, without the spaces an older reader sizes them by', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: {
      loads: [[{ count: 'models', limit: 48, selectors: ['T’AU EMPIRE INFANTRY'], byWounds: [{ limit: 6, selectors: ['BATTLESUIT'] }] }]],
      space: [{ selectors: ['BATTLESUIT'], moreWoundsThan: 3, size: 4 }],
    },
  })
  expect(unitTransport(unit).map((runs) => runs.map((run) => run.text).join(''))).toEqual([
    'Carries 48 T’AU EMPIRE INFANTRY models (including up to 6 BATTLESUIT models, each taking the space of as many models as its Wounds).',
  ])
})

it('names the models a transport sizes apart from their unit', () => {
  const unit = vsDataUnitSchema.parse({
    sizes: [],
    models: [],
    options: [],
    transport: {
      space: [{ selectors: ['DEATH KORPS GRENADIER SQUAD'], size: 2 }],
      modelSpace: [{ models: ['Grenadier Sergeant', 'Grenadiers'], size: 1 }],
    },
  })
  expect(unitTransport(unit).map((runs) => runs.map((run) => run.text).join(''))).toEqual([
    'DEATH KORPS GRENADIER SQUAD models take the space of 2 models.',
    'Models named Grenadier Sergeant or Grenadiers take the space of 1 model, whatever their keywords.',
  ])
})

it('leaves a transport’s Firing Deck to its core ability', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: { loads: [[{ count: 'models', limit: 6, selectors: ['ASTRA MILITARUM INFANTRY'] }]], firingDeck: 12 },
    }),
  ).toEqual([[{ text: 'Carries 6 ' }, { text: 'ASTRA MILITARUM INFANTRY', bold: true }, { text: ' models.' }]])
})

it('counts one model of an allowance in the singular', () => {
  expect(
    unitTransport({
      sizes: [],
      models: [],
      options: [],
      transport: { loads: [[{ count: 'models', limit: 1, selectors: ['DREADNOUGHT'] }]] },
    })[0],
  ).toEqual([{ text: 'Carries 1 ' }, { text: 'DREADNOUGHT', bold: true }, { text: ' model.' }])
})

it('lists the limits on an option’s choices under what the option allows', () => {
  expect(
    unitOption({
      carrier: 'Nob',
      choose: { min: 0, max: 1 },
      choices: ['Big Choppa', 'Power Klaw'],
      replaces: [['Choppa', 1]],
      caps: [{ choices: ['Power Klaw'], max: 1, perModels: 5 }],
    }),
  ).toEqual([
    { paragraph: [{ text: 'Each Nob can take Big Choppa or Power Klaw in place of Choppa.' }] },
    { list: 'unordered', items: [[{ text: 'At most 1 Power Klaw for every 5 models.' }]] },
  ])
})

it('says a limit counts the same choices in the unit’s other options', () => {
  expect(
    unitOption({
      carrier: 'Corsair Voidreaver',
      choose: { min: 0, max: 1 },
      choices: ['Blaster', 'Shredder'],
      replaces: [['Power sword', 1]],
      caps: [{ choices: ['Blaster', 'Shredder'], max: 1, perModels: 5, shared: true }],
    })[1],
  ).toEqual({ list: 'unordered', items: [[{ text: 'At most 1 Blaster or Shredder for every 5 models, across the unit’s options.' }]] })
})

it('names the swap an option also takes the place of', () => {
  expect(
    unitOption({
      carrier: 'Corsair Voidreaver',
      choose: { min: 0, max: 1 },
      choices: ['Blaster', 'Shredder'],
      replaces: [['Power sword', 1]],
      via: [
        {
          choices: ['Shuriken rifle'],
          replaces: [
            ['Power sword', 1],
            ['Shuriken pistol', 1],
          ],
        },
      ],
    })[0],
  ).toEqual({
    paragraph: [
      {
        text: 'Each Corsair Voidreaver can take Blaster or Shredder in place of Power sword, or of a Shuriken rifle it takes in place of Power sword and Shuriken pistol.',
      },
    ],
  })
})

it('separates choices with semicolons when one names several pieces of wargear', () => {
  expect(
    unitOption({ carrier: 'Missionary', choose: { min: 0, max: 1 }, choices: ['Meltagun', 'Holy fire and Plasma gun', 'Plasma gun'] })[0],
  ).toEqual({ paragraph: [{ text: 'Each Missionary can take Meltagun; Holy fire and Plasma gun; or Plasma gun.' }] })
})

it('says a model takes a choice it must make', () => {
  expect(unitOption({ carrier: 'Gun Servitor', choose: { min: 1, max: 1 }, choices: ['Heavy bolter', 'Heavy arc rifle'] })[0]).toEqual({
    paragraph: [{ text: 'Each Gun Servitor takes Heavy bolter or Heavy arc rifle.' }],
  })
})

it('reads the current release’s summary where a rules version failed to load, which an older reading is never shown for', () => {
  // Not retried on mount, so the failed read shows as failed rather than as asked again.
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } })
  const id = 'world-eaters.berzerker-warband.blood-tithe'
  const failed = client.getQueryCache().build(client, { queryKey: ruleUnitsPartQuery('old', 'world-eaters').queryKey })
  failed.setState({ ...failed.state, status: 'error', error: new Error('offline'), errorUpdateCount: 1, fetchStatus: 'idle' })
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    aliases: {},
    abilities: { [id]: { blocks: [{ paragraph: [{ text: 'Gain a Blood Tithe point.' }] }], questions: [] } },
  })
  function Alert() {
    const summary = useVsDataSummaries('old~cat', [id])(id)
    return createElement('p', null, summary === undefined ? 'asked' : summary ? 'current release' : 'none')
  }
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(Alert),
      createElement(SummaryById, { catalogueId: 'old~cat', id, fallback: 'unread', unpublished: 'older reading' }),
    ),
  )
  expect(markup).toBe('<p>current release</p>unread')
})

it('reads a datasheet from the index, its faction and the faction its rule is of, waiting for each and none where one fails', () => {
  const oath = { blocks: [{ paragraph: [{ text: 'Pick one enemy.' }] }], questions: [] }
  const units: VsDataUnits = {
    units: { 'ravenwing-entry': { id: 'dark-angels.ravenwing', sizes: [3], models: [], options: [] } },
    aliases: { 'oath-profile': 'space-marines.oath' },
    abilities: { 'space-marines.oath': oath },
  }
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } })
  const answer = (part: string) => client.setQueryData(ruleUnitsPartQuery(null, part).queryKey, vsDataPart(units, part))
  const said = (value: unknown) => (value === undefined ? 'asked' : value ? 'read' : 'none')
  function Sheet() {
    const unit = useVsDataUnit('cat', 'ravenwing-entry')
    const rule = useDatasheetAbilitySummary('Oath', 'oath-profile')
    return `${said(unit)} ${said(rule)}`
  }
  const shown = () =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(DatasheetUnit.Provider, { value: datasheetUnit('cat', 'ravenwing-entry') }, createElement(Sheet)),
      ),
    )
  expect(shown()).toBe('asked asked')
  answer(VS_DATA_INDEX)
  expect(shown()).toBe('asked asked')
  answer('dark-angels')
  expect(shown()).toBe('read asked')
  const marines = client.getQueryCache().build(client, { queryKey: ruleUnitsPartQuery(null, 'space-marines').queryKey })
  marines.setState({ ...marines.state, status: 'error', error: new Error('offline'), errorUpdateCount: 1, fetchStatus: 'idle' })
  expect(shown()).toBe('read none')
  answer('space-marines')
  expect(shown()).toBe('read read')
})

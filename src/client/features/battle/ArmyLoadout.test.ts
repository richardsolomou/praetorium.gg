import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { Army } from '../../sides'
import { loadoutDatasheetsQuery, setupPriceQuery } from '../../queries'
import { ArmyLoadout, standingWargear, standingWargearCounts } from './ArmyLoadout'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { normalisePicks } from '../rosters/rosterPicks'

const unit = {
  key: '0-retired-entry',
  entryId: 'retired-entry',
  name: 'Plague Marines',
  points: 90,
  models: 5,
  wargear: [{ name: 'Plague knife', count: 5 }],
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
} as UnitState
const built = {
  catalogueId: 'death-guard',
  revision: 'abc',
  limit: 2_000,
  detachment: null,
  disposition: null,
  detachmentIds: [],
  picks: [{ entryId: 'retired-entry', models: 5 }],
  units: [unit],
}
const army = { roster: { name: 'Fielded', text: '', built }, units: [unit] } as unknown as Army

describe('a fielded unit in battle', () => {
  it('shows what the list recorded when its rules version can no longer build it', () => {
    const queryClient = new QueryClient()
    const request = setupPriceQuery({ ...built, detachmentIds: [], fielded: { at: undefined } }, built.picks)
    queryClient.setQueryData(request.queryKey, { units: [] } as never)

    const markup = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement(ArmyLoadout, { army, unit })),
    )

    expect(markup).toContain('5× Plague knife')
  })
})

describe('a fielded unit whose wargear fills a named place', () => {
  it('shows its weapons without their places, as the battle counts only the survivors', () => {
    const tank = { ...unit, key: '0-tank', entryId: 'tank', name: 'Tank', models: 1, wargear: [{ name: 'Flamer', count: 1 }] } as UnitState
    const fielded = { ...built, catalogueId: 'host', picks: [{ entryId: 'tank', models: 1 }], units: [tank] }
    const priced = {
      key: 0,
      entryId: 'tank',
      name: 'Tank',
      points: 100,
      size: { min: 1, max: 1, models: 1, resizable: false },
      toggles: [],
      choices: [
        {
          key: 'hull',
          name: 'Hull',
          chosen: 'flamer',
          optional: true,
          carried: false,
          room: 1,
          uniform: false,
          owner: null,
          ownSlot: true,
          addsOnly: true,
          slotLabel: 'Hull weapon',
          options: [{ id: 'flamer', name: 'Flamer', points: 0, count: 1, min: 0, max: 1 }],
        },
      ],
      models: [
        {
          name: 'Tank',
          fixed: [],
          members: [{ id: 'tank', choiceKey: null, baseCount: 1 }],
          rows: [{ name: 'Flamer', choiceKey: 'hull', optionId: 'flamer' }],
        },
      ],
    }
    const sheet = datasheetFixture({
      id: 'tank',
      slug: 'tank',
      name: 'Tank',
      profiles: [{ id: 'flamer', name: 'Flamer', type: 'Ranged Weapons', values: [] }],
    })
    const queryClient = new QueryClient()
    const picks = normalisePicks(fielded.picks)
    queryClient.setQueryData(setupPriceQuery({ ...fielded, detachmentIds: [], fielded: { at: undefined } }, picks).queryKey, {
      units: [priced],
    } as never)
    queryClient.setQueryData(loadoutDatasheetsQuery('host', 'tank', [], picks, 0, undefined, { at: undefined }).queryKey, {
      selected: { ...sheet, detachments: [], attribution: null },
      available: { ...sheet, detachments: [], attribution: null },
      carriers: [],
      datacardJoin: 'missing',
    } as never)

    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ArmyLoadout, {
          army: { roster: { name: 'Fielded', text: '', built: fielded }, units: [tank] } as unknown as Army,
          unit: tank,
        }),
      ),
    )

    expect([markup.includes('Flamer'), markup.includes('Hull weapon')]).toEqual([true, false])
  })
})

describe('wargear in a battle with casualties', () => {
  const vanguard = {
    ...unit,
    name: 'Skitarii Vanguard',
    models: 10,
    modelLines: [
      { name: 'Skitarii Vanguard Alpha', models: 1, wargear: [{ name: 'Radium carbine', count: 1 }] },
      { name: 'Skitarii Vanguard', models: 8, wargear: [{ name: 'Radium carbine', count: 8 }] },
      {
        name: 'Omnispex',
        models: 1,
        wargear: [
          { name: 'Radium carbine', count: 1 },
          { name: 'Omnispex', count: 1 },
        ],
      },
    ],
    lines: [
      { alive: 1, damage: 0 },
      { alive: 8, damage: 0 },
      { alive: 0, damage: 0 },
    ],
  } as UnitState

  it('counts only what the models still standing carry', () => {
    expect(standingWargear(vanguard)?.left((piece) => piece === 'Radium carbine')).toBe(9)
  })
})

describe('a unit card in a battle with casualties', () => {
  it('leaves out wargear no model still standing carries', () => {
    const vanguard = {
      ...unit,
      models: 2,
      wargear: [
        { name: 'Radium carbine', count: 2 },
        { name: 'Omnispex', count: 1 },
      ],
      modelLines: [
        { name: 'Skitarii Vanguard', models: 1, wargear: [{ name: 'Radium carbine', count: 1 }] },
        {
          name: 'Omnispex',
          models: 1,
          wargear: [
            { name: 'Radium carbine', count: 1 },
            { name: 'Omnispex', count: 1 },
          ],
        },
      ],
      lines: [
        { alive: 1, damage: 0 },
        { alive: 0, damage: 0 },
      ],
    } as UnitState
    expect(standingWargearCounts(vanguard)).toEqual([{ name: 'Radium carbine', count: 1 }])
  })
})

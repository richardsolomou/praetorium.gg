// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { CustomUnit } from '../../../../core/customUnits'
import { AbilitySummary, DatasheetPanel } from './DatasheetPanel'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

type Ability = Datasheet['abilities'][number]
const ability = (id: string, name: string, kind: Ability['kind'], more: Partial<Ability> = {}): Ability => ({
  id,
  name,
  kind,
  description: null,
  ...more,
})
const abilities = [
  ability('core-ability:leader', 'Leader', 'core'),
  ability('core-ability:stealth', 'Stealth', 'core'),
  ability('granted:fnp', 'Feel No Pain 5+', 'core', { source: 'Medic' }),
  ability('faction', 'Oath of Moment', 'faction', { vsDataId: 'marines.oath' }),
  ability('own', 'Bolter Drill', 'datasheet', { vsDataId: 'marines.drill' }),
  ability('pick', 'Marks', 'datasheet', { vsDataId: 'marines.marks', offers: ['marines.mark-a'] }),
  ability('mark-a', 'Mark A', 'datasheet', { vsDataId: 'marines.mark-a' }),
]
const mount = async (element: ReactNode) => {
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  // No rule's summary is read here.
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  await act(async () => root.render(<QueryClientProvider client={client}>{element}</QueryClientProvider>))
}
const buttons = () =>
  [...document.body.querySelectorAll('button')].map((each) => each.getAttribute('aria-label') ?? each.textContent?.trim())
const press = async (name: string) => {
  const button = [...document.body.querySelectorAll('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent?.trim()) === name,
  )
  if (!button) throw new Error(`No button ${name}`)
  await act(async () => button.click())
}

it('takes the unit’s own and core abilities away and puts them back, and offers nothing for the rest', async () => {
  let stored: CustomUnit = {}
  const printed = [
    ...abilities.map((row) => (row.id === 'core-ability:leader' ? { ...row, name: 'Commander' } : row)),
    ability('core-ability:firing-deck', 'Gun Ports', 'core'),
    ability('support', 'Cohort', 'datasheet', { vsDataId: 'marines.squad.support' }),
    ability('namesake', 'Firing Deck 2', 'datasheet', { vsDataId: 'marines.squad.range-drill' }),
  ]
  function Editor() {
    const [custom, setCustom] = useState<CustomUnit>({ points: 5 })
    const onChange = (next: CustomUnit) => {
      stored = next
      setCustom(next)
    }
    return <AbilitySummary abilities={printed} vsUnitId="marines.squad" rules={[]} written={{ custom, onChange }} />
  }
  await mount(<Editor />)
  expect(buttons().filter((name) => name?.startsWith('Remove '))).toEqual([
    'Remove Stealth',
    'Remove Bolter Drill',
    'Remove Firing Deck 2',
    'Remove Marks',
    'Remove Mark A',
  ])
  await press('Remove Stealth')
  await press('Remove Marks')
  expect(stored).toEqual({
    points: 5,
    removed: [
      { id: 'core-ability:stealth', name: 'Stealth' },
      { id: 'marines.marks', name: 'Marks' },
    ],
  })
  // The options it has the player pick from go with it.
  expect(document.body.textContent).not.toContain('Mark A')
  await press('Put Stealth back')
  await press('Put Marks back')
  expect(stored).toEqual({ points: 5 })
  expect(document.body.textContent).toContain('Mark A')
})

it('says a removed ability the datasheet no longer has no longer applies, and clears it', async () => {
  let stored: CustomUnit | undefined
  const custom = {
    removed: [
      { id: 'marines.old', name: 'Old Drill' },
      { id: 'marines.drill', name: 'Bolter Drill' },
    ],
  }
  await mount(<AbilitySummary abilities={abilities} rules={[]} written={{ custom, onChange: (next) => (stored = next) }} />)
  expect(document.body.textContent).toContain('Old Drill no longer applies: the datasheet no longer has it')
  await press('Remove')
  expect(stored).toEqual({ removed: [{ id: 'marines.drill', name: 'Bolter Drill' }] })
})

it('names a removed ability to a reader, struck through, with nothing to press', async () => {
  const drill = abilities.find(({ name }) => name === 'Bolter Drill')!
  await mount(<AbilitySummary abilities={abilities} removed={[drill]} rules={[]} written={{ custom: {} }} />)
  expect([...document.body.querySelectorAll('s')].map((each) => each.textContent)).toEqual(['Removed by Custom: Bolter Drill'])
  expect(buttons().filter((name) => /^(Remove|Put) /.test(name ?? ''))).toEqual([])
})

/** The panel on the sheet the server reads once an ability is taken away: without it, and naming it apart. */
const panel = (written: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void }) => {
  const [stealth, drill] = ['Stealth', 'Bolter Drill'].map((name) => abilities.find((each) => each.name === name)!)
  const sheet: Datasheet = {
    id: 'squad',
    slug: '',
    referenceRoute: null,
    name: 'Squad',
    points: null,
    keywords: [],
    profiles: [],
    abilities: abilities.filter((each) => each !== stealth && each !== drill),
    removedAbilities: [
      { ability: stealth!, after: 'core-ability:leader' },
      { ability: drill!, after: 'faction' },
    ],
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: [],
    leaders: [],
    supporters: [],
    keywordRules: [],
  }
  return (
    <DatasheetPanel
      catalogueId="book"
      entryId="squad"
      detachmentIds={[]}
      picks={[]}
      pickIndex={null}
      embedded
      providedSheet={sheet}
      written={written}
    />
  )
}
const removed = [
  { id: 'core-ability:stealth', name: 'Stealth' },
  { id: 'marines.drill', name: 'Bolter Drill' },
]
/** The unit's abilities in the order the panel names them, whatever each name stands in. */
const order = () =>
  [...document.body.querySelectorAll('[data-slot="datasheet-content"] :is(button, s, h2, h3, span)')]
    .map((each) => abilities.find(({ name }) => name === each.lastChild?.textContent || name === each.firstChild?.textContent)?.name)
    .filter((name, at, all) => name !== undefined && all.indexOf(name) === at)

const PRINTED = ['Leader', 'Stealth', 'Feel No Pain 5+', 'Oath of Moment', 'Bolter Drill', 'Marks']

it('keeps abilities the sheet lost where the datasheet prints them, to put back while customising and struck through to a reader', async () => {
  await mount(panel({ custom: { removed }, onChange: () => {} }))
  expect(buttons()).toEqual(expect.arrayContaining(['Put Stealth back', 'Put Bolter Drill back']))
  expect(order().filter((name) => name !== 'Mark A')).toEqual(PRINTED)
  await act(async () => root.unmount())
  await mount(panel({ custom: { removed } }))
  expect([...document.body.querySelectorAll('s')].map((each) => each.textContent)).toEqual([
    'Removed by Custom: Stealth',
    'Removed by Custom: Bolter Drill',
  ])
  expect(order().filter((name) => name !== 'Mark A')).toEqual(PRINTED)
})

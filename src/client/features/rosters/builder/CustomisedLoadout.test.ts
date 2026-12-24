// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { Loadout } from './Loadout'
import type { Datasheet } from '../../../../contracts/catalogue'
import { loadoutDatasheetsQuery } from '../../../queries'
import type { LoadoutUnit } from './loadoutModel'
import { datasheetFixture } from '../../../../core/datasheet.fixtures'
import type { CustomUnit } from '../../../../core/customUnits'
import { ruleUnitsQuery } from '../../../queries/references'
import type { VsDataInvulnerableSave } from '../../../../shared/vsData'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A test that taps a figure open mounts the pane; the rest read its markup.
let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.replaceChildren()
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
  function tree(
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
    // Seeded reads stay as seeded once mounted, rather than refetching from a server the test has none of.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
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
    return createElement(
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
    )
  }
  const pane = (...args: Parameters<typeof tree>) => renderToStaticMarkup(tree(...args))
  async function mounted(...args: Parameters<typeof tree>) {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root!.render(tree(...args)))
  }
  const button = (name: string) =>
    [...document.body.querySelectorAll('button')].find((each) => (each.getAttribute('aria-label') ?? each.textContent?.trim()) === name)
  /** Presses the button `name`, once it shows, as a stepper's do a moment after its figure is tapped. */
  async function tap(name: string) {
    for (let wait = 0; wait < 50 && !button(name); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    await act(async () => button(name)!.click())
  }
  /** The page once the pane's invulnerable save, its only one, is tapped open to its stepper. */
  async function opened(...args: Parameters<typeof tree>) {
    await mounted(...args)
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label^="Change invulnerable save"]')!.click())
    for (let wait = 0; wait < 50 && !document.body.querySelector('[data-step="invulnerable save"]'); wait++)
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
    return document.body.innerHTML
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
  /** Each save the rows show: the readout outside customise mode, the figure to tap in it. */
  const savesShown = (markup: string) =>
    savesRows(markup).flatMap((row) => [
      ...[...row.matchAll(/class="readout[^"]*">([^<]+)</g)].map((found) => found[1]),
      ...[...row.matchAll(/aria-label="Change [^"]*invulnerable save, ([^",]+)/g)].map((found) => found[1]),
    ])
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

  it('changes each figure and weapon in customise mode, and the invulnerable save from its one row, each saying what it was', () => {
    const markup = pane({ custom, onChange: () => undefined })
    expect(markup).toContain('aria-label="Change T, 6, was 4"')
    // Each weapon figure opens its own stepper, as the statline's do, named by its weapon.
    expect(markup).toContain('aria-label="Change Bolter S, 5, was 4"')
    expect(markup).not.toContain('Customis')
    // The save is tapped where it reads, in the same one row as outside the mode, not set beside the statline.
    expect(markup).toContain('aria-label="Change invulnerable save, 3+, was 4+"')
    expect(count(markup, 'data-slot="invulnerable-save"')).toBe(1)
  })

  it('puts a changed figure back with Back to, storing nothing, so the unit is no longer customised', async () => {
    const stored = { units: { captain: { toughness: 6 } } }
    const saved: CustomUnit[] = []
    await mounted(
      { custom: stored, onChange: (next) => saved.push(next) },
      { shown: profiles('6', '4+', '4'), printed: profiles('4', '4+', '4'), stored },
    )
    await tap('Change T, 6, was 4')
    await tap('Back to 4')
    // A printed value stored would still count as a customisation, tagging the unit.
    expect(saved).toEqual([{}])
  })

  it('gives a unit with no invulnerable save one from its saves’ row', async () => {
    const saved: CustomUnit[] = []
    const none = profiles('4', null, '4')
    await mounted({ custom: {}, onChange: (next) => saved.push(next) }, { shown: none, printed: none, stored: {} })
    await tap('Change invulnerable save, —')
    await tap('More invulnerable save')
    expect(saved).toEqual([{ units: { captain: { invulnerable: 6 } } }])
  })

  it('marks a shared list’s changed figures from the datasheet, not from the customised read it shares a key with', () => {
    const markup = pane({ custom }, { persistedRoster: { id: 'saved' } })
    expect(markup).toContain('T 6, modified from 4 by Custom')
  })

  it('keeps a save the datasheet does not print changed, so it can be put back, once the pane reads it back', async () => {
    const markup = await opened(
      { custom, onChange: () => undefined },
      { shown: profiles('4', '6+', '4'), printed: profiles('4', null, '4'), stored: { units: { captain: { invulnerable: 6 } } } },
    )
    expect(/<button[^>]*aria-label="Change invulnerable save, 6\+, was none"[^>]*>/.exec(markup)?.[0]).toContain('bg-custom/10')
    expect({ reset: pressable(markup, 'Reset invulnerable save'), backTo: markup.includes('>Back to none<') }).toEqual({
      reset: true,
      backTo: true,
    })
  })

  it.each(['4+', '3+'])('keeps a stored 4+ changeable in customise mode once an Enhancement gives the unit %s', async (roll) => {
    const stored = { units: { captain: { invulnerable: 4 } } }
    const markup = await opened({ custom: stored, onChange: () => undefined }, { shown: enhanced(roll), printed: enhanced(roll), stored })
    // The stepper sets the unit's own save, whatever an Enhancement gives: the stored roll, Reset, and None below it.
    expect(invuln(markup)).toEqual({ count: '4+', reset: true, fewer: true })
    // Its figure reads as the Enhancement's change, blue, with no "was" to put it back to, as the statline's do.
    const at = markup.indexOf('aria-label="Change invulnerable save, ')
    const figure = markup.slice(at, markup.indexOf('</button>', at))
    expect({ label: /^aria-label="([^"]*)"/.exec(figure)?.[1], blue: figure.includes('text-info'), was: figure.includes('was ') }).toEqual({
      label: `Change invulnerable save, ${roll}`,
      blue: true,
      was: false,
    })
  })

  it('keeps None for a unit holding saves against ranged and melee attacks and given one by an Enhancement', async () => {
    const shown = enhanced('5+')
    const markup = await opened({ custom: {}, onChange: () => undefined }, { shown, printed: shown, stored: {}, typed: rangedAndMelee })
    expect(invuln(markup)).toMatchObject({ reset: false, fewer: true })
  })

  it.each([
    ['an Enhancement’s', enhanced('5+'), undefined],
    ['an Enhancement’s, beside saves against ranged and melee attacks,', enhanced('5+'), rangedAndMelee],
    ['saves against ranged and melee attacks', profiles('4', null, '4'), rangedAndMelee],
  ])('shows %s save in customise mode as outside it, each to tap', (_, shown, typed) => {
    const options = { shown, printed: shown, stored: {}, typed }
    const outside = savesShown(pane({ custom: {} }, options))
    expect(outside.length).toBeGreaterThan(0)
    // Saves against ranged and melee attacks share a table row outside the mode; in it each takes a row of its own, its
    // figure to tap, so the rows' markup differs and the saves they show must not.
    const inMode = pane({ custom: {}, onChange: () => undefined }, options)
    expect(savesShown(inMode)).toEqual(outside)
    expect(count(inMode, 'aria-label="Change invulnerable save, ')).toBe(outside.length)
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
    expect(markup).toMatch(/aria-label="Change Bolter S, 6, was 4"[^>]*bg-custom\/10/)
  })
})

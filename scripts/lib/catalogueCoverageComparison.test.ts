import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compareCatalogueCoverage } from './catalogueCoverageComparison'

const temporaryDirectories: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('catalogue coverage comparison', () => {
  it.each([
    { scenario: 'keeps a newly priced unit', price: 245, lost: [] },
    {
      scenario: 'reports a unit whose price disappears',
      price: 0,
      lost: ['example-faction / Example Unit: points unavailable', 'example-faction / Example Unit roster: points unavailable'],
    },
  ])('$scenario', ({ price, lost }) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-points-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    const rules = path.join(catalogue, 'rules')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    fs.mkdirSync(path.join(rules, 'data', 'core'), { recursive: true })
    const snapshot = (points: number) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Example Unit',
            points,
            profiles: [],
            abilities: [],
            keywordRules: [],
            attachments: [],
            leaders: [],
            composition: 0,
            wargearOptions: 0,
            loadout: false,
            baseSize: false,
            roster: { points, models: [], wargear: [], choices: [], errors: [], deployment: [] },
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(100)))
    fs.writeFileSync(head, JSON.stringify(snapshot(price)))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual(lost)
  })

  it.each([
    {
      scenario: 'keeps wargear whose count rises',
      before: { models: ['Marine (2 rows, 1 fixed)'], wargear: ['Bolt pistol ×4'] },
      after: { models: ['Marine (3 rows, 1 fixed)'], wargear: ['Bolt pistol ×5'] },
      lost: [],
    },
    {
      scenario: 'reports wargear whose count falls',
      before: { models: ['Marine (2 rows, 1 fixed)'], wargear: ['Bolt pistol ×4'] },
      after: { models: ['Marine (2 rows, 1 fixed)'], wargear: ['Bolt pistol ×3'] },
      lost: ['example-faction / Example Unit roster wargear: Bolt pistol ×4'],
    },
    {
      scenario: 'reports a model kind that loses fixed equipment while gaining rows',
      before: { models: ['Marine (2 rows, 1 fixed)'], wargear: [] },
      after: { models: ['Marine (3 rows, 0 fixed)'], wargear: [] },
      lost: ['example-faction / Example Unit roster models: Marine (2 rows, 1 fixed)'],
    },
    {
      scenario: 'reports wargear renamed along with its count',
      before: { models: [], wargear: ['Bolt pistol ×4'] },
      after: { models: [], wargear: ['Plasma pistol ×5'] },
      lost: ['example-faction / Example Unit roster wargear: Bolt pistol ×4'],
    },
  ])('$scenario', ({ before, after, lost }) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-count-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    const snapshot = ({ models, wargear }: { models: string[]; wargear: string[] }) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Example Unit',
            points: 80,
            profiles: [],
            abilities: [],
            keywordRules: [],
            attachments: [],
            leaders: [],
            composition: 0,
            wargearOptions: 0,
            keywords: 0,
            loadout: false,
            baseSize: false,
            roster: { points: 80, models, wargear, choices: [], errors: [], deployment: [] },
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(before)))
    fs.writeFileSync(head, JSON.stringify(snapshot(after)))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual(lost)
  })

  it('keeps a roster option when another option joins its group', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-choice-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    const snapshot = (choices: string[]) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Rhino',
            points: 80,
            profiles: [],
            abilities: [],
            keywordRules: [],
            attachments: [],
            leaders: [],
            composition: 0,
            wargearOptions: 0,
            keywords: 0,
            loadout: false,
            baseSize: false,
            roster: { points: 80, models: [], wargear: [], choices, errors: [], deployment: [] },
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(['Wargear: Hunter-killer missile'])))
    fs.writeFileSync(head, JSON.stringify(snapshot(['Wargear: Storm bolter; Hunter-killer missile'])))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual([])
  })

  it.each([
    {
      scenario: 'keeps a weapon when differently capitalized copies are combined',
      before: ['Melee Weapons: Example Blade', 'Melee Weapons: Example blade'],
      after: ['Melee Weapons: Example blade'],
      lost: [],
    },
    {
      scenario: 'reports a removed weapon even when another weapon remains',
      before: ['Melee Weapons: Example blade', 'Melee Weapons: Other blade'],
      after: ['Melee Weapons: Other blade'],
      lost: ['example-faction / Example Unit profiles: Melee Weapons: Example blade'],
    },
    {
      scenario: 'reports a removed weapon mode even when its other mode remains',
      before: ['Melee Weapons: Example blade - strike', 'Melee Weapons: Example blade - sweep'],
      after: ['Melee Weapons: Example blade - sweep'],
      lost: ['example-faction / Example Unit profiles: Melee Weapons: Example blade - strike'],
    },
  ])('$scenario', ({ before, after, lost }) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-profile-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    const rules = path.join(catalogue, 'rules')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    fs.mkdirSync(path.join(rules, 'data', 'core'), { recursive: true })
    const snapshot = (profiles: string[]) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Example Unit',
            points: 100,
            profiles,
            abilities: [],
            keywordRules: [],
            attachments: [],
            leaders: [],
            keywords: 0,
            composition: 0,
            wargearOptions: 0,
            loadout: false,
            baseSize: false,
            roster: null,
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(before)))
    fs.writeFileSync(head, JSON.stringify(snapshot(after)))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual(lost)
  })

  it.each([
    {
      scenario: 'keeps a weapon keyword search finds in any case, as VS Data capitalizes an Anti keyword',
      after: ['weapon keyword:Anti-INFANTRY 4+'],
      lost: [],
    },
    {
      scenario: 'reports a weapon keyword search no longer finds',
      after: [],
      lost: ['example-faction / Example Unit search: weapon keyword:Anti-Infantry 4+'],
    },
  ])('$scenario', ({ after, lost }) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-search-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    fs.mkdirSync(path.join(catalogue, 'rules', 'data', 'core'), { recursive: true })
    const snapshot = (search: string[]) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Example Unit',
            points: 100,
            profiles: [],
            abilities: [],
            keywordRules: [],
            attachments: [],
            leaders: [],
            keywords: 0,
            composition: 0,
            wargearOptions: 0,
            loadout: false,
            baseSize: false,
            search,
            roster: null,
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(['weapon keyword:Anti-Infantry 4+'])))
    fs.writeFileSync(head, JSON.stringify(snapshot(after)))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual(lost)
  })

  // A Legends line prints PISTOL where the catalogue printed Close-quarters, and BLAST for Blast 1: combat reads each pair
  // as one ability, so the search and the keyword's rule still find it. A changed amount is a change.
  it.each([
    {
      scenario: 'keeps a weapon keyword spelled another way that combat reads alike',
      before: { search: ['weapon keyword:Close-quarters', 'weapon keyword:Blast 1'], keywordRules: ['Close-quarters', 'Blast'] },
      after: { search: ['weapon keyword:Pistol', 'weapon keyword:Blast'], keywordRules: ['Pistol', 'Blast'] },
      lost: [],
    },
    {
      scenario: 'reports a weapon keyword whose amount changes',
      before: { search: ['weapon keyword:Melta 3'], keywordRules: ['Melta'] },
      after: { search: ['weapon keyword:Melta 2'], keywordRules: ['Melta'] },
      lost: ['example-faction / Example Unit search: weapon keyword:Melta 3'],
    },
  ])('$scenario', ({ before, after, lost }) => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-keyword-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    fs.mkdirSync(path.join(catalogue, 'rules', 'data', 'core'), { recursive: true })
    const snapshot = ({ search, keywordRules }: { search: string[]; keywordRules: string[] }) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [],
        datasheets: [
          {
            name: 'Example Unit',
            points: 100,
            profiles: [],
            abilities: [],
            keywordRules,
            attachments: [],
            leaders: [],
            keywords: 0,
            composition: 0,
            wargearOptions: 0,
            loadout: false,
            baseSize: false,
            search,
            roster: null,
          },
        ],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot(before)))
    fs.writeFileSync(head, JSON.stringify(snapshot(after)))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual(lost)
  })

  it('reports a field removed from the head snapshot', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-coverage-comparison-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    const rules = path.join(catalogue, 'rules')
    fs.mkdirSync(path.join(catalogue, 'datacards', '11th', 'gdc'), { recursive: true })
    fs.mkdirSync(path.join(rules, 'data', 'core'), { recursive: true })
    fs.writeFileSync(
      path.join(catalogue, 'datacards', '11th', 'gdc', 'faction.json'),
      JSON.stringify({ name: 'Example Faction', detachments: [] }),
    )
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    const faction = {
      name: 'Example Faction',
      slug: 'example-faction',
      armyRules: ['Example Rule'],
      detachments: [],
      datasheets: [],
    }
    fs.writeFileSync(base, JSON.stringify([faction]))
    fs.writeFileSync(head, JSON.stringify([{ ...faction, armyRules: [] }]))

    const compared = compareCatalogueCoverage(base, head, [], catalogue)

    expect(compared.lost).toEqual(['example-faction army rules: Example Rule'])
  })

  it('keeps a stratagem when its source changes punctuation', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-stratagem-coverage-'))
    temporaryDirectories.push(root)
    const catalogue = path.join(root, 'catalogue')
    const rules = path.join(catalogue, 'rules')
    const datacards = path.join(catalogue, 'datacards', '11th', 'gdc')
    fs.mkdirSync(datacards, { recursive: true })
    fs.mkdirSync(path.join(rules, 'data', 'core'), { recursive: true })
    fs.writeFileSync(path.join(datacards, 'faction.json'), JSON.stringify({ name: 'Example Faction', detachments: [] }))
    const snapshot = (name: string) => [
      {
        name: 'Example Faction',
        slug: 'example-faction',
        armyRules: [],
        detachments: [
          {
            name: 'Example Detachment',
            rules: [],
            enhancements: [],
            upgrades: [],
            stratagems: [{ name, described: true }],
          },
        ],
        datasheets: [],
      },
    ]
    const base = path.join(root, 'base.json')
    const head = path.join(root, 'head.json')
    fs.writeFileSync(base, JSON.stringify(snapshot('Coordinated Strike')))
    fs.writeFileSync(head, JSON.stringify(snapshot('Co-ordinated Strike')))

    expect(compareCatalogueCoverage(base, head, [], catalogue).lost).toEqual([])
  })
})

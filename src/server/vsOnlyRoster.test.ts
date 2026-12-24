import { describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../core/roster'
import { reminderKey, subjectReminder } from '../core/reminders'
import { calculateRosterPrice } from '../shared/pricing'
import { datasheetReminderAbilities, fieldingReminders } from '../shared/reminderAbilities'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { rosterLoadoutDatasheets, savedPickRead } from '../shared/rosterReads'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  vsOnlyCatalogue,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const captain = 'space-marines.captain-in-gravis-armour'
const enhancement = (name: string) => `${gladiusTaskForce.id}.${name}`
const [adept, armour, laurels] = [enhancement('adept-of-the-codex'), enhancement('artificer-armour'), enhancement('laurels-of-triumph')]

/** The seed with a Captain in Gravis Armour and three of the Gladius Task Force's Enhancements, priced as the release prices them. */
const captainRecords = {
  definitions: {
    unit: {
      [captain]: record('Captain in Gravis Armour', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
        sizes: [1],
      }),
    },
    model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
    enhancement: Object.fromEntries(
      [
        [adept, 'Adept of the Codex', { keywords: ['CAPTAIN'] }],
        [armour, 'Artificer Armour', { factionKeywords: ['ADEPTUS ASTARTES'] }],
        [laurels, 'Laurels of Triumph', { keywords: ['CHARACTER'] }],
      ].map(([id, name, admits]) => [
        id,
        record(name as string, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [admits] } }),
      ]),
    ),
  },
  factions: [
    {
      id: spaceMarines.faction,
      detachments: [
        {
          id: gladiusTaskForce.id,
          dp: 3,
          enhancements: [
            { id: adept, points: 20 },
            { id: armour, points: 15 },
            { id: laurels, points: 20 },
          ],
        },
      ],
      units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
    },
  ],
} satisfies Parameters<typeof vsOnlyLoaded>[0]
const loaded = vsOnlyCatalogue(vsOnlyLoaded(captainRecords))

/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'

/** A list of picks as the builder first adds them, each with `held` on top, priced and checked as the list is. */
function listed(
  picks: { entryId: string; held?: Partial<VsPick> }[],
  limit: number = gladiusList.limit,
  detachmentIds: readonly string[] = gladiusList.detachmentIds,
) {
  const list = { ...gladiusList, limit, detachmentIds }
  const units: RosterPick[] = picks.map(({ entryId, held }) => ({ entryId, vs: { ...vsFirstPickOf(loaded, list, entryId)!, ...held } }))
  const priced = calculateRosterPrice({ ...list, detachmentIds: [...list.detachmentIds], disposition: null, units }, loaded, null)!
  return { ...priced, problems: priced.errors.map((error) => `${error.entryName}: ${error.message}`) }
}
const warlord = { warlord: `${captain}.captain` }

describe('a list of VS picks with no BSData definitions', () => {
  it('shelves each unit by its keywords', () => {
    const { units } = listed([{ entryId: intercessorSquad.entryId }, { entryId: captainEntry, held: warlord }])
    expect(units.map((unit) => unit.group)).toEqual(['battleline', 'character'])
  })

  it('prices a Captain with an Enhancement, and asks for the Warlord once', () => {
    expect(listed([{ entryId: captainEntry }]).problems).toEqual(['Army: needs a Warlord'])
    const { points, problems } = listed([{ entryId: captainEntry, held: { ...warlord, enhancement: adept } }])
    expect({ points, problems }).toEqual({ points: 110, problems: [] })
  })

  it('fields an alert saved on an Enhancement by the option ID it had before VS Data', () => {
    // The ID the frozen map files under the Gladius Task Force as Adept of the Codex.
    const key = 'enhancement:c0aa-7c93-7b8f-5585'
    const alert = (taken: string) => {
      const { units } = listed([{ entryId: captainEntry, held: { ...warlord, enhancement: taken } }])
      const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
      const roster = { ...gladiusList, picks: [] }
      return fieldingReminders(loaded, null, roster, units, [{ key, ability: 'Adept of the Codex', description: '', timings }])
    }
    expect(alert(adept)).toMatchObject([{ key: `${key}:0`, vsDataId: adept }])
    expect(alert(armour)).toEqual([])
  })

  it('refuses a second Warlord, an Enhancement taken twice and Enhancements past the battle size’s', () => {
    const second = listed([
      { entryId: captainEntry, held: warlord },
      { entryId: captainEntry, held: warlord },
    ])
    expect(second.problems).toEqual(['Army: needs exactly 1 Warlord, has 2'])
    const twice = listed([
      { entryId: captainEntry, held: { ...warlord, enhancement: armour } },
      { entryId: captainEntry, held: { enhancement: armour } },
    ])
    expect(twice.problems).toEqual(['Captain in Gravis Armour: Artificer Armour is taken at most once'])
    const incursion = listed(
      [
        { entryId: captainEntry, held: { ...warlord, enhancement: adept } },
        { entryId: captainEntry, held: { enhancement: armour } },
        { entryId: captainEntry, held: { enhancement: laurels } },
      ],
      1000,
    )
    // VS Data's checker says the army's cap, and the catalogue's own count stays quiet.
    expect(incursion.problems.filter((problem) => /enhancements/i.test(problem))).toEqual([
      'Captain in Gravis Armour: a roster takes at most 2 enhancements',
    ])
  })

  it('counts the Detachments by King of the Colosseum’s rule at its size, and by VS Data’s at any other', () => {
    const detachmentProblems = (limit: number) =>
      listed([{ entryId: captainEntry, held: warlord }], limit, []).problems.filter((problem) => /detachment/i.test(problem))
    expect([detachmentProblems(1000), detachmentProblems(600)]).toEqual([
      ['Army: needs one to three Detachments'],
      ['King of the Colosseum: needs exactly 1 detachment, has 0'],
    ])
  })

  it('still checks a pick on its own in a list whose Detachment VS Data does not file', () => {
    const models = { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 6 }
    const { problems } = listed([{ entryId: intercessorSquad.entryId, held: { models, options: {} } }], gladiusList.limit, [
      'not-a-detachment',
    ])
    expect(problems).toContain('Intercessor Squad: fields 5 or 10 models, has 7')
  })
})

it('names the Enhancement a Detachment gives a pick with no tree on its own, on its card, without pricing it again', () => {
  // As Pantheon of Woe gives each C'tan Shard of the Deceiver its Singularity Matrix, whatever its bearer rules say.
  const standard = enhancement('chapter-standard')
  const automatic = { detachment: gladiusTaskForce.id, type: 'model', outsideLimit: true, automatic: true }
  const given = vsOnlyCatalogue(
    vsOnlyLoaded({
      ...captainRecords,
      definitions: {
        ...captainRecords.definitions,
        detachment: {
          [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, enhancements: [adept, standard] }),
        },
        enhancement: {
          ...captainRecords.definitions.enhancement,
          [standard]: record('Chapter Standard', { ...automatic, eligibility: { anyOf: [{ keywords: ['CAPTAIN'] }] } }),
        },
      },
      factions: [
        {
          ...captainRecords.factions[0]!,
          detachments: [
            {
              ...captainRecords.factions[0]!.detachments[0]!,
              enhancements: [
                { id: adept, points: 20 },
                { id: standard, points: 15 },
              ],
            },
          ],
        },
      ],
    }),
  )
  const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
  const units = [
    { entryId: captainEntry, vs: { ...vsFirstPickOf(given, list, captainEntry)!, ...warlord } },
    { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(given, list, intercessorSquad.entryId)! },
  ]
  const priced = calculateRosterPrice({ ...list, units }, given, null)!
  const [captainCard, squadCard] = priced.units
  expect({
    points: captainCard!.points,
    enhancements: captainCard!.enhancements,
    fixed: captainCard!.fixedEnhancements?.map(({ name, points, detachment, vsDataId }) => ({ name, points, detachment, vsDataId })),
    squad: squadCard!.enhancements,
    problems: priced.errors.map((error) => error.message),
  }).toEqual({
    points: 90,
    enhancements: ['Chapter Standard'],
    fixed: [{ name: 'Chapter Standard', points: 15, detachment: gladiusTaskForce.detachmentId, vsDataId: standard }],
    squad: [],
    problems: [],
  })
})

describe('a King of the Colosseum list with no BSData definitions', () => {
  // The squad with the stat line VS Data prints for it, which no catalogue tree prints.
  const released = vsOnlyLoaded({
    definitions: {
      'unit-profile': {
        [`${intercessorSquad.unit}.line`]: record('Intercessor Squad', {
          unit: intercessorSquad.unit,
          movement: 6,
          toughness: 4,
          save: 3,
          wounds: 2,
          leadership: 6,
          objectiveControl: 2,
        }),
      },
    },
  })
  const lined: LoadedCatalogue = {
    ...vsOnlyCatalogue(released),
    // VS Data's stat lines by its own unit IDs, as the release loader indexes every unit it prices.
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(released.vsRoster!), {}, null, [], () => undefined),
  }

  it('reads a unit’s Toughness from its VS Data stat line, so the format can check it', () => {
    const list = { ...gladiusList, limit: 600 }
    const units = [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(lined, list, intercessorSquad.entryId)! }]
    const priced = calculateRosterPrice({ ...list, detachmentIds: [...list.detachmentIds], disposition: null, units }, lined, null)!
    expect(priced.errors.map((error) => error.message)).not.toContain('cannot verify its Toughness from the synced catalogue')
  })
})

describe('a VS pick kept in the release it was saved in', () => {
  // An earlier release fielded the squad with a Veteran Intercessor the current one no longer has, a CHARACTER model.
  const veteran = `${intercessorSquad.unit}.veteran-intercessor`
  const earlier = vsOnlyLoaded({
    definitions: {
      model: {
        [veteran]: record('Veteran Intercessor', { unit: intercessorSquad.unit, min: 0, max: 4, wargear: {}, keywords: ['CHARACTER'] }),
      },
    },
  })
  const current = vsOnlyCatalogue()
  const kept = { ...current, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }

  it('is shelved by that release, where its models make it a Character’s, not by the current one’s Battleline', () => {
    const pick: RosterPick = {
      entryId: intercessorSquad.entryId,
      rulesVersion: 'earlier',
      vs: { models: { [intercessorSquad.sergeant]: 1, [veteran]: 4 }, options: {} },
    }
    const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
    const { units } = calculateRosterPrice({ ...list, units: [pick] }, kept, null)!
    expect(units.map((unit) => [unit.name, unit.group])).toEqual([['Intercessor Squad', 'character']])
  })
})

describe('the builder’s loadout of a VS pick with no catalogue tree', () => {
  const squad = intercessorSquad.unit
  const stats = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
  const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
  const weapon = (unit: string, wargear: string, name: string, changed: Record<string, unknown> = {}) =>
    record(name, { unit, wargear, ...gun, ...changed })
  const melee = { range: 'melee' }
  // A unit only VS Data defines in the list's own book, and a frozen entry a list takes as an ally from another book,
  // which the ID maps name another unit for outside that book.
  const veteran = 'space-marines.vs-only-veteran'
  const sororitas = { catalogueId: 'b39e-4401-8f3e-fdf7', faction: 'adepta-sororitas' } as const
  const priest = { entryId: 'bae0-e71d-e269-e7af', unit: 'adepta-sororitas.ministorum-priest' } as const
  const sole = (unit: string, name: string, wargear: readonly string[], keywords: readonly string[] = [], more = {}) => ({
    unit: {
      [unit]: record(name, {
        faction: unit.slice(0, unit.indexOf('.')),
        coreAbilities: [],
        keywords: ['INFANTRY', ...keywords],
        sizes: [1],
        ...more,
      }),
    },
    model: {
      [`${unit}.model`]: record(name, {
        unit,
        min: 1,
        max: 1,
        wargear: Object.fromEntries(wargear.map((piece) => [`${unit}.${piece}`, 1])),
      }),
    },
  })
  // The Veteran is VANGUARD only in a list of the Gladius Task Force, a keyword its record doesn't print. Its datasheet
  // prints an army rule of its faction, and Strategic Commander, which VS Data also gives it as a shared rule.
  const veteranRecords = sole(veteran, 'Test Veteran', ['gun', 'fist'], ['ADEPTUS ASTARTES'], {
    factionKeywords: ['ADEPTUS ASTARTES'],
    conditionalKeywords: [{ keywords: ['VANGUARD'], when: { detachment: gladiusTaskForce.id } }],
    armyRules: ['shared.strategic-commander', 'space-marines.test-oath'],
  })
  // The Priest is a Super-heavy Walker on its own model only, which VS Data types for that model, and Damaged at 3 wounds.
  const priestRecords = sole(priest.unit, 'Ministorum Priest', ['pistol'], ['MINISTORUM'], {
    coreAbilities: [
      { ability: 'super-heavy-walker', models: [`${priest.unit}.model`] },
      { ability: 'damaged', wounds: 3 },
      // And a Lone Operative at a distance, as a Ravenwing Darkshroud's.
      { ability: 'lone-operative', inches: 15 },
    ],
    abilities: [`${priest.unit}.damaged`],
  })
  // A Herald that may take Daemon of Change, which makes it TZEENTCH in place of SLAANESH and gives it FLY by VS Data's
  // conditional keywords, while its rule takes away SLAANESH and LEGIONS OF EXCESS and gives it FLY too (#3583).
  const herald = 'space-marines.vs-only-herald'
  const heraldRecords = sole(herald, 'Test Herald', [], ['SLAANESH', 'LEGIONS OF EXCESS'], {
    factionKeywords: ['LEGIONS OF EXCESS'],
    conditionalKeywords: [
      { keywords: ['TZEENTCH'], replaces: ['SLAANESH'], when: { wargear: `${herald}.change` } },
      { keywords: ['FLY'], when: { wargear: `${herald}.change` } },
    ],
  })
  // The squad's stat line and weapons, with the Bolt Rifle as strong as `strength`.
  const squadLines = (strength: number) => ({
    'unit-profile': { [`${squad}.line`]: record('Intercessor Squad', { unit: squad, ...stats }) },
    'weapon-profile': {
      [`${squad}.bolt-rifle`]: weapon(squad, `${squad}.bolt-rifle`, 'Bolt Rifle', { strength }),
      [`${squad}.chainsword`]: weapon(squad, `${squad}.chainsword`, 'Chainsword', melee),
      [`${squad}.grenade-launcher`]: weapon(squad, intercessorSquad.grenadeLauncher, 'Grenade Launcher'),
    },
  })
  // A rule of the list's Detachment that gives every unit of the list Stealth.
  const doctrine = `${gladiusTaskForce.id}.test-doctrine`
  // And one that gives Fights First to MINISTORUM units, an attached unit holding one among them.
  const zeal = `${gladiusTaskForce.id}.test-zeal`
  // And one that gives VANGUARD units Infiltrators.
  const vanguard = `${gladiusTaskForce.id}.test-vanguard`
  const released = vsOnlyLoaded({
    definitions: {
      faction: { [sororitas.faction]: record('Adepta Sororitas') },
      detachment: {
        [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, rules: [doctrine, zeal, vanguard] }),
      },
      unit: { ...veteranRecords.unit, ...priestRecords.unit, ...heraldRecords.unit },
      model: { ...veteranRecords.model, ...priestRecords.model, ...heraldRecords.model },
      'roster-option': {
        [`${herald}.patron`]: record('Patron', { unit: herald, choose: { min: 0, max: 1 }, choices: [`${herald}.change`] }),
      },
      wargear: {
        [`${herald}.change`]: record('Daemon of Change', { rules: [`${herald}.daemon-of-change`] }),
        [`${veteran}.gun`]: record('Test Gun'),
        [`${veteran}.fist`]: record('Test Fist'),
        [`${priest.unit}.pistol`]: record('Test Pistol'),
      },
      'unit-profile': {
        ...squadLines(4)['unit-profile'],
        // The Veteran stands on a 40mm base.
        [`${veteran}.line`]: record('Test Veteran', { unit: veteran, ...stats, baseSize: { diameter: 40 } }),
      },
      // The Veteran rides with a Firing Deck of its own, which VS Data types on its transport profile.
      'transport-profile': { [veteran]: record('Test Veteran', { unit: veteran, firingDeck: 2 }) },
      'weapon-profile': {
        ...squadLines(4)['weapon-profile'],
        [`${veteran}.gun`]: weapon(veteran, `${veteran}.gun`, 'Test Gun'),
        // Two modes of one fist VS Data names alike, which no fight can tell apart (`vsDataFiring`).
        [`${veteran}.fist-strike`]: weapon(veteran, `${veteran}.fist`, 'Test Fist', melee),
        [`${veteran}.fist-sweep`]: weapon(veteran, `${veteran}.fist`, 'Test Fist', { ...melee, strength: 8 }),
        [`${priest.unit}.pistol`]: weapon(priest.unit, `${priest.unit}.pistol`, 'Test Pistol'),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [],
        units: [
          { id: veteran, name: 'Test Veteran', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] },
          { id: herald, name: 'Test Herald', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] },
        ],
      },
      {
        id: sororitas.faction,
        detachments: [],
        units: [{ id: priest.unit, name: 'Ministorum Priest', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] }],
      },
    ],
  })
  const catalogue = vsOnlyCatalogue(released)
  const read: LoadedCatalogue = {
    ...catalogue,
    vsRoster: {
      ...released.vsRoster!,
      facts: {
        [`ability:${doctrine}`]: textFactsOfVsData({ grants: { abilities: [{ ability: 'Stealth', to: 'unit', named: true }] } }),
        [`ability:${zeal}`]: textFactsOfVsData({
          grants: { abilities: [{ ability: 'Fights First', to: 'unit', named: true, recipientKeywords: ['MINISTORUM'] }] },
        }),
        [`ability:${herald}.daemon-of-change`]: textFactsOfVsData({
          removes: {
            keywords: [
              { keyword: 'SLAANESH', to: 'unit' },
              { keyword: 'LEGIONS OF EXCESS', to: 'unit' },
            ],
          },
          grants: { keywords: [{ keyword: 'FLY', to: 'unit' }] },
        }),
        [`ability:${vanguard}`]: textFactsOfVsData({
          grants: { abilities: [{ ability: 'Infiltrators', to: 'unit', named: true, recipientKeywords: ['VANGUARD'] }] },
        }),
      },
    },
    // VS Data's stat lines by its own unit IDs, as the release loader indexes every unit it prices.
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(released.vsRoster!), {}, null, [], () => undefined),
  }
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [...gladiusList.detachmentIds] }
  const picked = (entryId: string, book: string = list.catalogueId): RosterPick => ({
    entryId,
    ...(book === list.catalogueId ? {} : { catalogueId: book }),
    vs: vsFirstPickOf(read, { ...list, catalogueId: book }, entryId)!,
  })
  // The Sergeant's Bolt Rifle swapped for a Chainsword.
  const swapped: RosterPick = {
    entryId: intercessorSquad.entryId,
    vs: {
      ...picked(intercessorSquad.entryId).vs!,
      options: { [`${squad}.intercessor-sergeant-bolt-rifle`]: { [`${squad}.chainsword`]: 1 } },
    },
  }
  type Sheet = { profiles: { name: string; type: string; count?: number }[] } | null | undefined
  const weapons = (sheet: Sheet) =>
    (sheet?.profiles ?? [])
      .filter((profile) => profile.type !== 'Unit')
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map((profile) => [profile.name, profile.count ?? null])
  // Each pick as a saved list's read gives it, which the builder's matches.
  const loadout = (picks: RosterPick[], pickIndex: number, catalogueRead: LoadedCatalogue = read) =>
    rosterLoadoutDatasheets(catalogueRead, savedPickRead({ ...list, picks }, pickIndex)!, null)

  it('reads a frozen entry the catalogue no longer defines: the swap it carries, and every weapon it is offered', () => {
    const sheets = loadout([swapped], 0)
    expect({
      selected: weapons(sheets.selected),
      available: weapons(sheets.available),
      lines: sheets.selected?.profiles.filter((profile) => profile.type === 'Unit').map((profile) => profile.name),
      // Every model stands on the squad's one line.
      standing: sheets.carriers.map((carrier) => carrier.modelProfileIds),
    }).toEqual({
      selected: [
        ['Bolt Rifle', 4],
        ['Chainsword', 1],
      ],
      available: [
        ['Bolt Rifle', null],
        ['Chainsword', null],
        ['Grenade Launcher', null],
      ],
      lines: ['Intercessor Squad'],
      standing: [[`vs:${squad}.line`], [`vs:${squad}.line`]],
    })
  })

  it('reads a pick kept in the release it was saved in by that release’s weapons, not the current one’s', () => {
    // The earlier release fielded the squad with Veteran Intercessors, which the current one has none of, and printed the
    // Bolt Rifle stronger.
    const veteranIntercessor = `${squad}.veteran-intercessor`
    const earlier = vsOnlyLoaded({
      definitions: {
        ...squadLines(5),
        model: {
          [veteranIntercessor]: record('Veteran Intercessor', { unit: squad, min: 0, max: 4, wargear: { [`${squad}.bolt-rifle`]: 1 } }),
        },
      },
    })
    const kept = { ...read, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }
    const pick: RosterPick = {
      entryId: intercessorSquad.entryId,
      rulesVersion: 'earlier',
      vs: { models: { [intercessorSquad.sergeant]: 1, [veteranIntercessor]: 4 }, options: {} },
    }
    const strength = (sheet: { profiles: { name: string; values: { name: string; value: string }[] }[] } | null | undefined) =>
      sheet?.profiles.find((profile) => profile.name === 'Bolt Rifle')?.values.find((value) => value.name === 'S')?.value
    const sheets = loadout([pick], 0, kept)
    expect([strength(sheets.selected), strength(sheets.available)]).toEqual(['5', '5'])
  })

  it('reads a release’s lines from its records where the host built no index of them', () => {
    const sheets = loadout([swapped], 0, { ...read, vsProfiles: undefined })
    expect([weapons(sheets.selected), weapons(sheets.available)]).toEqual([
      [
        ['Bolt Rifle', 4],
        ['Chainsword', 1],
      ],
      [
        ['Bolt Rifle', null],
        ['Chainsword', null],
        ['Grenade Launcher', null],
      ],
    ])
  })

  it('gives a pick the grant a keyword it holds only in its list reaches, as its list fields it', () => {
    const sheets = loadout([picked(`vs:${veteran}`)], 0)
    const infiltrates = (sheet: { abilities: { name: string }[] } | null | undefined) =>
      Boolean(sheet?.abilities.some((ability) => ability.name === 'Infiltrators'))
    expect([infiltrates(sheets.selected), infiltrates(sheets.available)]).toEqual([true, true])
  })

  it('lists the keywords it holds: those its wargear and Detachment meet, less those they replace and its rules take away', () => {
    const shown = (held: RosterPick) =>
      (loadout([held], 0).selected?.keywords ?? []).map((keyword) => keyword.replace(/^Faction: /, '').toUpperCase()).toSorted()
    const bare = picked(`vs:${herald}`)
    const changed = { ...bare, vs: { ...bare.vs!, options: { [`${herald}.patron`]: { [`${herald}.change`]: 1 } } } }
    expect([shown(bare), shown(changed), shown(picked(`vs:${veteran}`))]).toEqual([
      ['INFANTRY', 'LEGIONS OF EXCESS', 'SLAANESH'],
      ['FLY', 'INFANTRY', 'TZEENTCH'],
      ['ADEPTUS ASTARTES', 'INFANTRY', 'VANGUARD'],
    ])
  })

  it('lists the keywords a pick kept in the release it was saved in holds by that release, not the current one’s', () => {
    // The earlier release fielded the Herald as a model the current one has retired, so only that release holds the pick,
    // and printed Daemon of Change with no keyword it gives or takes away.
    const plain = sole(herald, 'Test Herald', [], ['SLAANESH', 'LEGIONS OF EXCESS'], { factionKeywords: ['LEGIONS OF EXCESS'] })
    const retired = `${herald}.retired`
    const earlier = vsOnlyLoaded({
      definitions: {
        unit: plain.unit,
        model: { [retired]: record('Test Herald', { unit: herald, min: 1, max: 1, wargear: {} }) },
        'roster-option': {
          [`${herald}.patron`]: record('Patron', { unit: herald, choose: { min: 0, max: 1 }, choices: [`${herald}.change`] }),
        },
        wargear: { [`${herald}.change`]: record('Daemon of Change') },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [{ id: herald, name: 'Test Herald', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] }],
        },
      ],
    })
    const kept = { ...read, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }
    const pick: RosterPick = {
      entryId: `vs:${herald}`,
      rulesVersion: 'earlier',
      vs: { models: { [retired]: 1 }, options: { [`${herald}.patron`]: { [`${herald}.change`]: 1 } } },
    }
    const shown = (loadout([pick], 0, kept).selected?.keywords ?? []).map((keyword) => keyword.replace(/^Faction: /, '').toUpperCase())
    expect(shown.toSorted()).toEqual(['INFANTRY', 'LEGIONS OF EXCESS', 'SLAANESH'])
  })

  it('reads a `vs:` entry, and keeps its weapons where two modes of one are named alike', () => {
    const sheets = loadout([picked(`vs:${veteran}`)], 0)
    expect([sheets.selected?.name, weapons(sheets.selected), weapons(sheets.available), Boolean(sheets.vsCarriers)]).toEqual([
      'Test Veteran',
      [
        ['Test Fist', 1],
        ['Test Fist', 1],
        ['Test Gun', 1],
      ],
      [
        ['Test Fist', null],
        ['Test Fist', null],
        ['Test Gun', null],
      ],
      true,
    ])
    // Each mode keeps its own Strength.
    const fistStrengths = (sheet: { profiles: { name: string; values: { name: string; value: string }[] }[] } | null | undefined) =>
      (sheet?.profiles ?? [])
        .filter((profile) => profile.name === 'Test Fist')
        .map((profile) => profile.values.find((value) => value.name === 'S')?.value)
        .toSorted((left = '', right = '') => Number(left) - Number(right))
    expect([fistStrengths(sheets.selected), fistStrengths(sheets.available)]).toEqual([
      ['4', '8'],
      ['4', '8'],
    ])
  })

  it('prints its faction keywords apart, its stat line with its models’ base, and its VS Data unit, as a datasheet does', () => {
    const { selected } = loadout([picked(`vs:${veteran}`)], 0)
    expect([
      selected?.keywords.filter((keyword) => keyword.includes('ASTARTES')),
      selected?.profiles.flatMap((profile) => profile.values.flatMap((value) => (value.name === 'Base' ? [value.value] : []))),
      selected?.baseSize,
      selected?.vsUnitId,
      // Its Leadership under the name a datasheet's Unit profile gives it.
      selected?.profiles.filter((profile) => profile.type === 'Unit').flatMap((profile) => profile.values.map((value) => value.name)),
    ]).toEqual([['Faction: ADEPTUS ASTARTES'], ['40mm'], '40mm', veteran, ['M', 'T', 'Sv', 'W', 'LD', 'OC', 'Base']])
  })

  it('reads an ally by its own book, which its entry is mapped in, and with the Detachment its list buys from the list’s', () => {
    const ally = picked(priest.entryId, sororitas.catalogueId)
    const sheets = loadout([swapped, ally], 1)
    const holds = (name: string, sheet: { abilities: { name: string }[] } | null | undefined) =>
      Boolean(sheet?.abilities.some((ability) => ability.name === name))
    expect({
      name: sheets.selected?.name,
      weapons: weapons(sheets.selected),
      granted: [sheets.selected, sheets.available].map((sheet) => holds('Stealth', sheet)),
    }).toEqual({ name: 'Ministorum Priest', weapons: [['Test Pistol', 1]], granted: [true, true] })
    // A unit of the list's own book attached to the ally takes the grant the ally's MINISTORUM brings their attached unit,
    // which holds only while the ally reads as its own book's unit, the other pick read here.
    const attached = loadout([swapped, ally, { ...picked(`vs:${veteran}`), attachedTo: 1 }], 2)
    const alone = loadout([swapped, ally, picked(`vs:${veteran}`)], 2)
    expect([attached, alone].map((views) => [holds('Fights First', views.selected), holds('Fights First', views.available)])).toEqual([
      [true, true],
      [false, false],
    ])
  })

  it('prints the army and shared rules VS Data gives the unit and its Firing Deck, as a treed sheet does, once, never over its own typing', () => {
    // VS Data gives the Veteran Strategic Commander and Super-heavy Walker as rules it shares with other units, and the
    // Priest Super-heavy Walker too, which the Priest types for its own model only.
    const links = read.vsRoster!.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    const shared: LoadedCatalogue = {
      ...read,
      vsRoster: {
        ...read.vsRoster!,
        abilities: {
          ...links,
          names: {
            ...links.names,
            'shared.strategic-commander': 'Strategic Commander',
            'shared.super-heavy-walker': 'Super-Heavy Walker',
            'space-marines.test-oath': 'Test Oath',
          },
          unitRules: {
            [veteran]: ['shared.strategic-commander', 'shared.super-heavy-walker'],
            [priest.unit]: ['shared.super-heavy-walker'],
          },
        },
      },
    }
    const sheets = loadout([picked(`vs:${veteran}`)], 0, shared)
    const abilities = (sheet: { abilities: { name: string; kind: string }[] } | null | undefined) =>
      (sheet?.abilities ?? [])
        .filter(({ name }) => ['Firing Deck 2', 'Strategic Commander', 'Super-Heavy Walker', 'Test Oath'].includes(name))
        .map(({ name, kind }) => `${kind}: ${name}`)
        .toSorted()
    expect([abilities(sheets.selected), abilities(sheets.available)]).toEqual([
      ['core: Firing Deck 2', 'core: Super-Heavy Walker', 'faction: Strategic Commander', 'faction: Test Oath'],
      ['core: Firing Deck 2', 'core: Super-Heavy Walker', 'faction: Strategic Commander', 'faction: Test Oath'],
    ])
    const ally = loadout([swapped, picked(priest.entryId, sororitas.catalogueId)], 1, shared)
    expect([abilities(ally.selected), abilities(ally.available)]).toEqual([[], []])
  })

  it('names, for alerts, the abilities its loadout shows, by the keys their alert buttons save, and fields one', () => {
    // Its alerts were keyed by a catalogue tree it has none of, so none counted on its card or fired in battle.
    const roster = { ...list, picks: [picked(`vs:${veteran}`)] }
    const shown = (loadout(roster.picks, 0).selected?.abilities ?? []).map((ability) => [
      reminderKey(ability),
      ...(ability.mergedKeys ?? []),
    ])
    const army = shown.flat().find((key) => key.startsWith('faction:'))
    expect([army, datasheetReminderAbilities(read, null, roster)]).toEqual([
      expect.any(String),
      [[0, shown.flat(), shown.map((keys) => keys.length)]],
    ])
    const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
    const units = [{ key: 0, name: 'Test Veteran', choices: [] }]
    const setting = { key: army!, ability: 'Test Oath', description: '', timings }
    expect(fieldingReminders(read, null, roster, units, [setting]).map(({ key }) => key)).toEqual([`${army}:army`])
  })

  it('fields an alert saved while datasheets came from BSData on the ability its profile stands for, under the key it was saved by', () => {
    const damaged = `${priest.unit}.damaged`
    const own = `${priest.entryId}/`
    const linked: LoadedCatalogue = {
      ...read,
      vsRoster: {
        ...read.vsRoster!,
        abilities: {
          names: { [damaged]: 'Damaged' },
          records: {
            byId: { aliased: `ability:${damaged}`, 'not-here': `ability:${damaged}` },
            // The datasheet's own rows decide over an alias: one profile is its Damaged, and one stands for nothing on it.
            bySheet: {
              [`${own}frozen`]: 'core-ability:damaged',
              [`${own}not-here`]: null,
              'another-sheet/elsewhere': 'core-ability:damaged',
            },
          },
        },
      },
    }
    const roster = {
      catalogueId: sororitas.catalogueId,
      detachmentIds: [],
      picks: [{ entryId: priest.entryId, vs: picked(priest.entryId, sororitas.catalogueId).vs! }],
    }
    const units = [{ key: 0, name: 'Ministorum Priest', choices: [] }]
    const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
    const fielded = (key: string) =>
      fieldingReminders(linked, null, roster, units, [{ key, ability: 'Damaged', description: '', timings }]).map((reminder) => [
        reminder.key,
        reminder.vsDataId,
      ])
    // Its Damaged was printed as a core rule named by its wounds too.
    expect(['datasheet:aliased', 'rule:frozen', 'core:damaged-3'].map(fielded)).toEqual([
      [['datasheet:aliased:0', damaged]],
      [['rule:frozen:0', damaged]],
      [['core:damaged-3:0', damaged]],
    ])
    expect(['datasheet:not-here', 'datasheet:elsewhere'].map(fielded)).toEqual([[], []])
    // One the player set again since fires alone.
    const both = [`datasheet:vs:${damaged}`, 'datasheet:aliased'].map((key) => ({ key, ability: 'Damaged', description: '', timings }))
    expect(fieldingReminders(linked, null, roster, units, both).map(({ key }) => key)).toEqual([`datasheet:vs:${damaged}:0`])
    // Of two saved under other brackets, its own.
    const brackets = ['core:damaged-9', 'core:damaged-3'].map((key) => ({ key, ability: 'Damaged', description: '', timings }))
    expect(fieldingReminders(linked, null, roster, units, brackets).map(({ key }) => key)).toEqual(['core:damaged-3:0'])
    // Its bell in the loadout finds the alert, so the player can change or remove it.
    const { selected } = rosterLoadoutDatasheets(linked, savedPickRead(roster, 0)!, null)
    const ability = selected!.abilities.find((candidate) => candidate.vsDataId === damaged)!
    expect(subjectReminder([{ key: 'datasheet:aliased' }], ability)).toEqual({ key: 'datasheet:aliased' })
  })

  it('prints the Damaged VS Data types under the bracket a datasheet names it by, once, whatever its record spells', () => {
    // The Priest's own Damaged record, which VS Data names with a bracket of another spelling.
    const links = read.vsRoster!.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    const spelled: LoadedCatalogue = {
      ...read,
      vsRoster: {
        ...read.vsRoster!,
        abilities: { ...links, names: { ...links.names, [`${priest.unit}.damaged`]: 'Damaged: 1–3 wounds remaining' } },
      },
    }
    const sheets = loadout([swapped, picked(priest.entryId, sororitas.catalogueId)], 1, spelled)
    const damaged = (sheet: { abilities: { name: string; kind: string }[] } | null | undefined) =>
      (sheet?.abilities ?? []).filter(({ name }) => name.startsWith('Damaged')).map(({ name, kind }) => `${kind}: ${name}`)
    expect([damaged(sheets.selected), damaged(sheets.available)]).toEqual([
      ['datasheet: Damaged: 1-3 Wounds Remaining'],
      ['datasheet: Damaged: 1-3 Wounds Remaining'],
    ])
  })

  it('prints the distance a core ability is given at with it, as a Ravenwing Darkshroud’s Lone Operative 15"', () => {
    const sheets = loadout([swapped, picked(priest.entryId, sororitas.catalogueId)], 1)
    const lone = (sheet: { abilities: { name: string }[] } | null | undefined) =>
      (sheet?.abilities ?? []).flatMap(({ name }) => (name.startsWith('Lone Operative') ? [name] : []))
    expect([lone(sheets.selected), lone(sheets.available)]).toEqual([['Lone Operative 15"'], ['Lone Operative 15"']])
  })
})

describe('the army rules a VS-only sheet prints', () => {
  const stats = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
  const sororitas = { catalogueId: 'b39e-4401-8f3e-fdf7', faction: 'adepta-sororitas' } as const
  const orks = { catalogueId: 'a55f-b7b3-6c65-a05f', faction: 'orks' } as const
  const knights = 'imperial-knights'
  // A Battle Sister of the Sororitas book's own, an Armiger its faction record offers as an ally, and an Ork Boy.
  const sister = `${sororitas.faction}.test-sister`
  const armiger = `${knights}.test-armiger`
  const boy = `${orks.faction}.test-boy`
  const [chivalric, waaagh, warCry] = [`${knights}.code-chivalric`, `${orks.faction}.waaagh`, `${orks.faction}.war-cry`]
  const unit = (id: string, name: string, keyword: string, armyRules: string[] = []) => ({
    id,
    name,
    unit: record(name, {
      faction: id.slice(0, id.indexOf('.')),
      coreAbilities: [],
      factionKeywords: [keyword],
      keywords: ['INFANTRY', keyword],
      sizes: [1],
      armyRules,
    }),
  })
  const units = [
    unit(sister, 'Test Sister', 'ADEPTA SORORITAS'),
    unit(armiger, 'Test Armiger', 'IMPERIAL KNIGHTS', [chivalric]),
    unit(boy, 'Test Boy', 'ORKS', [waaagh, warCry]),
  ]
  const released = vsOnlyLoaded({
    definitions: {
      faction: {
        [sororitas.faction]: record('Adepta Sororitas', { allies: [{ units: [armiger] }] }),
        [knights]: record('Imperial Knights'),
        [orks.faction]: record('Orks'),
      },
      // A Detachment of each book's own, so VS Data places it and knows the Army Factions its lists can take.
      detachment: {
        [`${sororitas.faction}.test-host`]: record('Test Host', { faction: sororitas.faction }),
        [`${orks.faction}.test-horde`]: record('Test Horde', { faction: orks.faction }),
      },
      unit: Object.fromEntries(units.map(({ id, unit: defined }) => [id, defined])),
      model: Object.fromEntries(units.map(({ id, name }) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })])),
      'unit-profile': Object.fromEntries(units.map(({ id, name }) => [`${id}.line`, record(name, { unit: id, ...stats })])),
    },
    factions: units.map(({ id, name }) => ({
      id: id.slice(0, id.indexOf('.')),
      detachments: [],
      units: [{ id, name, tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }] }],
    })),
  })
  const catalogue = vsOnlyCatalogue(released)
  // As VS Data publishes them: Code Chivalric holds only with IMPERIAL KNIGHTS as the Army Faction, and War Cry names
  // Waaagh!, which reminds at the same moment.
  const command = { at: 'phase-start', phase: 'command', turn: 'any' }
  const read: LoadedCatalogue = {
    ...catalogue,
    vsRoster: {
      ...catalogue.vsRoster!,
      facts: {
        [`ability:${chivalric}`]: textFactsOfVsData({
          armyFaction: 'IMPERIAL KNIGHTS',
          reminder: { timings: [{ at: 'turn-end', turn: 'opponent' }] },
        }),
        [`ability:${waaagh}`]: textFactsOfVsData({ reminder: { timings: [command] }, references: ['Command Phase'] }),
        [`ability:${warCry}`]: textFactsOfVsData({ reminder: { timings: [command] }, references: ['Waaagh!', 'Command Phase'] }),
      },
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: { [chivalric]: 'Code Chivalric', [waaagh]: 'Waaagh!', [warCry]: 'War Cry' },
      },
    },
  }
  /** The army rules the sheet of a book's list of `entryId` alone prints, and the alerts it offers of them. */
  const armyRulesOf = (catalogueId: string, entryId: string) => {
    const roster = {
      catalogueId,
      detachmentIds: [],
      picks: [{ entryId, vs: vsFirstPickOf(read, { catalogueId, detachmentIds: [] }, entryId)! }],
    }
    const sheet = rosterLoadoutDatasheets(read, savedPickRead(roster, 0)!, null).selected
    const alerts = datasheetReminderAbilities(read, null, roster).flatMap(([, keys]) => keys)
    return {
      printed: sheet?.abilities.flatMap(({ name, kind }) => (kind === 'faction' ? [name] : [])),
      alerts: alerts.filter((key) => key.startsWith('faction:')),
    }
  }

  it('prints no army rule held under another Army Faction, as an Armiger’s Code Chivalric in an Adepta Sororitas list', () =>
    expect(armyRulesOf(sororitas.catalogueId, `vs:${armiger}`)).toEqual({ printed: [], alerts: [] }))

  it('prints no army rule that is part of another it prints, as Orks’ War Cry of Waaagh!', () =>
    expect(armyRulesOf(orks.catalogueId, `vs:${boy}`)).toEqual({
      printed: ['Waaagh!'],
      alerts: [reminderKey({ kind: 'faction', name: 'Waaagh!' })],
    }))
})

describe('a unit only VS Data defines, in a book with no tree', () => {
  const stats = { movement: 6, toughness: 3, save: 4, wounds: 1, leadership: 7, objectiveControl: 1 }
  const priced = (unit: string, name: string, points: number) => ({
    id: spaceMarines.faction,
    detachments: [],
    units: [{ id: unit, name, tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points }] }] }],
  })
  const catalogueOf = (released: ReturnType<typeof vsOnlyLoaded>): LoadedCatalogue => ({
    ...vsOnlyCatalogue(released),
    vsProfiles: vsProfilesIndex(vsRosterDefinitions(released.vsRoster!), {}, null, [], () => undefined),
  })
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [...gladiusList.detachmentIds] }

  it('names the wounds of each model line where its stat lines differ, as a battle tracks a Tempestor Prime among Scions', () => {
    const command = 'space-marines.vs-only-command-squad'
    const read = catalogueOf(
      vsOnlyLoaded({
        definitions: {
          unit: {
            [command]: record('Test Command Squad', {
              faction: spaceMarines.faction,
              coreAbilities: [],
              keywords: ['INFANTRY'],
              sizes: [5],
            }),
          },
          model: {
            [`${command}.prime`]: record('Test Prime', { unit: command, min: 1, max: 1, wargear: {} }),
            [`${command}.scion`]: record('Test Scion', { unit: command, min: 4, max: 4, wargear: {} }),
          },
          'unit-profile': {
            [`${command}.prime`]: record('Test Prime', { unit: command, models: [`${command}.prime`], ...stats, wounds: 3 }),
            [`${command}.scion`]: record('Test Scion', { unit: command, models: [`${command}.scion`], ...stats }),
          },
        },
        factions: [priced(command, 'Test Command Squad', 60)],
      }),
    )
    const units = [{ entryId: `vs:${command}`, vs: vsFirstPickOf(read, list, `vs:${command}`)! }]
    const roster = calculateRosterPrice(
      { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units },
      read,
      null,
    )!
    expect(roster.units[0]?.modelLines?.map(({ name, models, wounds }) => [name, models, wounds])).toEqual([
      ['Test Prime', 1, 3],
      ['Test Scion', 4, 1],
    ])
  })

  it('prints a record of its own that stands for a core ability it types among its core abilities, as a Plasmancer’s Support', () => {
    // A record a sheet printed apart, beside the attachments that name the units it joins, would be left out.
    const cryptek = 'space-marines.vs-only-cryptek'
    const released = vsOnlyLoaded({
      definitions: {
        unit: {
          [cryptek]: record('Test Cryptek', {
            faction: spaceMarines.faction,
            coreAbilities: [{ ability: 'support' }],
            keywords: ['INFANTRY'],
            sizes: [1],
            abilities: [`${cryptek}.support`],
          }),
        },
        model: { [`${cryptek}.model`]: record('Test Cryptek', { unit: cryptek, min: 1, max: 1, wargear: {} }) },
        'unit-profile': { [`${cryptek}.line`]: record('Test Cryptek', { unit: cryptek, ...stats }) },
      },
      factions: [priced(cryptek, 'Test Cryptek', 50)],
    })
    const catalogue = catalogueOf(released)
    const links = catalogue.vsRoster!.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    // VS Data names the record as the core ability it stands for.
    const read: LoadedCatalogue = {
      ...catalogue,
      vsRoster: { ...catalogue.vsRoster!, abilities: { ...links, names: { ...links.names, [`${cryptek}.support`]: 'Support' } } },
    }
    const picks = [{ entryId: `vs:${cryptek}`, vs: vsFirstPickOf(read, list, `vs:${cryptek}`)! }]
    const sheets = rosterLoadoutDatasheets(read, savedPickRead({ ...list, picks }, 0)!, null)
    const support = (sheet: { abilities: { name: string; kind: string; vsDataId?: string }[] } | null | undefined) =>
      (sheet?.abilities ?? []).filter(({ name }) => name === 'Support').map(({ kind, vsDataId }) => `${kind}: ${vsDataId}`)
    expect([support(sheets.selected), support(sheets.available)]).toEqual([[`core: ${cryptek}.support`], [`core: ${cryptek}.support`]])
  })
})

it('carries the abilities a pick offers onto the unit’s datasheet, so a page can tell them from what it always has', () => {
  const [triarch, stars, blades] = ['triarch-abilities', 'phaeron-of-the-stars-aura', 'phaeron-of-the-blades-aura'].map(
    (rule) => `${intercessorSquad.unit}.${rule}`,
  ) as [string, string, string]
  const rule = (id: string, data = {}) => ({ kind: 'ability', id, aliases: [], name: id, summary: 'A rule.', data })
  const squad = intercessorSquad.unit
  const { definitions } = vsOnlyLoaded().vsRoster!.construction
  const catalogue = vsOnlyProfiled(
    vsOnlyLoaded({
      rules: [rule(triarch, { offers: [stars, blades].map((id) => ({ kind: 'ability', id })) }), rule(stars), rule(blades)],
      definitions: {
        unit: {
          [squad]: { ...definitions.unit![squad]!, data: { ...definitions.unit![squad]!.data, abilities: [blades, stars, triarch] } },
        },
      },
    }),
  )
  const roster = { ...gladiusList, picks: [{ entryId: intercessorSquad.entryId }] }
  const vs = vsFirstPickOf(catalogue, { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }, intercessorSquad.entryId)!
  const sheet = rosterLoadoutDatasheets(
    catalogue,
    savedPickRead({ ...roster, picks: [{ entryId: intercessorSquad.entryId, vs }] }, 0)!,
    null,
  )
  expect(sheet.selected?.abilities.flatMap(({ vsDataId, offers }) => (offers ? [[vsDataId, offers]] : []))).toEqual([
    [triarch, [stars, blades]],
  ])
})

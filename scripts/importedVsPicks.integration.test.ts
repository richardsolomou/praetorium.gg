import { beforeAll, describe, expect, it } from 'vitest'
import { importVsMaps } from '../src/server/importVsMaps'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import { importRosterFile } from '../src/shared/rosterFiles'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const squad = 'space-marines.terminator-squad'
const file = `Test (380 Points)

Space Marines
Gladius Task Force
Strike Force (2,000 Points)

OTHER DATASHEETS

Terminator Squad (380 Points)
  • 1x Terminator Sergeant
     ◦ 1x Power fist
     ◦ 1x Storm bolter
  • 9x Terminator
     ◦ 1x Heavy flamer
     ◦ 9x Power fist
     ◦ 8x Storm bolter
`

describe.skipIf(!holdsVsData(directory))('an imported unit the builder adds by VS Data', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  type Maps = ReturnType<typeof importVsMaps>
  const read = (list: string, maps: Maps | null = importVsMaps()) =>
    importRosterFile({ file: list }, loaded, undefined, rules, undefined, undefined, maps ?? undefined)

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('comes in as a VS pick holding the selections its choices stand for', () => {
    expect(read(file).units[0]!.vs?.options).toEqual({ [`${squad}.terminator-loadout`]: { [`${squad}.heavy-flamer`]: 1 } })
  })

  // A Legends unit only VS Data defines, which the picker offers an Orks list by its `vs:` entry, its klaw swapped for a killsaw.
  const megaDread = (maps?: Maps | null) => {
    const unit = ['Mega Dread (225 Points)', '  • 2x Boombits', '  • 1x Dread killsaw', '  • 1x Killkannon', '  • 1x Stompy feet'].join(
      '\n',
    )
    const list = `Test (225 Points)\n\nOrks\nWar Horde\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${unit}\n`
    return read(list, maps)
  }

  it('comes in as a VS pick of the unit only VS Data defines that the picker offers, on the current server', () => {
    const dread = 'orks.mega-dread'
    const list = megaDread()
    expect({
      units: list.units.map((unit) => [unit.entryId, unit.vs?.options]),
      currentPoints: list.currentPoints,
      unknown: list.unknown.map((entry) => entry.name),
      unplaced: list.unplaced,
    }).toEqual({
      units: [[`vs:${dread}`, { [`${dread}.mega-dread-dread-rippa-klaw`]: { [`${dread}.dread-killsaw`]: 1 } }]],
      currentPoints: 225,
      unknown: [],
      unplaced: [],
    })
  })

  // VS Data names every unit and selection itself, so a device that holds no frozen maps reads the same picks.
  it('reads the same VS picks where the frozen maps are not held, as on a device', () => {
    const picks = (list: ReturnType<typeof read>) => list.units.map((unit) => [unit.entryId, unit.vs])
    expect([picks(read(file, null)), picks(megaDread(null))]).toEqual([picks(read(file)), picks(megaDread())])
  })

  // BSData lists a drone's weapon beside the drone, where VS Data files it as a profile of the drone.
  const carried = (unit: string) =>
    read(`Test (2,000 Points)\n\nT'au Empire\nKauyon\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${unit}\n`).units[0]!.vs

  it("comes in as a VS pick where the list prints a Recon Drone's burst cannon", () => {
    const team = 'tau-empire.pathfinder-team'
    const unit = [
      'Pathfinder Team (85 Points)',
      "  • 1x Pathfinder Shas'ui",
      '     ◦ 1x Close combat weapon',
      '     ◦ 1x Pulse carbine',
      '     ◦ 1x Pulse pistol',
      '     ◦ 1x Recon Drone',
      '     ◦ 1x Drone burst cannon',
      '  • 9x Pathfinder',
      '     ◦ 9x Close combat weapon',
      '     ◦ 6x Pulse carbine',
      '     ◦ 9x Pulse pistol',
      '     ◦ 3x Rail rifle',
    ]
    expect(carried(unit.join('\n'))?.options[`${team}.pathfinder-shasui-wargear-3`]).toEqual({ [`${team}.recon-drone`]: 1 })
  })

  const bikers = 'chaos-space-marines.chaos-bikers'
  const bikersPick = (champion: string) =>
    read(
      [
        '+ FACTION KEYWORD: Chaos - Chaos Space Marines',
        '',
        'OTHER DATASHEETS',
        '',
        'Chaos Bikers (70 pts)',
        `• 1x ${champion}`,
        '    • 1x Close combat weapon',
        '    • 1x Combi-bolter',
        '    • 1x Power fist',
        '    • Chaos icon',
        '• 2x Biker',
        '    • 2x Close combat weapon',
        '    • 2x Combi-bolter',
        '    • 2x Meltagun',
        '    • 2x Astartes chainsword',
        '',
        'Created with newrecruit.eu v35.79',
      ].join('\n'),
    ).units[0]!.vs

  it('comes in as a VS pick where a NewRecruit list names a Chaos Biker "Biker"', () => {
    expect(bikersPick('Biker Champion')?.options[`${bikers}.biker-champion-wargear`]).toEqual({ [`${bikers}.chaos-icon`]: 1 })
  })

  // A translated name keeps no Latin letters, so it must not match a model that has no reviewed spelling: the icon's carrier is a guess.
  it('guesses the carrier where a NewRecruit list names a model in another script', () => {
    expect(bikersPick('Чемпион')?.carrierGuessed).toEqual({ item: `${bikers}.chaos-icon`, kind: `${bikers}.biker-champion` })
  })

  it.each([
    [
      'chosen',
      'chosen-champion',
      [
        'Chosen (140 Points)',
        '  • 1x Chosen Champion',
        '     ◦ 1x Boltgun',
        '     ◦ 1x Plasma pistol',
        '     ◦ 1x Power fist',
        '  • 4x Chosen',
        '     ◦ 3x Accursed weapon',
        '     ◦ 3x Bolt pistol',
        '     ◦ 1x Boltgun',
        '     ◦ 2x Combi-weapon',
        '     ◦ 1x Paired accursed weapons',
        '     ◦ 1x Plasma pistol',
        '  • 1x Chaos icon',
      ],
    ],
    [
      'legionaries',
      'aspiring-champion',
      [
        'Legionaries (90 Points)',
        '  • 1x Aspiring Champion',
        '     ◦ 1x Astartes chainsword',
        '     ◦ 1x Bolt pistol',
        '  • 4x Legionary',
        '     ◦ 4x Bolt pistol',
        '     ◦ 4x Boltgun',
        '     ◦ 4x Close combat weapon',
        '  • 1x Chaos icon',
      ],
    ],
  ])('guesses the champion carries the Chaos Icon a list prints on no model of its %s', (unit, champion, lines) => {
    const list = `Test (2,000 Points)\n\nChaos Space Marines\nVeterans of the Long War\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${lines.join('\n')}\n`
    const datasheet = `chaos-space-marines.${unit}`
    expect(read(list).units[0]!.vs?.carrierGuessed).toEqual({ item: `${datasheet}.chaos-icon`, kind: `${datasheet}.${champion}` })
  })

  it("comes in as a VS pick where the list prints each MV15 Gun Drone's twin pulse blaster", () => {
    const lance = 'tau-empire.the-twin-lance'
    const rider = (name: string, gun: string) => [
      `  • 1x ${name}`,
      `     ◦ 1x ${gun}`,
      '     ◦ 1x MV15 Gun Drone',
      '     ◦ 1x Twin pulse blaster',
      '     ◦ 1x Shardstorm burst system',
      '     ◦ 1x XV pulse pistol',
    ]
    const unit = ['The Twin Lance (240 Points)', ...rider("Ri'Lantar", 'Fusion eliminator'), ...rider("Ri'Locai", 'Ion scattercannon')]
    const pick = carried(unit.join('\n'))
    expect({ models: pick?.models, options: pick?.options }).toEqual({
      models: { [`${lance}.rilantar`]: 1, [`${lance}.rilocai`]: 1 },
      options: {},
    })
  })

  // An import reads `SPELLINGS`, and a line in another number than VS Data's (`vsNumberSpelling`) still reads as its piece.
  const listed = (army: string, detachment: string, unit: string, maps?: Maps | null) =>
    read(
      `Test (2,000 Points)\n\n${army}\n${detachment}\nPriority Assets\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${unit}\n`,
      maps,
    )

  it('reads a piece the list prints in another number, as a Knight’s Icarus autocannons', () => {
    const preceptor = listed(
      'Imperial Knights',
      'Valourstrike Lance (3 Detachment Points)',
      [
        'Knight Preceptor (365 Points)',
        '  • 1x Icarus autocannons',
        '  • 1x Las-impulsor',
        '  • 1x Meltagun',
        '  • 1x Thunderstrike gauntlet',
      ].join('\n'),
    )
    expect(preceptor.unplaced).toEqual([])
    expect(Object.values(preceptor.units[0]?.vs?.options ?? {}).flatMap((taken) => Object.keys(taken))).toContain(
      'imperial-knights.knight-preceptor.twin-icarus-autocannon',
    )
  })

  it('comes in as a VS pick at the catalogue pick’s points where `SPELLINGS` folds its swap, as a Defiler’s Pyraflux magma cutter', () => {
    const unit = [
      'Defiler (310 Points)',
      '  • 1x Ectoplasma destructor',
      '  • 2x Pyraflux magma cutter',
      '  • 1x Heavy reaper autocannon',
      '  • 1x Heavy reaper autocannon',
      '  • 1x Shearing claws',
    ].join('\n')
    const defiler = listed('Thousand Sons', 'Grand Coven (3 Detachment Points)', unit)
    const points = (units: typeof defiler.units) =>
      calculateRosterPrice({ catalogueId: defiler.catalogueId!, detachmentIds: [], disposition: null, limit: 2000, units }, loaded, rules)
        ?.units[0]?.points
    const plain = listed('Thousand Sons', 'Grand Coven (3 Detachment Points)', unit, null)
    expect([Boolean(defiler.units[0]!.vs), points(defiler.units)]).toEqual([true, points(plain.units)])
  })

  it('still reports a piece only a profile spelling names, as a Cultist Champion’s Novitiate autopistol', () => {
    const mob = listed(
      'Chaos Space Marines',
      'Chaos Cult (3 Detachment Points)',
      [
        'Cultist Mob (50 Points)',
        '  • 1x Cultist Champion',
        '     ◦ 1x Novitiate autopistol',
        '     ◦ 1x Brutal assault weapon',
        '  • 9x Chaos Cultist',
        '     ◦ 9x Autopistol',
        '     ◦ 9x Brutal assault weapon',
      ].join('\n'),
    )
    expect(mob.unplaced.flatMap((unit) => unit.choices.map((choice) => choice.name))).toEqual(['Novitiate autopistol'])
  })
})

import { beforeAll, describe, expect, it } from 'vitest'
import { listForgeDetailed, listForgePiranhas } from '../src/core/rosterText.fixtures'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { custodesFortyKApp, custodesOfficial } from '../src/core/rosterText.custodes.fixture'
import { astraMilitarumNewRecruit, kriegGermanOfficial } from '../src/core/rosterText.krieg.fixture'
import { necronsOfficial } from '../src/core/rosterText.necrons.fixture'
import { chaosSpaceMarinesNewRecruit } from '../src/core/rosterText.chaosSpaceMarines.fixture'
import { bloodAngelsOfficial } from '../src/core/rosterText.bloodAngels.fixture'
import { salamandersNewRecruitAppHeader, salamandersOfficial } from '../src/core/rosterText.salamanders.fixture'
import { spaceWolvesFortyKApp, spaceWolvesFortyKAppGrouped, spaceWolvesOfficial } from '../src/core/rosterText.spaceWolves.fixture'
import { agentsFortyKApp } from '../src/core/rosterText.agents.fixture'
import { spaceMarinesFortyKAppMarkdown } from '../src/core/rosterText.spaceMarines.fixture'
import { whiteScarsOfficialFlattened } from '../src/core/rosterText.whiteScars.fixture'
import type { LoadedRules } from '../src/shared/rules'
import { calculateRosterPrice } from '../src/shared/pricing'
import { importRosterFile } from '../src/shared/rosterFiles'
import { importVsMaps } from '../src/server/importVsMaps'
import { importedRosterDraft } from '../src/server/rosterImport'
import { loadCatalogueTranslations } from '../src/server/catalogueTranslations'
import { vsSpelledWargear } from '../src/shared/importedVsPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { remember } from '../src/core/collections'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsSummaries(source))('genuine exports from other army builders', () => {
  let catalogue: LoadedCatalogue
  let rules: LoadedRules | null
  beforeAll(() => {
    ;({ catalogue, rules } = sharedSnapshot(source))
  })
  const imported = (file: string) => importRosterFile({ file }, catalogue, undefined, rules)
  const summary = (file: string) => {
    const result = imported(file)
    return {
      format: result.format,
      faction: result.catalogueName,
      detachments: result.detachmentIds.length,
      units: `${result.units.length} of ${result.sourceUnitCount}`,
      attached: result.units.filter((unit) => unit.attachedTo !== undefined).length,
      mismatches: [...result.unknown, ...result.unplaced],
      points: `${result.currentPoints} for ${result.reportedPoints}`,
    }
  }

  it('imports the plasma pistol of a Vanguard Veteran listed in the standard model group', () => {
    const file = `Jump squad (185 points)

Space Marines
Assault Brethren and Terminator Storm Force (2 Detachment Points)
Take and Hold
Incursion (1000 points)

Attached Units
Attached Unit 1

Chaplain with Jump Pack (75 points)
• Attached as: Leader (Character)
  • 1x Absolvor Bolt Pistol
    1x Crozius Arcanum

Vanguard Veteran Squad with Jump Packs (110 points)
• Attached as: Bodyguard
  • 1x Vanguard Veteran Sergeant
    • 1x Heavy Bolt Pistol
      1x Relic Blade
  • 4x Vanguard Veteran
    • 3x Heavy Bolt Pistol
      4x Master-crafted Power Weapon
      1x Plasma pistol
`
    expect(wargear(file, 'Vanguard Veteran Squad with Jump Packs')).toContain('1x plasma pistol')
  })

  it('imports a complex ListForge Orks export with attached Boyz and a repeated datasheet', () => {
    const file = `Dread test - Orks - Purge the Foe - Dread Mob, Green Tide (885 Points)

Painboy: Dok's Toolz, ’Urty syringe + Boyz: Nob, 9x Boy (130 pts)
Weirdboy: Copper Staff, Power Vomit + Boyz: Nob, 9x Boy (145 pts)
Big Mek Dakkarig: Blitzkannon, Multi-busta Launcha, Stompy Feet, E: Dreadherder (190 pts)
Warboss: Kustom Choppa, Kustom Shoota, Warlord (100 pts)
Warboss: Kustom Choppa, Kustom Shoota (100 pts)
2x Gretchin: 10x Gretchin (90 pts)
Killa Kans: 3x Killa Kan (130 pts)
`
    expect(summary(file)).toEqual({
      format: 'listforge',
      faction: 'Xenos - Orks',
      detachments: 2,
      units: '10 of 10',
      attached: 2,
      mismatches: [],
      points: '890 for 885',
    })
  })

  it.each([
    ['with its title', 'Ork test - Orks - Purge the Foe - Dread Mob, Green Tide (825 Points)\n\n'],
    ['without its title', ''],
  ])('imports ListForge Simple Text %s with the listed sizes and default equipment', (_label, header) => {
    const file = `${header}Big Mek with Shokk Attack Gun + 6 Tankbustas (270 pts)
Big Mek Dakkarig with Dreadherder (190 pts)
Warboss - Warlord (100 pts)
3x10 Gretchin (135 pts)
3 Killa Kans (130 pts)
`
    const result = imported(file)
    expect({
      format: result.format,
      models: result.units.map((unit) => unit.models),
      attachment: result.units[0]?.attachedTo,
      warlord: Boolean(result.units[3]?.vs?.warlord) || Object.values(result.units[3]?.toggles ?? {}).includes(1),
      equipment: wargear(file, 'Big Mek Dakkarig'),
      enhancements: priced(file)?.units.find((unit) => unit.name === 'Big Mek Dakkarig')?.enhancements,
      mismatches: [...result.unknown, ...result.unplaced],
    }).toEqual({
      format: 'listforge-simple',
      models: [1, 6, 1, 1, 10, 10, 10, 3],
      attachment: 1,
      warlord: true,
      equipment: expect.arrayContaining(['1x blitzkannon']),
      enhancements: [],
      mismatches: [],
    })
  })

  const official = (faction: string, detachment: string, unit: string) =>
    `List (2000 points)\n\n${faction}\n${detachment} (3 Detachment Points)\nPurge the Foe\nStrike Force (2000 points)\n\nOTHER DATASHEETS\n\n${unit}\n`

  // The official app names models its own way: these are the shapes of real tournament lists.
  it.each([
    [
      'an Ork plural',
      'Orks',
      'War Horde',
      'Flash Gitz (150 points)\n  • 9x Flash Git\n    • 9x Choppa\n      9x Snazzgun\n  • 1x Kaptin\n    • 1x Choppa\n      1x Snazzgun',
    ],
    [
      'a keyword prefix',
      'Chaos Space Marines',
      'Veterans of the Long War',
      'Cultist Mob (50 points)\n  • 1x Cultist Champion\n    • 1x Autopistol\n      1x Brutal assault weapon\n  • 9x Chaos Cultist\n    • 9x Autopistol\n      9x Brutal assault weapon',
    ],
    [
      "the unit's last word left off",
      'Adepta Sororitas',
      'Hallowed Martyrs',
      'Paragon Warsuits (180 points)\n  • 1x Paragon Superior\n    • 1x Bolt pistol\n      1x Heavy bolter\n      1x Paragon storm bolters\n      1x Paragon war blade\n  • 2x Paragon\n    • 2x Bolt pistol\n      2x Heavy bolter\n      2x Paragon storm bolters\n      2x Paragon war blade',
    ],
    [
      '"with" for "w/"',
      'Dark Angels',
      'Gauntlet Task Force',
      'Company Heroes (125 points)\n  • 1x Company Champion\n    • 1x Master-crafted Bolt Pistol\n      1x Master-crafted Power Weapon\n  • 1x Company veteran with bolt rifle\n    • 1x Combat Knife\n      1x Master-crafted Bolt Pistol\n      1x Master-crafted Bolt Rifle\n  • 1x Ancient\n    • 1x Combat Knife\n      1x Master-crafted Bolt Pistol\n      1x Master-crafted Bolt Rifle\n  • 1x Company Veteran with heavy bolter\n    • 1x Combat Knife\n      1x Master-crafted Bolt Pistol\n      1x Master-crafted Heavy Bolter',
    ],
    [
      'a stat line',
      'Deathwatch',
      'Black Spear Task Force',
      'Talonstrike Kill Team (265 points)\n  • 1x Kill Team Sergeant with Jump Pack\n    • 1x Plasma pistol\n      1x Power fist\n  • 4x Kill Team Intercessor with Jump Pack\n    • 4x Astartes chainsword\n      2x Heavy bolt pistol\n      2x Plasma pistol\n  • 5x Kill Team Heavy Intercessor with Jump Pack\n    • 5x Assault bolters',
    ],
    [
      'the owner of its wargear',
      'Astra Militarum',
      'Grizzled Company',
      "Gaunt's Ghosts (95 points)\n  • 1x Ibram Gaunt\n    • 1x Bolt Pistol\n      1x Gaunt's chainsword\n  • 1x Colm Corbec\n    • 1x Corbec's hot-shot lascarbine\n      1x Straight silver knife\n  • 1x Elim Rawne\n    • 1x Rawne's lascarbine\n      1x Straight silver knife\n  • 1x Hlaine Larkin\n    • 1x Larkin's long-las\n      1x Straight silver knife\n  • 1x 'Try Again' Bragg\n    • 1x Bragg's autocannon\n      1x Straight silver knife\n  • 1x Oan Mkoll\n    • 1x Lascarbine\n      1x Mkoll's straight silver knife",
    ],
    [
      'its renamed stat line',
      'Drukhari',
      'Spectacle of Spite',
      'Hellions (90 points)\n  • 1x Helliarch\n    • 1x Hellglaive\n      1x Splinter pods\n  • 4x Hellion\n    • 4x Hellglaive\n      4x Splinter pods',
    ],
    [
      'the keyword its upgrade grants',
      'Tyranids',
      'Subterranean Assault',
      'Trygon (155 points)\n  • Subterranean Assault Keywords: Character\n  • 1x Bio-electric pulse\n    1x Trygon scything talons\n  • Enhancement: Trygon Prime',
    ],
    [
      'the keyword its detachment grants',
      'Chaos Knights',
      'Houndpack Lance',
      "War Dog Karnivore (175 points)\n  • Warlord\n  • Houndpack Lance Keyword: Character\n  • 1x Havoc multi-launcher\n    1x Reaper chaintalon\n    1x Slaughterclaw\n  • Enhancement: Preyslayer's Mantle",
    ],
    [
      'its kind without the bracketed loadout',
      'Adeptus Mechanicus',
      'Haloscreed Battle Clade',
      'Sicarian Infiltrators (75 points)\n  • 1x Sicarian Infiltrator Princeps\n    • 1x Flechette blaster\n      1x Taser goad\n  • 4x Sicarian Infiltrator\n    • 4x Flechette blaster\n      4x Taser goad',
    ],
    [
      "its kind without the unit's first words",
      'Space Marines',
      'Gladius Task Force',
      'Terminator Assault Squad (380 points)\n  • 1x Terminator Sergeant\n    • 1x Storm Shield\n      1x Thunder Hammer\n  • 9x Terminator\n    • 5x Storm Shield\n      5x Thunder Hammer\n      4x Twin Lightning Claws',
    ],
    [
      'its kind when its own model carries the wargear',
      "T'au Empire",
      'Kroot Hunting Pack',
      'Kroot Farstalkers (75 points)\n  • 1x Kroot Kill-broker\n    • 1x Kroot pistol\n      1x Ritual blade\n      1x T’au-tech rifle\n  • 9x Kroot Farstalker\n    • 9x Close combat weapon\n      8x Farstalker firearm\n      9x Kroot pistol\n      1x Londaxi tribalest\n      1x Pech’ra\n  • 2x Kroot Hound\n    • 2x Ripping fangs',
    ],
    [
      'its loadout',
      'Deathwatch',
      'Black Spear Task Force',
      'Indomitor Kill Team (280 points)\n  • 4x Kill Team Heavy Intercessor with Deathwatch Heavy Bolt Rifle and Ceramite Fists.\n     ◦ 4x Ceramite Fists\n     ◦ 2x Deathwatch Heavy Bolt Rifle\n     ◦ 2x Deathwatch Heavy Bolter\n  • 3x Kill Team Heavy Intercessor with Flamestorm Gauntlets and Twin Power Fists\n     ◦ 3x Auto boltstorm gauntlets\n     ◦ 3x Fragstorm grenade launcher\n     ◦ 3x Twin power fists\n  • 3x Kill Team Heavy Intercessor with Melta Rifle, Bolt Pistol and Ceramite Fists\n     ◦ 3x Bolt Pistol\n     ◦ 3x Ceramite Fists\n     ◦ 3x Melta Rifle',
    ],
  ])('reads an official-app model named by %s', (_shape, faction, detachment, unit) => {
    expect(summary(official(faction, detachment, unit)).mismatches).toEqual([])
  })

  it('reads an official-app model named by a faction prefix, and a loadout the current rules refuse as printed', () => {
    const file = official(
      'World Eaters',
      'Berzerker Warband',
      'Chaos Terminators (170 points)\n  • 1x World Eaters Terminator Champion\n    • 1x Paired accursed weapons\n  • 4x World Eaters Terminator\n    • 4x Combi-bolter\n      4x Power fist',
    )
    // VS Data's current rules take fewer power fists in the squad, so it comes in as printed, noted.
    expect(summary(file).mismatches).toEqual([
      {
        unit: 'Chaos Terminators',
        choices: [
          { name: 'Loadout', reason: 'the current rules refuse it as read; it came in as the list prints it, to check in the builder' },
        ],
      },
    ])
    expect(imported(file).units[0]?.vs?.options).toMatchObject({
      'world-eaters.chaos-terminators.world-eaters-terminator-accursed-weapon': { 'world-eaters.chaos-terminators.power-fist': 4 },
    })
  })

  it('brings in a unit with a line the catalogue no longer names, and names that line', () => {
    const file = official(
      'Adeptus Custodes',
      'Lions of the Emperor',
      'Prosecutors (55 points)\n  • 1x Prosecutor Sister Superior\n    • 1x Boltgun\n      1x Close combat weapon\n      1x Warp-blade of Ages\n  • 4x Prosecutor\n    • 4x Boltgun\n      4x Close combat weapon',
    )
    expect(imported(file)).toMatchObject({
      unplaced: [
        {
          unit: 'Prosecutors',
          choices: [{ name: 'Warp-blade of Ages', reason: 'nothing in the Adeptus Custodes catalogue is called that' }],
        },
      ],
      units: [{ models: 5 }],
    })
  })

  it('gives each of two characters the enhancement of that name from a different detachment', () => {
    // MFM 1.7 files Towering Arrogance under both Kabalite Cartel and Kabalite Agonysts.
    const file = `List (2000 points)\n\nDrukhari\nKabalite Cartel and Kabalite Agonysts (3 Detachment Points)\nPurge the Foe\nStrike Force (2000 points)\n\nCHARACTERS\n\nArchon (110 points)\n  • Warlord\n  • 1x Huskblade\n  • 1x Soul Trap\n  • Enhancement: Towering Arrogance\n\nArchon (110 points)\n  • 1x Huskblade\n  • 1x Soul Trap\n  • Enhancement: Towering Arrogance\n`
    expect(priced(file)?.errors).toEqual([])
  })

  it('leaves a second copy of an enhancement where the list takes only one detachment offering it', () => {
    const file = `List (2000 points)\n\nDrukhari\nSpectacle of Spite (2 Detachment Points)\nPurge the Foe\nStrike Force (2000 points)\n\nCHARACTERS\n\nSuccubus (75 points)\n  • Warlord\n  • 1x Archite glaive and agoniser\n  • Enhancement: Periapt of Torments\n\nSuccubus (75 points)\n  • 1x Archite glaive and agoniser\n  • Enhancement: Periapt of Torments\n`
    expect(priced(file)?.errors.map((error) => error.message)).toEqual(['Periapt of Torments is taken at most once'])
  })

  it('keeps three detachments of a list that names none and holds enhancements from four, and reports the fourth', () => {
    const enhancements = ['Imperium’s Sword', 'Beacon Angelis', 'Master-forged Firearms', 'Linebreaker Onslaught']
    const file = `List (2000 points)\n\nSpace Marines\nStrike Force (2000 points)\n\nCHARACTERS\n\n${enhancements.map((name) => `Captain (80 points)\n  • Enhancement: ${name}\n`).join('\n')}`
    const result = imported(file)
    expect(result.units).toHaveLength(4)
    expect(result.unknown).toEqual([{ name: 'Gauntlet Task Force', reason: 'a list takes at most 3 detachments' }])
    expect(result.unplaced).toEqual([
      {
        unit: 'Captain (entry 4)',
        choices: [{ name: 'Linebreaker Onslaught', reason: 'an enhancement of the Gauntlet Task Force detachment' }],
      },
    ])
    expect(importedRosterDraft(result)?.detachmentIds).toHaveLength(3)
  })

  it('makes the one character that can be Warlord the Warlord of a list naming none', () => {
    const file = official('Ultramarines', 'Gladius Task Force', 'Marneus Calgar (180 points)\n  • 1x Gauntlets of Ultramar')
    expect(priced(file)?.errors).toEqual([])
  })

  it('reads an upgrade older official-app data qualifies as "(Upgarde)"', () => {
    const file = official(
      'Dark Angels',
      'Darkflight Pursuit',
      'Land Speeder Vengeance (160 points)\n  • 1x Armoured Hull\n    1x Heavy Bolter\n    1x Plasma Storm Battery\n  • Enhancement: Nightforged Battery (Upgarde)',
    )
    expect(summary(file).mismatches).toEqual([])
  })

  it("reads the official app's close combat weapon as the one melee weapon a datasheet starts with", () => {
    const file = official(
      'Adeptus Custodes',
      'Lions of the Emperor',
      'Prosecutors (55 points)\n  • 1x Prosecutor Sister Superior\n    • 1x Boltgun\n      1x Close combat weapon\n  • 4x Prosecutor\n    • 4x Boltgun\n      4x Close combat weapon',
    )
    expect(summary(file).mismatches).toEqual([])
  })

  // VS Data spells some datasheet names its own way: with a non-breaking hyphen, as its "Shield‑Captain", or in lower case.
  const named = (candidate: { name: string }, name: string) => candidate.name.replace(/\u2011/g, '-').toLowerCase() === name.toLowerCase()
  const priced = (file: string) => {
    const result = imported(file)
    return calculateRosterPrice(
      { catalogueId: result.catalogueId!, detachmentIds: result.detachmentIds, disposition: null, limit: 2000, units: result.units },
      catalogue,
      rules,
    )
  }
  const wargear = (file: string, unit: string) => {
    const held = priced(file)?.units.find((candidate) => named(candidate, unit))?.wargear ?? []
    return held.map((piece) => `${piece.count}x ${piece.name.toLowerCase()}`)
  }
  // In VS Data's spellings, as import parity reads a unit, whether it came in as a catalogue pick or a VS pick.
  const vsWargear = (file: string, name: string) => {
    const result = imported(file)
    const unit = priced(file)!.units.find((candidate) => named(candidate, name))!
    return vsSpelledWargear(catalogue, result.catalogueId!, unit, result.units[unit.key]!, null)
  }

  it('arms each heavy-weapon Terminator with one melee weapon', () => {
    const file = official(
      'Space Marines',
      'Deathwatch Support',
      'Deathwatch Terminator Squad (200 points)\n  • 1x Deathwatch Terminator Sergeant\n    • 1x Storm Shield\n      1x Thunder Hammer\n  • 4x Deathwatch Terminator\n    • 3x Chainfist\n      3x Plasma Cannon\n      1x Storm Shield\n      1x Thunder Hammer',
    )
    expect(priced(file)?.errors).toEqual([])
  })

  it('gives a Stealth Battlesuits squad its one homing beacon and only the burst cannons it lists', () => {
    const file = official(
      "T'au Empire",
      'Kauyon',
      "Stealth Battlesuits (100 points)\n  • 1x Stealth Shas'vre\n    • 1x Battlesuit fists\n      1x Burst cannon\n      1x Gun Drone\n      1x Marker Drone\n      1x Pulse pistol\n  • 4x Stealth Shas'ui\n    • 4x Battlesuit fists\n      4x Burst cannon\n      1x Homing Beacon",
    )
    expect({
      errors: priced(file)?.errors,
      wargear: wargear(file, 'Stealth Battlesuits').filter((piece) => /beacon|fusion/.test(piece)),
    }).toEqual({
      errors: [],
      wargear: ['1x homing beacon'],
    })
  })

  it("keeps a sergeant's wargear with the sergeant when the list names him differently", () => {
    const file = official(
      'Space Marines',
      'Gladius Task Force',
      'Terminator Assault Squad (380 points)\n  • 1x Terminator Sergeant\n    • 1x Storm Shield\n      1x Thunder Hammer\n  • 9x Terminator\n    • 5x Storm Shield\n      5x Thunder Hammer\n      4x Twin Lightning Claws',
    )
    expect(wargear(file, 'Terminator Assault Squad').sort()).toEqual(['4x twin lightning claws', '6x storm shield', '6x thunder hammer'])
  })

  it("keeps a Hekatrix's stated pistol", () => {
    expect(wargear(listForgeDetailed, 'Wyches')).toContain('1x blast pistol')
  })

  it("keeps both of a Piranha's stated seeker missiles", () => {
    expect(wargear(listForgePiranhas, 'Piranhas')).toContain('2x seeker missile')
  })

  // Warmind's ListForge and official-app layouts state no model count, and a Wyches squad is always ten.
  const wychesLoadout = ['7x Splinter Pistol', '3x Gladiatorial Weapons', '7x Hekatarii Blade']
  const wychesFrom = {
    warmindListForge: `Wyches - Drukhari - Exhibition of Slaughter (90 Points)\n\nBattle Size: Strike Force (2000 point limit)\n\nBattleline:\nWyches (90 pts)\n• B: ${wychesLoadout.join(', ')}`,
    warmindOfficial: `Wyches (90 points)\n\nDrukhari\nExhibition of Slaughter (1 Detachment Point)\nStrike Force (2000 points)\n\nBATTLELINE\n\nWyches (90 points)\n${wychesLoadout.map((line) => `  • ${line}`).join('\n')}\n`,
  }

  it.each(Object.entries(wychesFrom))('imports Wyches from %s without a mismatch', (_name, file) => {
    expect(summary(file).mismatches).toEqual([])
  })

  it.each(Object.entries(wychesFrom))('keeps all three Gladiatorial Weapons in Wyches from %s', (_name, file) => {
    expect(wargear(file, 'Wyches')).toContain('3x gladiatorial weapons')
  })

  // Agents of the Imperium hold the Simulacrum Sanctifier on the datasheet, outside any group.
  const alliedSanctifiers = `Sanitised list - Grey Knights - Take and Hold - Warpbane Task Force (100 Points)


Allies: Imperial Agents:
Sanctifiers (100 pts)
  • Death Cult Assassin
    • Death Cult blades
  • Miraculist
    • Burning hands
    • Holy fire
  • Missionary w/ flamer
    • Ministorum flamer
    • Sanctifier melee weapon
  • Missionary w/ plasma gun
    • Plasma gun
    • Sanctifier melee weapon
  • Salvationist
    • Close combat weapon
    • Salvationist Medikit
  • 3x Sanctifier w/ hand flamer
    • 3x Ministorum hand flamer
    • 3x Sanctifier melee weapon
  • Sanctifier w/ simulacrum imperialis
    • Close combat weapon
    • Ministorum hand flamer
    • Simulacrum Imperialis
`

  it('places an allied Simulacrum Sanctifier', () => {
    expect(summary(alliedSanctifiers).mismatches).toEqual([])
  })

  it('arms an allied Simulacrum Sanctifier', () => {
    expect(wargear(alliedSanctifiers, 'Sanctifiers')).toContain('1x simulacrum imperialis')
  })

  // Skitarii Rangers hold their specialists in a group beside the galvanic-rifle Rangers they replace.
  const skitariiRangers = `Adeptus Mechanicus
Lords of the Forge (3 Detachment Points)
Strike Force (2,000 Points)

BATTLELINE

Skitarii Rangers (85 Points)
• 1x Skitarii Ranger Alpha
◦ 1x Alpha combat weapon
◦ 1x Close combat weapon
◦ 1x Galvanic rifle
• 9x Skitarii Ranger
◦ 1x Arc rifle
◦ 9x Close combat weapon
◦ 6x Galvanic rifle
◦ 1x Omnispex
◦ 1x Plasma caliver
◦ 1x Transuranic arquebus
`

  it('places every Skitarii Rangers specialist', () => {
    expect(summary(skitariiRangers).mismatches).toEqual([])
  })

  it('takes the galvanic rifles of the Skitarii Rangers each specialist replaces', () => {
    expect(wargear(skitariiRangers, 'Skitarii Rangers')).toContain('7x galvanic rifle')
  })

  // The official app names Scion specialists by their kind, and Aquilons fill their group with a model it does not offer.
  const tempestus = {
    'Militarum Tempestus Command Squad': `Astra Militarum
Combined Arms (1 Detachment Point)
Strike Force (2,000 Points)

OTHER DATASHEETS

Militarum Tempestus Command Squad (100 Points)
• 1x Tempestor Prime
◦ 1x Plasma pistol
◦ 1x Tempestus dagger
• 4x Tempestus Scion
◦ 4x Close combat weapon
◦ 2x Hot-shot laspistol
◦ 1x Medi-pack
◦ 1x Master vox
◦ 1x Meltagun
◦ 1x Hot-shot lasgun
`,
    'Tempestus Aquilons': `Astra Militarum
Combined Arms (1 Detachment Point)
Strike Force (2,000 Points)

OTHER DATASHEETS

Tempestus Aquilons (95 Points)
• 1x Tempestor Aquilon
◦ 1x Close combat weapon
◦ 1x Hot-shot lascarbine
◦ 1x Sentry flamer
• 9x Tempestus Aquilon
◦ 9x Close combat weapon
◦ 7x Hot-shot lascarbine
◦ 1x Plasma carbine
◦ 1x Hot-shot long las
`,
  }

  it.each(Object.entries(tempestus))('places every %s specialist', (_name, file) => {
    expect(summary(file).mismatches).toEqual([])
  })

  // The datasheet opens its eviscerator models one per five Berzerkers, each taking a Berzerker's place.
  it.each([
    [
      'the official app',
      `Berzerkers (170 Points)

World Eaters
Berzerker Warband (1 Detachment Points)
Purge the Foe
Strike Force (2,000 Points)

OTHER DATASHEETS

Khorne Berzerkers (170 Points)
  • 1x Khorne Berzerker Champion
     ◦ 1x Chainblade
     ◦ 1x Plasma pistol
  • 9x Khorne Berzerker
     ◦ 7x Bolt pistol
     ◦ 7x Chainblade
     ◦ 1x Icon of Khorne
     ◦ 2x Khornate eviscerator
     ◦ 2x Plasma pistol

Exported with App Version: v2.8.1 (1), Data Version: v995`,
    ],
    [
      'New Recruit',
      `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Chaos - World Eaters
+ DETACHMENT: Berzerker Warband
+ TOTAL ARMY POINTS: 170pts
+++++++++++++++++++++++++++++++++++++++++++++++

10x Khorne Berzerkers (170 pts)
• 9x Khorne Berzerker
    7 with Bolt pistol, Chainblade
    1 with Khornate eviscerator, Plasma pistol
    1 with Icon of Khorne, Khornate eviscerator, Plasma pistol
• 1x Khorne Berzerker Champion: Chainblade, Plasma pistol

Created with newrecruit.eu v36.47`,
    ],
  ])('fields Khorne Berzerkers with eviscerators and plasma pistols from %s', (_source, file) => {
    expect(vsWargear(file, 'Khorne Berzerkers')).toEqual(
      expect.arrayContaining(['2x khornate-eviscerator', '3x plasma-pistol', '7x bolt-pistol', '8x chainblade']),
    )
  })

  const officialApp = (faction: string, unit: string, dataVersion = 995) => `Imported (2,000 Points)

${faction}
Strike Force (2,000 Points)

OTHER DATASHEETS

${unit}

Exported with App Version: v2.8.1 (1), Data Version: v${dataVersion}`

  // Lists that placed at tournaments, each placing wargear where the catalogue nests or shares it.
  it.each([
    [
      'storm bolter and hunter-killer missile in one uncapped group',
      'Adepta Sororitas',
      'Castigator',
      `Castigator (165 points)
  • 1x Armoured tracks
    1x Castigator autocannons
    3x Heavy bolter
    1x Hunter-killer missile
    1x Storm bolter`,
      ['1x hunter-killer missile', '1x storm bolter'],
    ],
    [
      'Wraiths named after their datasheet',
      'Necrons',
      'Canoptek Wraiths',
      `Canoptek Wraiths (95 points)
  • 3x Canoptek Wraith
    • 3x Particle caster
      3x Vicious claws`,
      ['3x particle caster'],
    ],
    [
      'the reported Chaos Terminators, whose heavy weapons only some models carry',
      'Chaos Space Marines',
      'Chaos Terminator Squad',
      `Chaos Terminator Squad (370 Points)
  • 1x Terminator Champion
     ◦ 1x Chainfist
     ◦ 1x Combi-bolter
  • 9x Chaos Terminator
     ◦ 2x Accursed weapon
     ◦ 1x Chainfist
     ◦ 7x Combi-bolter
     ◦ 6x Power fist
     ◦ 2x Reaper autocannon`,
      ['2x reaper autocannon', '6x power fist', '2x accursed weapon'],
    ],
    [
      'a unit-wide icon printed under the Champion',
      'Chaos Space Marines',
      'Chaos Bikers',
      `Chaos Bikers (70 Points)
  • 1x Biker Champion
     ◦ 1x Chaos Icon
     ◦ 1x Close combat weapon
     ◦ 1x Combi-bolter
     ◦ 1x Power fist
  • 2x Chaos Biker
     ◦ 2x Astartes chainsword
     ◦ 2x Close combat weapon
     ◦ 2x Combi-bolter
     ◦ 2x Plasma gun`,
      ['1x chaos icon', '2x plasma gun', '2x astartes chainsword'],
    ],
    [
      'the reported Allarus Custodians with a Vexilla',
      'Adeptus Custodes',
      'Allarus Custodians',
      `Allarus Custodians (195 Points)
  • 3x Allarus Custodians
     • 3x Balistus Grenade Launcher
     • 3x Castellan Axe
     • 1x Vexilla`,
      ['1x vexilla', '3x castellan axe'],
    ],
    [
      'heavy weapon Terminators, each with a melee weapon',
      'Space Marines',
      'Deathwatch Terminator Squad',
      `Deathwatch Terminator Squad (200 points)
  • 1x Deathwatch Terminator Sergeant
    • 1x Storm Shield
      1x Thunder Hammer
  • 4x Deathwatch Terminator
    • 3x Chainfist
      3x Plasma Cannon
      1x Storm Shield
      1x Thunder Hammer`,
      ['3x chainfist', '3x plasma cannon'],
    ],
    [
      'Neophytes whose second pair of heavy weapons needs twenty models',
      'Genestealer Cults',
      'Neophyte Hybrids',
      `Neophyte Hybrids (135 Points)
  • 1x Neophyte Leader
     ◦ 1x Anointed pistol
     ◦ 1x Autopistol
     ◦ 1x Power weapon
  • 19x Neophyte Hybrid
     ◦ 19x Autopistol
     ◦ 19x Close combat weapon
     ◦ 1x Cult Icon
     ◦ 2x Grenade launcher
     ◦ 11x Hybrid firearm
     ◦ 2x Mining laser
     ◦ 2x Seismic cannon
     ◦ 2x Webber`,
      ['2x mining laser', '2x seismic cannon', '2x webber', '11x hybrid firearm'],
    ],
    [
      'a Talos whose arms both offer the macro-scalpel',
      'Drukhari',
      'Talos',
      `Talos (150 Points)
  • 2x Talos
     ◦ 2x Macro-scalpel
     ◦ 2x Twin heat lance
     ◦ 2x Twin liquifier gun`,
      ['2x twin liquifier gun', '2x macro-scalpel'],
    ],
    [
      'a Rhino with its own combi-bolter beside the optional one',
      'Death Guard',
      'Chaos Rhino',
      `Chaos Rhino (75 points)
  • 1x Armoured tracks
    2x Combi-bolter
    1x Havoc launcher`,
      ['2x combi-bolter', '1x havoc launcher'],
    ],
    [
      'cyclone Terminators, not counted by the thunder hammer they could take instead',
      'Space Marines',
      'Deathwatch Terminator Squad',
      `Deathwatch Terminator Squad (190 points)
  • 1x Deathwatch Terminator Sergeant
    • 1x Storm Shield
      1x Thunder hammer
  • 4x Deathwatch Terminator
    • 3x Cyclone missile launcher
      3x Power fist
      1x Storm Shield
      3x Storm bolter
      1x Thunder hammer`,
      ['3x cyclone missile launcher'],
    ],
    [
      'a squad grenade launcher printed under the Sergeant',
      'Space Marines',
      'Intercessor Squad',
      `Intercessor Squad (80 points)
  • 1x Intercessor Sergeant
    • 1x Astartes grenade launcher
      1x Bolt pistol
      1x Bolt rifle
      1x Power fist
  • 4x Intercessor
    • 4x Bolt pistol
      4x Bolt rifle
      4x Close combat weapon`,
      ['1x grenade launcher', '1x power fist'],
    ],
    [
      'a Jakhal mauler chainblade, without the autopistols the app leaves off',
      'World Eaters',
      'Jakhals',
      `Jakhals (65 Points)
  • 1x Jakhal Pack Leader
  • 1x Dishonoured
  • 8x Jakhal
     ◦ 7x Chainblades
     ◦ 1x Mauler chainblade`,
      ['1x mauler chainblade'],
    ],
    [
      'a multi-melta beside the meltagun the special weapon Sister must take',
      'Adepta Sororitas',
      'Battle Sisters Squad',
      `Battle Sisters Squad (100 points)
  • 1x Sister Superior
    • 1x Bolt pistol
      1x Close combat weapon
      1x Inferno pistol
      1x Power weapon
  • 9x Battle Sister
    • 9x Bolt pistol
      7x Boltgun
      9x Close combat weapon
      1x Meltagun
      1x Multi-melta
      1x Simulacrum Imperialis`,
      ['1x multi-melta', '1x meltagun'],
    ],
    [
      'a heavy bolter beside a Ministorum flamer, which either weapon Sister could take',
      'Adepta Sororitas',
      'Battle Sisters Squad',
      `Battle Sisters Squad (100 points)
  • 1x Sister Superior
    • 1x Bolt pistol
      1x Close combat weapon
      1x Plasma pistol
      1x Power weapon
  • 9x Battle Sister
    • 9x Bolt pistol
      7x Boltgun
      9x Close combat weapon
      1x Heavy bolter
      1x Ministorum flamer
      1x Simulacrum Imperialis`,
      ['1x heavy bolter', '1x ministorum flamer'],
    ],
    [
      'a Lieutenant power weapon in his bolter’s place, beside the fists his melee choice alone offers',
      'Black Templars',
      'Lieutenant',
      `Lieutenant (45 points)
  • 1x Bolt Pistol
    1x Close combat weapon
    1x Master-crafted power weapon`,
      ['1x ceramite fists', '1x master-crafted power weapon'],
    ],
    [
      'the crushing claws a Carnifex’s second arm takes beside its first arm’s deathspitters',
      'Tyranids',
      'Carnifexes',
      `Carnifexes (180 points)
  • 2x Carnifex
    • 2x Bio-plasma
      2x Carnifex crushing claws
      2x Chitinous claws and teeth
      2x Deathspitters with slimer maggots
      2x Spine banks`,
      ['2x carnifex crushing claws', '2x deathspitters with slimer maggots'],
    ],
  ])('places %s', (_case, faction, unit, text, pieces) => {
    const held = wargear(officialApp(faction, text), unit)
    for (const piece of pieces) expect(held).toContain(piece)
  })

  // Lists that placed at tournaments, whose wargear the catalogue reads another way than the app prints it, read as the
  // server reads them, through the frozen per-choice map.
  const onServer = (file: string) => importRosterFile({ file }, catalogue, undefined, rules, undefined, undefined, importVsMaps())

  // As the server reads a list, with every name the official app prints in another language.
  let translations: ReturnType<typeof loadCatalogueTranslations> | undefined
  const translated = (file: string) =>
    importRosterFile({ file }, catalogue, undefined, rules, (translations ??= loadCatalogueTranslations(source)), undefined, importVsMaps())

  const appExport = (detachment: string, unit: string, dataVersion: number) =>
    `Imported (2,000 Points)\n\nSpace Marines\nBlood Angels\n${detachment} (1 Detachment Point)\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${unit}\n\nExported with App Version: v2.8.1 (1), Data Version: v${dataVersion}`
  const terminators = (points: number) => `Terminator Squad (${points} Points)
• Enhancements: Furious Assault (Upgrade)
• 9x Terminator
◦ 2x Assault Cannon
◦ 9x Chainfist
◦ 7x Storm Bolter
• 1x Terminator Sergeant
◦ 1x Chainfist
◦ 1x Storm Bolter`

  // VS Data names the upgrade "Furious Assault (Upgrade)"; read without it, the unit fell back to the catalogue, which
  // fielded two of the printed chainfists as power fists, as it fields a Vanguard Veteran's combat shield as his pistol.
  it('reads an upgraded Terminator Squad straight into VS Data with every chainfist it prints', () => {
    const file = appExport('Assault Brethren', terminators(465), rules!.appDataBuild!)
    const result = onServer(file)
    expect(result.unplaced).toEqual([])
    expect(result.units[0]!.vs?.enhancement).toBe('space-marines.assault-brethren.furious-assault-upgrade')
    expect(wargear(file, 'Terminator Squad')).toContain('10x chainfist')
  })

  // A Chaos Lord's allegiance can be Tzeentch, which the Enhancement's name ends with; it is still the Enhancement.
  it('names an official-app Enhancement ending with a god’s name as the Enhancement, not the god', () => {
    const file = `List (2000 points)\n\nChaos Space Marines\nPactbound Zealots (3 Detachment Points)\nPurge the Foe\nStrike Force (2000 points)\n\nCHARACTERS\n\nChaos Lord (110 points)\n  • Warlord\n  • Enhancements: Eye of Tzeentch\n`
    expect(imported(file).unplaced.flatMap((unit) => unit.choices)).toContainEqual({
      name: 'Eye of Tzeentch',
      reason: 'this datasheet cannot take that enhancement',
    })
  })

  // The points check reads an export against prices copied unchanged from its app build; the current rules version's may
  // be amended by a field manual, which no app build prints, so each case states the source its prices are from.
  const byAppBuild = new Map<number | undefined, LoadedCatalogue>()
  const pricedFrom = (file: string, appBuild: number | undefined) =>
    importRosterFile(
      { file },
      remember(byAppBuild, appBuild, () => {
        const { construction } = catalogue.vsRoster!
        const [current, ...rest] = construction.points
        const revision = appBuild === undefined ? 'data build 995, rules site release 1.7' : `data build ${appBuild}`
        const points = [{ ...current!, source: { revision } }, ...rest]
        return { ...catalogue, vsRoster: { ...catalogue.vsRoster!, construction: { ...construction, points } } }
      }),
      undefined,
      rules,
    )

  it('reports a unit that came in at other points than an export from the current app data prints', () => {
    const notes = pricedFrom(appExport('Assault Brethren', terminators(400), rules!.appDataBuild!), rules!.appDataBuild).unplaced
    expect(notes.flatMap((unit) => unit.choices)).toContainEqual({ name: '400 points', reason: 'it came in at 465 points' })
  })

  it("checks a datasheet's copies by their total, whichever copy the print charges the third-copy cost to", () => {
    const bullgryns = (points: number) => `Bullgryn Squad (${points} Points)
  • 1x Bullgryn Bone ’ead
     ◦ 1x Brute Shield
     ◦ 1x Bullgryn maul
  • 5x Bullgryn
     ◦ 5x Brute Shield
     ◦ 5x Bullgryn maul`
    const file = officialApp('Astra Militarum', [230, 200, 200].map(bullgryns).join('\n\n'), rules!.appDataBuild)
    const notes = pricedFrom(file, rules!.appDataBuild).unplaced
    expect(notes.flatMap((unit) => unit.choices.map((choice) => choice.name))).not.toContain('230 points')
  })

  it("leaves the points of an export from older app data to that data's own prices", () => {
    const notes = pricedFrom(appExport('Assault Brethren', terminators(400), rules!.appDataBuild! - 1), rules!.appDataBuild).unplaced
    expect(notes.flatMap((unit) => unit.choices.map((choice) => choice.name))).not.toContain('400 points')
  })

  it("leaves the points of an export from newer app data to that data's own prices", () => {
    const notes = pricedFrom(appExport('Assault Brethren', terminators(400), rules!.appDataBuild! + 1), rules!.appDataBuild).unplaced
    expect(notes.flatMap((unit) => unit.choices.map((choice) => choice.name))).not.toContain('400 points')
  })

  it('leaves the points of an export from the app build a field manual amends unchecked, and says they are older', () => {
    const result = pricedFrom(appExport('Assault Brethren', terminators(400), rules!.appDataBuild!), undefined)
    expect(result.unplaced.flatMap((unit) => unit.choices.map((choice) => choice.name))).not.toContain('400 points')
    expect('olderPoints' in result && result.olderPoints).toMatchObject({ exported: rules!.appDataBuild })
  })

  // The official app prints every model, so the size an export prints is the one it fields.
  const custodes = (unit: string, dataVersion = 972) =>
    `Imported (2,000 Points)\n\nAdeptus Custodes\nLions of the Emperor (3 Detachment Points)\nStrike Force (2,000 Points)\n\nOTHER DATASHEETS\n\n${unit}\n\nExported with App Version: v2.7.1 (146), Data Version: v${dataVersion}`
  const fourWardens = `Custodian Wardens (210 points)
  • 4x Custodian Warden
    • 4x Guardian spear
      1x Vexilla`
  const wardens = custodes(fourWardens)

  it('keeps the four Custodian Wardens an export from older app data prints, for the list check to refuse', () => {
    expect(onServer(wardens).units[0]!.models).toBe(4)
  })

  it('says the Custodian Wardens datasheet no longer fields the four the list prints', () => {
    expect(onServer(wardens).unplaced).toContainEqual({
      unit: 'Custodian Wardens',
      choices: [{ name: '4 models', reason: 'this datasheet fields 2 or 3 models' }],
    })
  })

  it('leaves the points of a size the datasheet no longer fields, which no current price covers', () => {
    const notes = onServer(custodes(fourWardens, rules!.appDataBuild)).unplaced
    expect(notes.flatMap((unit) => unit.choices.map((choice) => choice.name))).not.toContain('210 points')
  })

  it('says the Custodian Guard datasheet fields three when a list prints four', () => {
    const file = custodes(`Custodian Guard (180 points)
  • 4x Custodian Guard
    • 4x Guardian spear`)
    expect(onServer(file).unplaced).toContainEqual({
      unit: 'Custodian Guard',
      choices: [{ name: '4 models', reason: 'this datasheet fields 3 models' }],
    })
  })

  it('imports the one Piranha an export prints without model lines at its 65 points', () => {
    const file = officialApp(
      "T'au Empire",
      `Piranhas (65 Points)
  • 1x Armoured hull
  • 1x Piranha fusion blaster
  • 2x Seeker missile
  • 2x Twin pulse carbine`,
    )
    expect(onServer(file).currentPoints).toBe(65)
  })

  it('arms cyclone Terminators with their default fists, leaving the hammer to the plain Terminator', () => {
    const unit = imported(
      officialApp(
        'Space Marines',
        `Deathwatch Terminator Squad (190 points)
  • 1x Deathwatch Terminator Sergeant
    • 1x Storm Shield
      1x Thunder hammer
  • 4x Deathwatch Terminator
    • 3x Cyclone missile launcher
      3x Power fist
      1x Storm Shield
      3x Storm bolter
      1x Thunder hammer`,
      ),
    ).units[0]!
    // The squad imports as a VS pick: the cyclones go beside the fists, which no option takes away, and only the plain
    // Terminator and the Sergeant swap theirs for the hammer.
    const id = (name: string) => `deathwatch.deathwatch-terminator-squad.${name}`
    expect(unit.vs?.options).toEqual({
      [id('deathwatch-terminator-wargear')]: { [id('cyclone-missile-launcher')]: 3 },
      [id('deathwatch-terminator-power-fist-and-storm-bolter')]: { [id('storm-shield-and-thunder-hammer')]: 1 },
      [id('deathwatch-terminator-sergeant-power-fist-and-storm-bolter')]: { [id('storm-shield-and-thunder-hammer')]: 1 },
    })
  })

  it("arms a Techmarine with the catalogue's one axe-and-servo-arm piece", () => {
    const file = officialApp(
      'Space Marines',
      `Techmarine (55 Points)
  • 1x Forge bolter
  • 1x Grav-pistol
  • 1x Omnissian power axe
  • 1x Servo-arm`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  it('reads Traitor Guardsmen by the kind their group fields', () => {
    const file = officialApp(
      'Chaos Space Marines',
      `Traitor Guardsmen Squad (65 points)
  • 1x Traitor Sergeant
    • 1x Boltgun
      1x Power weapon
  • 9x Traitor Guardsmen
    • 9x Close combat weapon
      1x Cultist grenade launcher
      6x Lasgun
      1x Meltagun
      1x Plasma gun`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  it('gives the character an enhancement the official app prints for a unit whose models it names', () => {
    const file = official(
      'Imperial Agents',
      'Imperialis Fleet',
      `Rogue Trader Entourage (95 points)
  • 1x Rogue Trader
    • 1x Household Pistol
    • 1x Monomolecular Cane-rapier
  • 1x Death Cult Assassin
    • 1x Dartmask
    • 1x Death Cult Power Blade
  • 1x Lectro-Maester
    • 1x Voltaic Pistol
    • 1x Close Combat Weapon
  • 1x Rejuvenant Adept
    • 1x Laspistol
    • 1x Close Combat Weapon
    • 1x Healing Serum
  • Enhancements: Fleetmaster`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  it("reads the power fist a Captain in Gravis Armour's loadout names", () => {
    const file = officialApp(
      'Space Marines',
      `Captain in Gravis Armour (90 Points)
  • 1x Boltstorm gauntlet
  • 1x Power fist
  • 1x Relic blade`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  it("reads a squad's wargear in VS Data's spelling as the model that carries it", () => {
    const result = imported(
      officialApp(
        'Aeldari',
        `Corsair Voidscarred (140 Points)
    • 5x Power sword
    • 10x Close combat weapon
    • 1x Neuro disruptor
    • 1x Mistshield
    • 1x Paired Hekatarii blades
    • 6x Shuriken pistol
    • 1x Channeller Stones
    • 1x Executioner
    • 1x Witch staff
    • 1x Faolchú
    • 1x Wraithcannon
    • 2x Blaster
    • Models: 10`,
      ),
    )
    const [unit] = calculateRosterPrice(
      { catalogueId: result.catalogueId!, detachmentIds: result.detachmentIds, disposition: null, limit: 2000, units: result.units },
      catalogue,
      rules,
    )!.units
    expect(unit!.wargear).toContainEqual({ name: 'Channeller Stones', count: 1 })
  })

  const voidscarred = officialApp(
    'Aeldari',
    [
      'Corsair Voidscarred (140 Points)',
      '  • 1x Voidscarred Felarch',
      '     ◦ 1x Close combat weapon',
      '     ◦ 1x Power sword',
      '     ◦ 1x Shuriken pistol',
      '  • 6x Corsair Voidscarred',
      '     ◦ 1x Blaster',
      '     ◦ 6x Close combat weapon',
      '     ◦ 1x Faolchú',
      '     ◦ 4x Power sword',
      '     ◦ 4x Shuriken pistol',
      '     ◦ 1x Shredder',
      '  • 1x Shade Runner',
      '     ◦ 1x Paired Hekatarii blades',
      '     ◦ 1x Shuriken pistol',
      '  • 1x Soul Weaver',
      '     ◦ 1x Channeller Stones',
      '     ◦ 1x Power sword',
      '     ◦ 1x Shuriken pistol',
      '  • 1x Way Seeker',
      '     ◦ 1x Executioner',
      '     ◦ 1x Shuriken pistol',
      '     ◦ 1x Witch staff',
    ].join('\n'),
  )

  it("reads a Voidscarred squad's close combat weapons as VS Data arms its models", () => {
    expect(vsWargear(voidscarred, 'Corsair Voidscarred')).toContain('7x close-combat-weapon')
  })

  it("reads a Voidscarred squad's Corsair shredder as VS Data's Shredder", () => {
    expect(vsWargear(voidscarred, 'Corsair Voidscarred')).toContain('1x shredder')
  })

  it("reads a Sisters Novitiate Squad's novitiate melee weapons as VS Data's, not the catalogue's novitiate melee weapon", () => {
    const novitiates = official(
      'Adepta Sororitas',
      'Hallowed Martyrs',
      'Sisters Novitiate Squad (90 points)\n  • 1x Novitiate Superior\n    • 1x Bolt pistol\n      1x Boltgun\n      1x Close combat weapon\n  • 9x Sister Novitiate\n    • 9x Autopistol\n      8x Autogun\n      8x Close combat weapon\n      1x Novitiate melee weapons',
    )
    expect(vsWargear(novitiates, 'Sisters Novitiate Squad')).toContain('1x novitiate-melee-weapons')
  })

  // Only the Decimus Kill Team's Astartes shield is VS Data's storm shield (`UNIT_SPELLINGS`): the import places the printed
  // shield through the unit's VS Data names (`appSpellingsOf`) and spells it for VS Data by the unit (`vsSpelledWargear`).
  it("places a Decimus Kill Team's printed storm shield as the Astartes shield VS Data calls a storm shield", () => {
    const decimus = official(
      'Deathwatch',
      'Black Spear Task Force',
      'Decimus Kill Team (110 points)\n  • 1x Kill Team Sergeant\n    • 1x Plasma pistol\n      1x Power weapon\n  • 1x Deathwatch Veteran with Heavy Thunder Hammer and Bolt Pistol\n    • 1x Power weapon\n      1x Storm shield\n  • 1x Deathwatch Veteran with Deathwatch Marksman Bolt Carbine, Special-issue Bolt Pistol and Knives and Fists\n    • 1x Deathwatch marksman bolt carbine\n      1x Knives and fists\n      1x Special-issue bolt pistol\n  • 1x Deathwatch Veteran with Stalker Bolt Rifle, Bolt Pistol and Knives and Fists\n    • 1x Bolt pistol\n      1x Knives and fists\n      1x Stalker bolt rifle\n  • 1x Gravis Veteran\n    • 1x Bolt pistol\n      1x Infernus heavy bolter\n      1x Knives and fists',
    )
    expect({
      mismatches: summary(decimus).mismatches,
      shields: vsWargear(decimus, 'Decimus Kill Team').filter((piece) => piece.endsWith('shield')),
    }).toEqual({ mismatches: [], shields: ['1x storm-shield'] })
  })

  // Either weapon fits either arm the Defiler swaps, and both ways arm it alike.
  it("reads a Defiler's swapped weapons as the first of its alike selections", () => {
    const defiler = officialApp(
      'World Eaters',
      [
        'Defiler (190 Points)',
        '  • 2x Excruciator cannon',
        '  • 1x Electroscourge',
        '  • 1x Hades battle cannon',
        '  • 1x Heavy reaper autocannon',
        '  • 1x Shearing claws',
      ].join('\n'),
    )
    expect(imported(defiler).units[0]!.vs?.options).toEqual({
      'world-eaters.defiler.defiler-heavy-baleflamer': { 'world-eaters.defiler.electroscourge': 1 },
      'world-eaters.defiler.defiler-heavy-missile-launcher': { 'world-eaters.defiler.heavy-reaper-autocannon': 1 },
    })
  })

  // The icon may go on the Champion or a Khorne Berzerker, and the list says neither: the reviewed guess places it.
  it('guesses a Khorne Berzerker carries the icon the list prints on no model', () => {
    const berzerkers = officialApp(
      'World Eaters',
      [
        'Khorne Berzerkers (180 Points)',
        '  • 1x Icon of Khorne',
        '  • 1x Khorne Berzerker Champion',
        '     ◦ 1x Bolt pistol',
        '     ◦ 1x Chainblade',
        '  • 9x Khorne Berzerker',
        '     ◦ 9x Bolt pistol',
        '     ◦ 9x Chainblade',
      ].join('\n'),
    )
    const unit = 'world-eaters.khorne-berzerkers'
    expect(imported(berzerkers).units[0]!.vs?.carrierGuessed).toEqual({ item: `${unit}.icon-of-khorne`, kind: `${unit}.khorne-berzerker` })
  })

  it("reads an official-app Termagant squad's spinefists at the size the list prints", () => {
    const result = imported(
      officialApp(
        'Tyranids',
        `Termagants (55 Points)
    • 10x Termagant
    • 10x Chitinous claws and teeth
    • 1x Strangleweb
    • 9x Termagant spinefists`,
      ),
    )
    const [unit] = calculateRosterPrice(
      { catalogueId: result.catalogueId!, detachmentIds: result.detachmentIds, disposition: null, limit: 2000, units: result.units },
      catalogue,
      rules,
    )!.units
    expect({ models: unit!.size.models, points: unit!.points }).toEqual({ models: 10, points: 55 })
  })

  it('reads a Grey Knights Ancient as the model carrying the banner', () => {
    const file = officialApp(
      'Grey Knights',
      `Brotherhood Terminator Squad (150 Points)
  • 1x Justicar
     ◦ 1x Nemesis force weapon
     ◦ 1x Storm bolter
  • 2x Terminator
     ◦ 1x Apothecary's Narthecium
     ◦ 2x Nemesis force weapon
     ◦ 1x Storm bolter
  • 1x Ancient
     ◦ 1x Ancient's Banner
     ◦ 1x Nemesis force weapon
     ◦ 1x Storm bolter

Paladin Squad (230 Points)
  • 1x Paragon
     ◦ 1x Nemesis force weapon
     ◦ 1x Storm bolter
  • 1x Paladin Ancient
     ◦ 1x Ancient's Banner
     ◦ 1x Incinerator
     ◦ 1x Nemesis force weapon
  • 3x Paladin
     ◦ 1x Apothecary's Narthecium
     ◦ 2x Incinerator
     ◦ 3x Nemesis force weapon`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  const newRecruit = (faction: string, units: string) => `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: ${faction}
+ TOTAL ARMY POINTS: 2000pts
+++++++++++++++++++++++++++++++++++++++++++++++

${units}

Created with newrecruit.eu v36.47`

  it('gives a Plague Champion the plasma gun his squad has no body left for', () => {
    const file = newRecruit(
      'Chaos - Death Guard',
      `5x Plague Marines (90 pts)
• 4x Plague Marine
    1 with Plague knives, Plague spewer
    1 with Blight launcher, Plague knives
    1 with Heavy plague weapon, Plague knives
    1 with Plague knives, Plasma gun
• 1x Plague Champion: Plasma gun, Plague knives`,
    )
    expect(wargear(file, 'Plague Marines')).toEqual(expect.arrayContaining(['1x heavy plague weapon', '2x plasma gun']))
  })

  it('places the reported Crisis Battlesuit drones New Recruit lists by model', () => {
    const file = newRecruit(
      "Xenos - T'au Empire",
      `3x Crisis Fireknife Battlesuits (130 pts)
• 2x Crisis Fireknife Shas'ui
    1 with Gun Drone, Shield Drone, Battlesuit fists, 2x Missile pod
    1 with Marker Drone, Shield Drone, Battlesuit fists, 2x Missile pod
• 1x Crisis Fireknife Shas'vre: Gun Drone, Shield Drone, 2x Missile pod, Battlesuit fists

3x Crisis Starscythe Battlesuits (130 pts)
• 2x Crisis Starscythe Shas'ui
    2 with Gun Drone, Shield Drone, 2x Burst cannon, Battlesuit fists
• 1x Crisis Starscythe Shas'vre: Gun Drone, Marker Drone, 2x Burst cannon, Battlesuit fists`,
    )
    expect(imported(file).unplaced).toEqual([])
  })

  it('fields every drone a Crisis squad lists without saying who carries it', () => {
    const file = newRecruit(
      "Xenos - T'au Empire",
      `3x Crisis Starscythe Battlesuits (130 pts)
• 2x Crisis Starscythe Shas'ui
    2 with Gun Drone, Shield Drone, 2x Burst cannon, Battlesuit fists
• 1x Crisis Starscythe Shas'vre: Gun Drone, Marker Drone, 2x Burst cannon, Battlesuit fists`,
    )
    expect(wargear(file, 'Crisis Starscythe Battlesuits')).toEqual(
      expect.arrayContaining(['3x gun drone', '2x shield drone', '1x marker drone']),
    )
  })

  it('fields a Shield Drone for each model of a Crisis squad that lists them', () => {
    const file = newRecruit(
      "Xenos - T'au Empire",
      `3x Crisis Sunforge Battlesuits (125 pts)
• 1x Crisis Sunforge Shas’vre: Marker Drone, Shield Drone, 2x Fusion blaster, Battlesuit fists
• 2x Crisis Sunforge Shas’ui: 2 with Gun Drone, Shield Drone, Battlesuit fists, 2x Fusion blaster`,
    )
    expect(onServer(file).unplaced).toEqual([])
    expect(wargear(file, 'Crisis Sunforge Battlesuits')).toContain('3x shield drone')
  })

  // Models lists name otherwise than VS Data does, each from a different builder's habit.
  it.each<[string, string, string, number, string[]]>([
    [
      'by their loadout',
      officialApp(
        'Grey Knights',
        `Paladin Squad (225 Points)
  • 1x Paragon
    ◦ 1x Nemesis force weapon
    ◦ 1x Storm bolter
  • 1x Paladin with Heavy Weapon
    ◦ 1x Nemesis force weapon
    ◦ 1x Psycannon
  • 1x Paladin with Narthecium
    ◦ 1x Apothecary's narthecium
    ◦ 1x Nemesis force weapon
  • 1x Paladin
    ◦ 1x Nemesis force weapon
    ◦ 1x Storm bolter
  • 1x Paladin with Ancient's Banner
    ◦ 1x Ancient's Banner
    ◦ 1x Nemesis force weapon
    ◦ 1x Storm bolter`,
      ),
      'Paladin Squad',
      5,
      ['5x nemesis force weapon', '3x storm bolter', '1x ancient’s banner', '1x psycannon'],
    ],
    [
      'by a loadout VS Data does not spell, beside the wargear it holds',
      newRecruit(
        'Imperium - Adepta Sororitas',
        `5x Seraphim Squad (75 pts)
• 1x Seraphim Superior: Close combat weapon, 2x Bolt pistol
• 3x Seraphim: 3 with 2x Bolt pistol, Close combat weapon
• 1x Seraphim with Special Weapons: Close combat weapon, 2x Ministorum hand flamer`,
      ),
      'Seraphim Squad',
      5,
      ['8x bolt pistol', '2x ministorum hand flamer'],
    ],
    [
      'in fewer words',
      newRecruit(
        'Imperium - Grey Knights',
        `5x Interceptor Squad (135 pts)
• 1x Justicar: Nemesis force weapon, Storm bolter
• 4x Interceptor: 4 with Nemesis force weapon, Storm bolter`,
      ),
      'Interceptor Squad',
      5,
      ['5x storm bolter'],
    ],
    [
      'leaving out the one that changed nothing',
      newRecruit(
        'Imperium - Grey Knights',
        `5x Interceptor Squad (135 pts)
• 4x Interceptor: 4 with Nemesis force weapon, Storm bolter`,
      ),
      'Interceptor Squad',
      5,
      ['5x storm bolter'],
    ],
    [
      'in an Ork plural',
      newRecruit(
        'Xenos - Orks',
        `5x Flash Gitz (80 pts)
• 1x Kaptin: Choppa, Snazzgun
• 4x Flash Gitz: 4 with Choppa, Snazzgun`,
      ),
      'Flash Gitz',
      5,
      ['5x snazzgun'],
    ],
    [
      "beneath another model's line",
      officialApp(
        'Astra Militarum',
        `Militarum Tempestus Command Squad (85 Points)
  • 4x Tempestus Scion
    ◦ 4x Close combat weapon
    ◦ 3x Hot-shot lasgun
    ◦ 1x Plasma gun
    ◦ 1x Tempestor Prime
    ◦ 1x Bolt pistol
    ◦ 1x Tempestus dagger`,
      ),
      'Militarum Tempestus Command Squad',
      5,
      ['1x tempestus dagger', '3x hot-shot lasgun', '1x plasma gun'],
    ],
  ])('reads a squad whose list names its models %s', (_shape, file, unit, models, held) => {
    const result = onServer(file)
    expect(result.unplaced).toEqual([])
    expect(result.units[0]?.models).toBe(models)
    expect(wargear(file, unit)).toEqual(expect.arrayContaining(held))
  })

  // Wargear lists print otherwise than VS Data names it, each from a different builder's habit.
  it.each<[string, string, string, string[]]>([
    [
      'in another language',
      officialApp(
        'Blood Angels',
        `Predator Baal (145 Points)
  • 1x Bólter tormenta
  • 1x Cañón tormenta de llamas Baal
  • 2x Lanzallamas pesado
  • 1x Misil cazador-asesino
  • 1x Orugas blindadas`,
      ),
      'Baal Predator',
      ['1x storm bolter', '1x baal flamestorm cannon', '2x heavy flamer', '1x hunter-killer missile'],
    ],
    [
      'with its count in words',
      newRecruit(
        'Chaos - Death Guard',
        '1x Defiler (170 pts): Two excruciator cannons, Hades battle cannon, Hades lascannon, Electroscourge',
      ),
      'Defiler',
      ['2x excruciator cannon', '1x hades lascannon', '1x electroscourge'],
    ],
    [
      'once joined and once apart',
      `Knights - Imperial Knights - Take and Hold - Freeblade Company (445 Points)

Knight Castellan: 2 shieldbreaker missile launchers and twin siegebreaker cannon, 2x Shieldbreaker missile launcher, Twin siegebreaker cannon, Plasma decimator, Titanic feet, 2x Twin meltagun, Volcano lance (445 pts)`,
      'Knight Castellan',
      ['2x shieldbreaker missile launcher', '1x twin siegebreaker cannon'],
    ],
    [
      'for a squad whose size only the wargear says',
      officialApp(
        'Adepta Sororitas',
        `Repentia Squad (100 Points)
  • 1x Bolt pistol
  • 1x Neural whips
  • 6x Penitent eviscerator`,
      ),
      'Repentia Squad',
      ['6x penitent eviscerator', '1x neural whips'],
    ],
    [
      'as one name for every melee weapon',
      newRecruit('Xenos - Drukhari', '1x Lady Malys (100 pts): Melee Weapons'),
      'Lady Malys',
      ['1x lady’s blade', '1x razor fan'],
    ],
    [
      'which every model is named for',
      newRecruit(
        'Imperium - Adeptus Astartes - Space Wolves',
        `5x Wulfen with Storm Shields (125 pts)
• 5x Wulfen: 5 with Storm shield, Thunder Hammer, Stormfrag auto-launcher`,
      ),
      'Wulfen with Storm Shields',
      ['5x thunder hammer', '5x stormfrag auto-launcher'],
    ],
    [
      'in fewer words',
      newRecruit(
        'Chaos - Chaos Knights',
        '1x Knight Despoiler (380 pts): Battle cannon and heavy stubber, Reaper chainsword, Daemonbreath meltagun, Titanic feet',
      ),
      'Knight Despoiler',
      ['1x despoiler battle cannon', '1x diabolus heavy stubber', '1x reaper chainsword', '1x daemonbreath meltagun'],
    ],
    [
      'with an ampersand for "and"',
      newRecruit('Xenos - Drukhari', '1x Raider (80 pts): Bladevanes & chainsnares, Disintegrator cannon'),
      'Raider',
      ['1x bladevanes and chainsnares', '1x disintegrator cannon'],
    ],
    [
      'in brackets after what it replaces',
      newRecruit(
        'Xenos - Orks',
        `10x Boyz (80 pts)
• 1x Boss Nob: Kustom Choppa and Kombi-skorcha (Kustom Shoota, Power Klaw)
• 9x Boy: 9 with Choppa, Shoota`,
      ),
      'Boyz',
      ['1x kustom shoota', '1x power klaw'],
    ],
    [
      'as the models carrying it',
      newRecruit(
        'Chaos - Chaos Space Marines',
        `5x Chaos Terminator Squad (180 pts)
• 1x Terminator Champion: Accursed weapon, Combi-bolter
• 2x Power fist and combi-bolter: 2 with Power fist, Combi-bolter
• 1x Chainfist and combi-bolter: Chainfist, Combi-bolter
• 1x Heavy weapon: Accursed weapon, Reaper autocannon`,
      ),
      'Chaos Terminator Squad',
      ['2x accursed weapon', '4x combi-bolter', '1x chainfist', '2x power fist', '1x reaper autocannon'],
    ],
    [
      'without the close combat weapon every model has',
      newRecruit(
        'Xenos - Genestealer Cults',
        `10x Neophyte Hybrids (65 pts)
• 9x Neophyte Hybrid
    8 with Hybrid firearm
    1 with Mining laser
• 1x Neophyte Leader: Autopistol, anointed pistol and power weapon`,
      ),
      'Neophyte Hybrids',
      ['8x hybrid firearm', '1x mining laser', '1x anointed pistol', '1x power weapon'],
    ],
  ])('reads wargear a list prints %s', (_shape, file, unit, held) => {
    const result = translated(file)
    expect(result.unplaced).toEqual([])
    const [read] = calculateRosterPrice(
      { catalogueId: result.catalogueId!, detachmentIds: result.detachmentIds, disposition: null, limit: 2000, units: result.units },
      catalogue,
      rules,
    )!.units
    expect(read!.name.replace(/\u2011/g, '-')).toBe(unit)
    expect(read!.wargear.map((piece) => `${piece.count}x ${piece.name.toLowerCase()}`)).toEqual(expect.arrayContaining(held))
  })

  it('counts the Champion among ten models a list calls by the troopers’ name', () => {
    const file = officialApp('Chaos Space Marines', 'Possessed (240 Points)\n  • 10x Possessed\n    ◦ 10x Hideous mutations')
    expect(onServer(file).units[0]?.vs?.models).toEqual({
      'chaos-space-marines.possessed.possessed': 9,
      'chaos-space-marines.possessed.possessed-champion': 1,
    })
  })

  const chosen = (pistols: string) =>
    officialApp(
      'Chaos Space Marines',
      `Chosen (250 Points)
  • 1x Chosen Champion
    ◦ 1x Accursed weapon
    ◦ 1x Bolt pistol
    ◦ 1x Combi-weapon
  • 9x Chosen
    ◦ 5x Accursed weapon
    ${pistols}
    ◦ 4x Boltgun
    ◦ 1x Chaos Icon
    ◦ 3x Combi-weapon
    ◦ 2x Paired accursed weapons
    ◦ 2x Power fist`,
    )

  it('arms ten Chosen in many loadouts, each kind of model with what the list prints beneath it', () => {
    const file = chosen('◦ 7x Bolt pistol\n    ◦ 2x Plasma pistol')
    expect(onServer(file).unplaced).toEqual([])
    expect(wargear(file, 'Chosen')).toEqual(
      expect.arrayContaining(['4x combi-weapon', '2x paired accursed weapons', '2x plasma pistol', '2x power fist', '1x chaos icon']),
    )
  })

  // More plasma pistols than the squad may take: it comes in for the list check to refuse, never as a squad it may take.
  it('notes ten Chosen whose loadout the current rules refuse, as printed', () => {
    const file = chosen('◦ 4x Bolt pistol\n    ◦ 5x Plasma pistol')
    expect(onServer(file).unplaced).toEqual([
      {
        unit: 'Chosen',
        choices: [
          { name: 'Loadout', reason: 'the current rules refuse it as read; it came in as the list prints it, to check in the builder' },
        ],
      },
    ])
    expect(wargear(file, 'Chosen')).toContain('5x plasma pistol')
  })

  it('gives a unit an upgrade VS Data added after the catalogue IDs were frozen', () => {
    const result = translated(
      official(
        'Tyranids',
        'Crusher Stampede',
        `Carnifexes (105 points)
  • 1x Carnifex
    • 1x Carnifex crushing claws
      1x Chitinous claws and teeth
      1x Heavy venom cannon
  • Enhancement: Enhanced Senses (Upgrade)`,
      ),
    )
    expect(result.unplaced).toEqual([])
    expect(result.units[0]?.vs?.enhancement).toBe('tyranids.crusher-stampede.enhanced-senses')
  })

  it('says which lines it left out where a list prints them in a script no name is known in', () => {
    const file = newRecruit('Xenos - Drukhari', '1x Lady Malys (100 pts): Melee Weapons, 未知武器')
    expect(translated(file).unplaced.flatMap((unit) => unit.choices.map((choice) => choice.name))).toEqual(['未知武器'])
  })

  // Two heavy weapons need ten Terminators, but the points are five's, so it is five for the list check to refuse.
  it('keeps the size a list’s points give a squad whose loadout the current rules refuse', () => {
    const file = officialApp(
      'Chaos Space Marines',
      `Chaos Terminator Squad (185 Points)
  • 5x Accursed weapon
  • 3x Combi-bolter
  • 2x Reaper autocannon`,
    )
    const result = translated(file)
    expect(result.units[0]?.models).toBe(5)
    expect(result.unplaced.flatMap((unit) => unit.choices.map((choice) => choice.name))).toEqual(['Loadout'])
  })

  // The server reads one text for every user on one thread, so no line may make a name's patterns backtrack.
  it.each([
    ['brackets', `with ${'('.repeat(1900)}`],
    ['spaces', `a${' '.repeat(1900)}b`],
  ])('reads lines of nothing but %s without stalling', (_shape, name) => {
    const lines = Array.from({ length: 20 }, () => `  • 1x ${name}`)
    const started = performance.now()
    imported(officialApp('Chaos Space Marines', ['Possessed (240 Points)', ...lines].join('\n')))
    expect(performance.now() - started).toBeLessThan(3000)
  })

  it('asks for a squad again whose list names a loadout it never says', () => {
    const file = newRecruit(
      'Imperium - Adepta Sororitas',
      `5x Seraphim Squad (75 pts)
• 1x Seraphim Superior
• 2x Seraphim
• 2x Seraphim with Special Weapons`,
    )
    expect(onServer(file).unplaced).toEqual([
      { unit: 'Seraphim Squad', choices: [{ name: 'Seraphim Squad', reason: 'its loadout could not be read, so add it again' }] },
    ])
  })

  it('gives each Harlequin Player only their own weapons', () => {
    const file = newRecruit(
      'Xenos - Aeldari',
      `5x Troupe (85 pts)
• 1x Lead Player: Power sword, Fusion Pistol
• 1x Player with Harlequin's Special Weapon: Harlequin's Special Weapon, Shuriken Pistol
• 2x Player with Neuro Disruptor: 2 with Neuro Disruptor, Harlequin's Special Weapon
• 1x Player with Fusion Pistol: Fusion Pistol, Harlequin's Special Weapon`,
    )
    expect(wargear(file, 'Troupe')).toContain('2x neuro disruptor')
  })

  it('arms Harlequin Players the official app lists together', () => {
    const file = officialApp(
      'Aeldari',
      `Troupe (85 Points)
  • 1x Lead Player
     ◦ 1x Flip Belt
     ◦ 1x Fusion pistol
     ◦ 1x Power sword
  • 4x Player
     ◦ 4x Flip Belt
     ◦ 1x Fusion pistol
     ◦ 4x Harlequin's special weapon
     ◦ 2x Neuro disruptor
     ◦ 1x Shuriken pistol`,
    )
    expect(wargear(file, 'Troupe')).toContain('2x neuro disruptor')
  })

  it('keeps the Servitors whose multi-meltas fill an Inquisitorial Agents squad', () => {
    const file = newRecruit(
      'Imperium - Agents of the Imperium',
      `12x Inquisitorial Agents (100 pts):
 2x Tome-skull
• 10x Agent
    4 with Agent firearm, Agent melee weapon
    2 with Agent firearm, Agent melee weapon, Eviscerator
    2 with Agent firearm, Agent melee weapon, Mystic stave
    2 with Agent firearm, Agent melee weapon, Plasma pistol
• 2x Servitor: 2 with Agent melee weapon, Multi-melta`,
    )
    expect(wargear(file, 'Inquisitorial Agents')).toContain('2x multi-melta')
  })

  // 40k.app prints a squad's loadouts on one line, leaving the heavy weapon Terminators' fists to their default.
  it('keeps the default fists of heavy weapon Terminators a 40k.app line does not name', () => {
    const file = `Terminators
Ultramarines · Deathwatch Support
2000/2000 pts

Ultramarines [200 pts]

OTHER DATASHEETS [200 pts]
  Deathwatch Terminator Squad [200 pts] (5 models)
    Power Fist + Storm Bolter / Storm Shield + Thunder Hammer / 3× Plasma Cannon

Exported from 40k.app, view the full list here:`
    expect(wargear(file, 'Deathwatch Terminator Squad')).toContain('4x power fist')
  })

  // Only the card's composition names the leaders, and only another faction's card names the detachment.
  it('reads the models, wargear and detachments a French export names as the cards print them', () => {
    const file = `Loups (585 Points)

Space Marines
Space Wolves
Force d’Assaut Terminator et Saga du Loup Suprême (3 Points de Détachement)
Force de Frappe (2 000 Points)

AUTRES FICHES TECHNIQUES

Cavalerie sur Loup Tonnerre (115 Points)
  • 1x Chef de Meute de Cavalerie sur Loups Tonnerre
     ◦ 1x Arme de Garde Loup
     ◦ 1x Griffes et Crocs
     ◦ 1x Pistolet Bolter
  • 2x Cavalerie sur Loup Tonnerre
     ◦ 2x Arme de Garde Loup
     ◦ 2x Griffes et Crocs
     ◦ 2x Pistolet Bolter

Preneurs de Têtes Gardes Loups (85 Points)
  • 3x Preneur de Têtes Garde Loup
     ◦ 3x Paire d'Armes Énergétiques de Maître
     ◦ 3x Pistolet Bolter Lourd

Terminators Gardes Loups (385 Points)
  • 1x Chef de Meute Terminator Garde Loup
     ◦ 1x Arme Énergétique de Maître
     ◦ 1x Bolter Tempête
  • 9x Terminator Garde Loup
     ◦ 9x Arme Énergétique de Maître
     ◦ 9x Bolter Tempête

Exported with App Version: v2.8.1 (1), Data Version: v995`
    const result = translated(file)
    expect([...result.unknown, ...result.unplaced]).toEqual([])
    // Each squad prints what its models start with, so none may come in with a loadout chosen for it.
    expect(result.units.map((unit) => [unit.models, unit.vs?.options])).toEqual([
      [3, {}],
      [3, {}],
      [10, {}],
    ])
    expect(result.detachmentIds).toHaveLength(2)
    expect([result.currentPoints, result.reportedPoints]).toEqual([585, 585])
  })

  it.each([
    ["an export from an older field manual's app data", whiteScarsOfficialFlattened, { exported: 972, current: 1008 }],
    ['an export from an earlier build of the same field manual', custodesOfficial, { exported: 981, current: 1008 }],
    ['an export from the build before the one the rules come from', necronsOfficial, { exported: 995, current: 1008 }],
  ])('compares %s with the data the rules come from', (_case, file, olderData) => {
    const result = imported(file)
    expect('olderData' in result ? result.olderData : undefined).toEqual(olderData)
  })

  // A second read over the unit as first picked must not keep the first read's loadouts as defaults beside its own.
  it('fields Storm Guardians whose special weapons several loadouts share', () => {
    const held = wargear(
      `Guardians (100 points)

Aeldari
Warhost (1 Detachment Points)
Purge the Foe
Strike Force (2000 points)

OTHER DATASHEETS

Storm Guardians (100 points)
• 10x Storm Guardian
• 8x Close combat weapon
2x Flamer
2x Fusion gun
2x Power sword
6x Shuriken pistol
• 1x Serpent’s Scale Platform
• 1x Close combat weapon
1x Serpent shield

Exported with App Version: v2.8.1 (149), Data Version: v995`,
      'Storm Guardians',
    )
    expect(held.toSorted()).toEqual([
      '1x serpent shield',
      '2x flamer',
      '2x fusion gun',
      '2x power sword',
      '6x shuriken pistol',
      '9x close combat weapon',
    ])
  })

  it('reads an option named with a comma that ListForge short text lists among the items, as "1 mauler chainblade, 7 chainblades"', () => {
    expect(
      summary(`Pack - World Eaters - Take and Hold - Berzerker Warband (130 Points)

Jakhals: Jakhal Pack Leader, Dishonoured w/ skullsmasher and mangler, 1 mauler chainblade, 7 chainblades, Icon of Khorne (130 pts)`)
        .mismatches,
    ).toEqual([])
  })

  it('reads an option whose name ends in brackets that ListForge short text gives a counted model, as "4x Drakolithe (Once per battle, per token)"', () => {
    expect(
      summary(`Knights - Aeldari - Take and Hold - Warhost (250 Points)

Clanblade: Moonblades, Drakesteed Fangs and Talons, Solar Carbine + Dragon Knights: Dragon Knight Leader, 4x Drakolithe (Once per battle, per token), 5x Dragon Knight (250 pts)`)
        .mismatches,
    ).toEqual([])
  })

  it('reads the one option a counted model carries in brackets with an ampersand, as "4x Sicarian Ruststalker (Transonic razor & chordclaw)"', () => {
    expect(
      summary(`Stalkers - Adeptus Mechanicus - Take and Hold - Haloscreed Battle Clade (75 Points)

Sicarian Ruststalkers: Sicarian Ruststalker Princeps (Transonic blades & chordclaw), 4x Sicarian Ruststalker (Transonic razor & chordclaw) (75 pts)`)
        .mismatches,
    ).toEqual([])
  })

  it('keeps apart wargear the datasheet also offers joined as one option, as a Terminator\'s "Combi-bolter" and "Power fist"', () => {
    expect(
      summary(`Terminators (195 points)

World Eaters
Berzerker Warband and Butchers of Khorne (3 Detachment Points)
Purge the Foe
Strike Force (2000 points)

OTHER DATASHEETS

Chaos Terminators (195 points)
• Enhancement: Gore-stained Veterans (Upgrade)
• 1x World Eaters Terminator Champion
• 1x Accursed weapon
1x Combi-bolter
• 4x World Eaters Terminator
• 1x Chainfist
3x Combi-bolter
3x Power fist
1x Reaper autocannon

Exported with App Version: v2.8.1 (149), Data Version: v995`).points,
    ).toBe('195 for 195')
  })

  it('reads a sergeant the official app names after his squadmates, as a "Purgator Justicar"', () => {
    expect(
      summary(`Purgators (115 Points)

Grey Knights
Warpbane Task Force (1 Detachment Points)
Purge the Foe
Strike Force (2,000 Points)

OTHER DATASHEETS

Purgation Squad (115 Points)
• 1x Purgator Justicar
◦ 1x Nemesis force weapon
◦ 1x Storm Bolter
• 4x Purgator
◦ 4x Close Combat Weapon
◦ 4x Incinerator

Exported with App Version: v2.8.0 (2), Data Version: v981`).mismatches,
    ).toEqual([])
  })

  it('imports the reported official-app Custodes roster without mismatches', () => {
    expect(summary(custodesOfficial)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Adeptus Custodes',
      detachments: 3,
      units: '10 of 10',
      attached: 2,
      mismatches: [],
      points: '2000 for 2000',
    })
  })

  it('matches a squad that older official-app data names by its models', () => {
    expect(summary(custodesOfficial.replaceAll('Witchseeker Squad (', 'Witchseekers ('))).toMatchObject({
      units: '10 of 10',
      mismatches: [],
    })
  })

  it.each([
    ['the reported Custodes', custodesFortyKApp, 'Imperium - Adeptus Custodes', 2, '4 of 4', 1, '935 for 980'],
    ['Space Wolves with allies', spaceWolvesFortyKApp, 'Imperium - Adeptus Astartes - Space Wolves', 3, '12 of 12', 2, '2580 for 2565'],
    ['grouped Space Wolves', spaceWolvesFortyKAppGrouped, 'Imperium - Adeptus Astartes - Space Wolves', 3, '12 of 12', 2, '2580 for 2565'],
    [
      'Space Marines as Markdown',
      spaceMarinesFortyKAppMarkdown,
      'Imperium - Adeptus Astartes - Space Marines',
      1,
      '10 of 10',
      0,
      '3020 for 3020',
    ],
  ])('imports 40k.app text of %s without mismatches', (_, file, faction, detachments, units, attached, points) => {
    expect(summary(file)).toEqual({ format: '40k-app', faction, detachments, units, attached, mismatches: [], points })
  })

  // The Breachers print loadouts the current rules refuse, and the Sisters eleven guns between ten models.
  it('imports 40k.app text of Agents of the Imperium, noting the loadouts the current rules refuse', () => {
    const { mismatches, ...rest } = summary(agentsFortyKApp)
    expect(mismatches.map((mismatch) => ('unit' in mismatch ? mismatch.unit : mismatch.name))).toEqual([
      'Imperial Navy Breachers (entry 4)',
      'Imperial Navy Breachers (entry 5)',
      'Sisters of Battle Squad',
    ])
    expect(rest).toEqual({
      format: '40k-app',
      faction: 'Imperium - Agents of the Imperium',
      detachments: 1,
      units: '11 of 11',
      attached: 2,
      points: '3125 for 3155',
    })
  })

  it("keeps a 40k.app unit's note as its private note", () => {
    expect(imported(spaceMarinesFortyKAppMarkdown).units.flatMap((unit) => unit.note ?? [])).toEqual(['Move block, then charge'])
  })

  // Units from lists built on 40k.app on 1 November 2026, each naming a piece the catalogue spells, combines or files differently.
  const fortyKAppUnit = (army: string, unit: string) => `Units\n${army}\nMission: Purge the Foe\n0/2000 pts\n\nUNITS [0 pts]\n${unit}`
  it.each([
    [
      'combined loadouts',
      'Adeptus Mechanicus · Cohort Acquisitus',
      'Kataphron Breachers [290 pts] (6 models)\n  6× Heavy arc rifle / 6× Hydraulic claw',
    ],
    [
      'one model with two heavy weapons',
      'Asuryani · Windrider Host',
      'War Walkers A [80 pts]\n  War Walker feet / Scatter laser / Shuriken cannon\nWar Walkers B [80 pts]\n  War Walker feet / 2× Scatter laser',
    ],
    [
      'a weapon the model itself holds',
      'Asuryani · Windrider Host',
      'Hemlock Wraithfighter [155 pts]\n  2× Heavy D-scythe + Wraithbone hull',
    ],
    [
      'an ability listed as wargear',
      'Dark Angels · Wrath of the Rock',
      "Azrael [150 pts]\n  Lion's Wrath + The Lion Helm + The Sword of Secrets",
    ],
    ['hyphens', 'Imperial Fists · Gravis Linebreaker Force', 'Tor Garadon [90 pts]\n  Artificer Grav-gun + Hand of Defiance'],
    [
      '"and" for "&"',
      'Adeptus Mechanicus · Cohort Acquisitus',
      'Serberys Raiders [75 pts] (3 models)\n  Cavalry sabre and clawed limbs + Mechanicus pistol + Galvanic carbine / 2× Galvanic carbine + Cavalry sabre and clawed limbs',
    ],
    [
      'weapons an option prints',
      'Necrons · Annihilation Legion',
      'Triarch Praetorians [160 pts] (10 models)\n  10× Particle caster + Voidblade',
    ],
    [
      'a weapon without its unit in its name',
      'Adeptus Astartes · Gauntlet Task Force',
      'Gladiator Lancer [160 pts]\n  Armoured Hull + Defensive Array + Laser Destroyer',
    ],
    [
      'a datasheet named after its faction',
      'World Eaters · Berzerker Warband',
      'Chaos Warhound Titan [1100 pts]\n  Warhound feet / 2× Warhound vulcan mega-bolter',
    ],
    [
      'an enhancement the field manual spells differently',
      'Genestealer Cults · Biosanctic Broodsurge',
      'Patriarch [105 pts]\n  Enhancement: Biomorph Adaptation (+25 pts)\n  Patriarch’s claws',
    ],
    [
      'an enhancement the catalogue spells "TL-409"',
      'Adeptus Mechanicus · Lords of the Forge',
      'Technoarcheologist [75 pts]\n  Enhancement: TL-4ø9 (+30 pts)\n  Mechanicus pistol + Servo-arc claw',
    ],
    [
      'an enhancement the catalogue calls "Sublime Presence"',
      'Emperor’s Children · Rapid Evisceration',
      'Lord Exultant [120 pts]\n  Enhancement: Sublime Prescience (+25 pts)\n  Master-crafted power sword / Plasma pistol / Bolt Pistol + Close combat weapon',
    ],
    ['default gear only its datacard names', 'Asuryani · Windrider Host', 'Solitaire [105 pts]\n  Flip Belt + Solitaire weapons'],
    [
      'a qualifier in brackets',
      'Orks · War Horde',
      'Tankbustas [160 pts] (6 models)\n  Rokkit Pistol + Smash Hammer / 5× Gitstikka + Busta Rokkit Launcha / Choppa / Pulsa Rokkit (Once per battle, per unit)',
    ],
    [
      'a retinue it prints no count for',
      'Adepta Sororitas · Sacred Champions',
      'Canis Rex [415 pts]\n  Questoris multi-laser + Freedom’s Hand + Las-impulsor',
    ],
  ])('places 40k.app wargear given %s', (_, army, unit) => {
    expect(summary(fortyKAppUnit(army, unit)).mismatches).toEqual([])
  })

  it('reads a 40k.app detachment spelled with a space', () => {
    const file = fortyKAppUnit(
      'Adeptus Mechanicus · Haloscreed Battle Clade',
      'Kataphron Breachers [290 pts] (6 models)\n  6× Heavy arc rifle / 6× Hydraulic claw',
    )
    expect(summary(file)).toMatchObject({ detachments: 1, mismatches: [] })
  })

  it('keeps a note 40k.app prints where hidden default gear would be', () => {
    const file = fortyKAppUnit(
      'Adeptus Mechanicus · Lords of the Forge',
      'Technoarcheologist [75 pts]\n  Enhancement: TL-4ø9 (+30 pts)\n  Kill priority: anything with a lascannon',
    )
    expect(imported(file)).toMatchObject({ unplaced: [], units: [{ note: 'Kill priority: anything with a lascannon' }] })
  })

  // VS Data files Lascannons under other Space Marines datasheets, so the line names wargear this datasheet lacks, not a note.
  it('names a lone 40k.app line that names wargear the datasheet does not offer', () => {
    const file = fortyKAppUnit('Adeptus Astartes · Gladius Task Force', 'Intercessors [80 pts] (5 models)\n  Lascannon')
    expect(summary(file).mismatches).toEqual([
      { unit: 'Intercessors', choices: [{ name: 'Lascannon', reason: 'this datasheet does not offer it' }] },
    ])
  })

  it('reads a 40k.app unit without a model count as one model', () => {
    const file = fortyKAppUnit('Asuryani · Windrider Host', 'War Walkers [80 pts]\n  War Walker feet / 2× Scatter laser')
    expect(imported(file).units.map((unit) => unit.models)).toEqual([1])
  })

  // The official app writes "Chainsword" where the catalogue writes "Astartes Chainsword".
  it('imports the reported official-app Blood Angels roster without mismatches', () => {
    expect(summary(bloodAngelsOfficial)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Adeptus Astartes - Blood Angels',
      detachments: 3,
      units: '12 of 12',
      attached: 3,
      mismatches: [],
      points: '1965 for 2000',
    })
  })

  it('arms the Wolf Guard Pack Leader with the Relic Greataxe the catalogue spells Relic Great Axe', () => {
    expect(vsWargear(spaceWolvesOfficial, 'Wolf Guard Terminators')).toContain('1x relic-greataxe')
  })

  it('reads an Eradicator listed with a multi-melta as the Eradicator with Multi-melta', () => {
    expect(wargear(spaceWolvesOfficial, 'Eradicator Squad with Melta Rifles')).toContain('1x multi-melta')
  })

  it('counts the Thunderwolf Cavalry Pack Leader among its models', () => {
    expect(imported(spaceWolvesOfficial).units.at(-1)?.models).toBe(6)
  })

  it('imports official-app Necrons with every leader and support attachment', () => {
    expect(summary(necronsOfficial)).toEqual({
      format: 'roster-file',
      faction: 'Xenos - Necrons',
      detachments: 1,
      units: '7 of 7',
      attached: 3,
      mismatches: [],
      points: '990 for 1000',
    })
  })

  it('imports the reported official-app Salamanders roster with both detachments and all attachments', () => {
    expect(summary(salamandersOfficial)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Adeptus Astartes - Salamanders',
      detachments: 2,
      units: '12 of 12',
      attached: 4,
      mismatches: [],
      points: '1450 for 1435',
    })
  })

  it.each([
    ['with', salamandersNewRecruitAppHeader],
    ['without', salamandersNewRecruitAppHeader.replace(/\n+Created with .*$/, '')],
  ])('imports the reported New Recruit Salamanders roster under the official-app header %s its footer', (_footer, file) => {
    expect(summary(file)).toEqual({
      format: 'newrecruit',
      faction: 'Imperium - Adeptus Astartes - Salamanders',
      detachments: 3,
      units: '11 of 11',
      attached: 2,
      mismatches: [],
      points: '2095 for 1990',
    })
  })

  it('imports the reported official-app White Scars roster pasted without blank lines or price brackets', () => {
    expect(summary(whiteScarsOfficialFlattened)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Adeptus Astartes - White Scars',
      detachments: 2,
      units: '18 of 18',
      attached: 4,
      mismatches: [],
      points: '2140 for null',
    })
  })

  it('places the reported Chaos Space Marines loadouts that share their weapons', () => {
    expect(summary(chaosSpaceMarinesNewRecruit)).toEqual({
      format: 'roster-file',
      faction: 'Chaos - Chaos Space Marines',
      detachments: 1,
      units: '7 of 7',
      attached: 1,
      mismatches: [],
      points: '950 for 995',
    })
  })

  it('keeps the catalogue IDs of both reported Salamanders detachments', () => {
    expect(imported(salamandersOfficial).detachmentIds).toEqual(['5eb6-4ed2-6aca-c7f1', 'e073-8fe8-5b59-48f0'])
  })

  it('still imports the annotated Deathwatch Support source label', () => {
    expect(imported(salamandersOfficial.replace('Deathwatch Support and', 'Deathwatch Support (ITS NOT READY) and')).detachmentIds).toEqual(
      ['5eb6-4ed2-6aca-c7f1', 'e073-8fe8-5b59-48f0'],
    )
  })

  it('keeps the known detachment joined by "and" to one the catalogue does not offer', () => {
    const result = imported(salamandersOfficial.replace('Deathwatch Support and', 'Unknown Conclave and'))
    expect([result.detachmentIds, result.unknown.map((unknown) => unknown.name)]).toEqual([['e073-8fe8-5b59-48f0'], ['Unknown Conclave']])
  })

  it('prices both Salamanders detachments against their source names', () => {
    expect(priced(salamandersOfficial)?.detachments.map(({ name, points }) => ({ name, points }))).toEqual([
      { name: 'Deathwatch Support', points: 1 },
      { name: "Forgefather's Seekers", points: 2 },
    ])
  })

  it('imports the reported German official-app Krieg roster without checking the points of its older build', () => {
    expect(summary(kriegGermanOfficial)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Astra Militarum',
      detachments: 1,
      units: '20 of 20',
      attached: 2,
      mismatches: [],
      points: '1980 for 1995',
    })
  })

  it('imports the New Recruit Astra Militarum list without a mismatch', () => {
    expect(summary(astraMilitarumNewRecruit)).toEqual({
      format: 'roster-file',
      faction: 'Imperium - Astra Militarum',
      detachments: 1,
      units: '11 of 11',
      attached: 3,
      mismatches: [],
      points: '1015 for 1000',
    })
  })

  // Their pistol and melee swaps sit inside the loadout their wargear group picks, seven containers below the datasheet.
  it.each(['2x plasma pistol', '2x power weapon'])("keeps the Death Korps Watchmasters' %s", (equipment) => {
    expect(wargear(astraMilitarumNewRecruit, 'Death Korps of Krieg')).toContain(equipment)
  })

  // The Lord Commissar's default power weapon, swapped for the stated power fist, is not the one the list states.
  it("gives a Krieg veteran the list's power weapon", () => {
    expect(wargear(astraMilitarumNewRecruit, 'Krieg Command Squad')).toContain('1x power weapon')
  })

  // No veteran may hold both, and which the list means is the player's to say.
  it('asks for a Krieg Command Squad again whose veteran states two weapons for one', () => {
    const both = astraMilitarumNewRecruit.replace(
      '◦ 1x Power weapon\n◦ 1x Regimental',
      '◦ 1x Power weapon\n◦ 1x Trench club\n◦ 1x Regimental',
    )
    expect(imported(both).unplaced).toEqual([
      { unit: 'Krieg Command Squad', choices: [{ name: 'Krieg Command Squad', reason: 'its loadout could not be read, so add it again' }] },
    ])
  })

  it('takes the German Krieg force disposition from its detachment', () => {
    expect(imported(kriegGermanOfficial)).toMatchObject({ disposition: 'disruption' })
  })

  it('preserves the official Necrons model counts', () => {
    expect(imported(necronsOfficial).units.map((unit) => unit.models)).toEqual([1, 3, 1, 6, 1, 6, 1])
  })

  it.each([
    ['Lokhust Heavy Destroyers', '3x gauss destructor'],
    ['Lokhust Destroyers', '6x gauss cannon'],
    ['Skorpekh Destroyers', '6x skorpekh hyperphase weapons'],
    ['Skorpekh Destroyers', '2x plasmacyte'],
  ])('keeps the official Necrons equipment on %s: %s', (unit, equipment) => {
    expect(wargear(necronsOfficial, unit)).toContain(equipment)
  })

  it.each([
    ['Chronomancer', 'Murdermind'],
    ['Skorpekh Lord', 'Mark of the Nekrosor'],
  ])('keeps the official Necrons enhancement on %s', (unit, enhancement) => {
    expect(priced(necronsOfficial)?.units.find((candidate) => named(candidate, unit))?.enhancements).toContain(enhancement)
  })

  it('preserves the reported Custodes model counts', () => {
    expect(imported(custodesOfficial).units.map((unit) => unit.models)).toEqual([1, 3, 1, 3, 2, 1, 1, 1, 4, 4])
  })

  it('arms the reported Achillus with both Adrathic combi-destructors', () => {
    // In VS Data's spelling, since its upgrade reads the unit as a VS pick, whose "Adrathic Combi-destructor" the catalogue pluralises.
    expect(vsWargear(custodesOfficial, 'Contemptor-Achillus Dreadnought')).toContain('2x adrathic-combi-destructor')
  })

  it.each([
    ['Shield-Captain', 'Auric Exemplar'],
    ['Blade Champion', 'Flawless Bladework'],
  ])('keeps the reported enhancement on %s', (unit, enhancement) => {
    const found = priced(custodesOfficial)?.units.find((candidate) => named(candidate, unit))
    expect(found?.enhancements).toContain(enhancement)
  })

  it.each([
    ['Contemptor-Achillus Dreadnought', 'Memento Moritoi'],
    ['Telemon Heavy Dreadnought', 'Augury Uplink'],
  ])('keeps the reported upgrade on %s', (unit, upgrade) => {
    const found = priced(custodesOfficial)?.units.find((candidate) => named(candidate, unit))
    expect(found?.upgrades).toContain(upgrade)
  })

  it.each(['Contemptor combat weapon', 'Contemptor Fist'])(
    "reads the Venerable Contemptor Dreadnought's melee weapon as an official app of either age spells it: %s",
    (weapon) => {
      const file = `Test (1,000 Points)

Adeptus Custodes
Lions of the Emperor (1 Detachment Point)
Strike Force (1,000 Points)

OTHER DATASHEETS

Venerable Contemptor Dreadnought (170 Points)
• 1x Combi-bolter
• 1x ${weapon}
• 1x Multi-melta
`
      const result = imported(file)
      expect([result.units.length, result.unknown, result.unplaced]).toEqual([1, [], []])
    },
  )
})

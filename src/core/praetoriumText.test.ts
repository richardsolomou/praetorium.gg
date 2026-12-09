import { describe, expect, it } from 'vitest'
import {
  fromPraetoriumText,
  isPraetoriumText,
  type PraetoriumTextRoster,
  type PraetoriumTextUnit,
  toPraetoriumText,
} from './praetoriumText'

const META = { version: '1.2.3', ruleset: 'v42~necrons' }

const unit = (fields: Partial<PraetoriumTextUnit> & Pick<PraetoriumTextUnit, 'name' | 'points'>): PraetoriumTextUnit => ({
  models: 1,
  group: 'other',
  warlord: false,
  enhancements: [],
  upgrades: [],
  modelLines: [],
  wargear: [],
  ...fields,
})

const roster = (fields: Partial<PraetoriumTextRoster> = {}): PraetoriumTextRoster => ({
  name: 'Tomb World',
  faction: 'Necrons',
  size: 'Strike Force',
  limit: 2000,
  points: 1995,
  detachments: [{ name: 'Awakened Dynasty', points: 2 }],
  disposition: { chosen: 'Disruption', offered: ['Disruption'] },
  units: [],
  ...fields,
})

describe('Praetorium text', () => {
  it('writes the header, sections, nested joiners, model lines and footer', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({
            name: 'Immortals',
            group: 'battleline',
            models: 5,
            points: 70,
            modelLines: [{ name: 'Immortal', models: 5, wargear: [{ name: 'Gauss blaster', count: 5 }] }],
          }),
          unit({
            name: 'Overlord',
            group: 'character',
            points: 85,
            warlord: true,
            attachedTo: 0,
            joinRole: 'leader',
            enhancements: ['Sempiternal Weave'],
            modelLines: [{ name: 'Overlord', models: 1, wargear: [{ name: 'Voidscythe', count: 1 }] }],
          }),
          unit({
            name: 'Royal Warden',
            group: 'character',
            points: 50,
            modelLines: [{ name: 'Royal Warden', models: 1, wargear: [{ name: 'Relic gauss blaster', count: 1 }] }],
          }),
        ],
      }),
      { ...META, edition: { name: 'Codex 2026', status: 'preview' } },
    )
    expect(text).toBe(
      [
        'Tomb World — 1,995 / 2,000 pts',
        'Necrons · Strike Force',
        'Detachment: Awakened Dynasty (2 DP)',
        'Force Disposition: Disruption',
        '',
        'CHARACTERS',
        'Royal Warden (50 pts)',
        '  Relic gauss blaster',
        '',
        'BATTLELINE',
        'Immortals (5 models, 70 pts)',
        '  5× Immortal — Gauss blaster',
        '  + Overlord [Leader, Warlord] (85 pts) · Enhancement: Sempiternal Weave',
        '    Voidscythe',
        '',
        'Praetorium.gg · v1.2.3 · Codex 2026 · Preview · Ruleset: v42~necrons',
        '',
      ].join('\n'),
    )
    expect(isPraetoriumText(text)).toBe(true)
  })

  it('reads its own text back with joiners pointing at their hosts', () => {
    const parsed = fromPraetoriumText(
      toPraetoriumText(
        roster({
          units: [
            unit({
              name: 'Immortals',
              group: 'battleline',
              models: 5,
              points: 70,
              modelLines: [{ name: 'Immortal', models: 5, wargear: [{ name: 'Gauss blaster', count: 5 }] }],
            }),
            unit({
              name: 'Overlord',
              group: 'character',
              points: 85,
              warlord: true,
              attachedTo: 0,
              joinRole: 'leader',
              enhancements: ['Sempiternal Weave'],
              modelLines: [{ name: 'Overlord', models: 1, wargear: [{ name: 'Voidscythe', count: 1 }] }],
            }),
          ],
        }),
        META,
      ),
    )
    expect(parsed).toMatchObject({
      name: 'Tomb World',
      faction: 'Necrons',
      sizeName: 'Strike Force',
      limit: 2000,
      reportedPoints: 1995,
      detachment: 'Awakened Dynasty',
      disposition: 'Disruption',
      ruleset: 'v42~necrons',
    })
    const [immortals, overlord] = parsed!.units
    expect(immortals).toMatchObject({ name: 'Immortals', models: 5, points: 70 })
    expect(immortals!.selections).toEqual([
      { name: 'Immortal', count: 5 },
      { name: 'Gauss blaster', count: 5, model: 'Immortal' },
    ])
    expect(overlord).toMatchObject({ name: 'Overlord', attachedToEntry: immortals!.entry, warlord: true })
    expect(overlord!.selections).toEqual([
      { name: 'Enhancement: Sempiternal Weave', count: 1 },
      { name: 'Voidscythe', count: 1 },
    ])
  })

  it('nests a chain of joiners at each depth and reads each back to its own host', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({ name: 'Cryptothralls', models: 2, points: 60, attachedTo: 1, joinRole: 'joins' }),
          unit({ name: 'Technomancer', group: 'character', points: 80, attachedTo: 2, joinRole: 'leader' }),
          unit({ name: 'Necron Warriors', group: 'battleline', models: 10, points: 90 }),
          unit({ name: 'Plasmancer', group: 'character', points: 55, attachedTo: 2 }),
        ],
      }),
      META,
    )
    expect(text).toContain(
      [
        'BATTLELINE',
        'Necron Warriors (10 models, 90 pts)',
        '  + Technomancer [Leader] (80 pts)',
        '    + Cryptothralls [Joins] (2 models, 60 pts)',
        '  + Plasmancer (55 pts)',
      ].join('\n'),
    )
    const units = fromPraetoriumText(text)!.units
    const entryOf = (name: string) => units.find((candidate) => candidate.name === name)!.entry
    expect(units.map((candidate) => [candidate.name, candidate.attachedToEntry])).toEqual([
      ['Necron Warriors', undefined],
      ['Technomancer', entryOf('Necron Warriors')],
      ['Cryptothralls', entryOf('Technomancer')],
      ['Plasmancer', entryOf('Necron Warriors')],
    ])
  })

  it('numbers copies of a transport across the list and reads embarked units into the right one', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({ name: 'Rhino', group: 'transport', points: 75 }),
          unit({ name: 'Rhino', group: 'transport', points: 75 }),
          unit({ name: 'Intercessor Squad', group: 'battleline', models: 5, points: 80, embarkedIn: 1 }),
          unit({ name: 'Captain', group: 'character', points: 80, attachedTo: 2, joinRole: 'leader', embarkedIn: 1 }),
        ],
      }),
      META,
    )
    expect(text).toContain('Intercessor Squad (5 models, 80 pts) — embarked in Rhino #2')
    expect(text).toContain('  + Captain [Leader] (80 pts) — embarked in Rhino #2')
    expect(text).toContain('DEDICATED TRANSPORTS\nRhino #1 (75 pts)\n\nRhino #2 (75 pts)')
    const units = fromPraetoriumText(text)!.units
    const second = units.filter((candidate) => candidate.name === 'Rhino')[1]!.entry
    expect(units.filter((candidate) => candidate.embarkTarget !== undefined).map((candidate) => candidate.embarkTarget)).toEqual([
      second,
      second,
    ])
  })

  it('writes one line per kind of model, bullets mixed lines, and the wargear the unit holds as a whole', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({
            name: 'Intercessor Squad',
            group: 'battleline',
            models: 5,
            points: 80,
            modelLines: [
              { name: 'Intercessor Sergeant', models: 1, wargear: [{ name: 'Power fist', count: 1 }] },
              {
                name: 'Intercessor',
                models: 4,
                wargear: [
                  { name: 'Bolt rifle', count: 4 },
                  { name: 'Astartes grenade launcher', count: 1 },
                ],
              },
            ],
            wargear: [{ name: 'Auspex', count: 1 }],
          }),
          unit({
            name: 'Captain',
            group: 'character',
            points: 80,
            modelLines: [{ name: 'Captain', models: 1, wargear: [{ name: 'Lightning claw', count: 2 }] }],
            wargear: [{ name: 'Relic shield', count: 1 }],
          }),
        ],
      }),
      META,
    )
    expect(text).toContain(
      [
        'Intercessor Squad (5 models, 80 pts)',
        '  • 1× Intercessor Sergeant — Power fist',
        '  • 4× Intercessor — Bolt rifle, 1× Astartes grenade launcher',
        '  Unit: Auspex',
      ].join('\n'),
    )
    expect(text).toContain('Captain (80 pts)\n  2× Lightning claw\n  Unit: Relic shield')
    const [captain, squad] = fromPraetoriumText(text)!.units
    expect(squad!.selections).toEqual([
      { name: 'Intercessor Sergeant', count: 1 },
      { name: 'Power fist', count: 1, model: 'Intercessor Sergeant' },
      { name: 'Intercessor', count: 4 },
      { name: 'Bolt rifle', count: 4, model: 'Intercessor' },
      { name: 'Astartes grenade launcher', count: 1, model: 'Intercessor' },
      { name: 'Auspex', count: 1 },
    ])
    expect(captain!.selections).toEqual([
      { name: 'Lightning claw', count: 2 },
      { name: 'Relic shield', count: 1 },
    ])
  })

  it('writes wargear as bullets where a unit has no model lines', () => {
    const text = toPraetoriumText(
      roster({
        units: [unit({ name: 'Immortals', models: 5, points: 70, modelLines: undefined, wargear: [{ name: 'Gauss blaster', count: 5 }] })],
      }),
      META,
    )
    expect(text).toContain('Immortals (5 models, 70 pts)\n  • 5× Gauss blaster\n')
    expect(fromPraetoriumText(text)!.units[0]!.selections).toEqual([{ name: 'Gauss blaster', count: 5 }])
  })

  it('keeps a comma inside a wargear name’s brackets as part of the name', () => {
    const rokkit = 'Pulsa Rokkit (Once per battle, per unit)'
    const text = toPraetoriumText(
      roster({
        faction: 'Orks',
        units: [
          unit({
            name: 'Tankbustas',
            models: 5,
            points: 100,
            modelLines: [
              {
                name: 'Tankbusta',
                models: 5,
                wargear: [
                  { name: 'Rokkit launcha', count: 5 },
                  { name: rokkit, count: 1 },
                ],
              },
            ],
            wargear: [
              { name: rokkit, count: 1 },
              { name: 'Bomb squig', count: 1 },
            ],
          }),
        ],
      }),
      META,
    )
    expect(text).toContain(`  5× Tankbusta — Rokkit launcha, 1× ${rokkit}\n  Unit: ${rokkit}, Bomb squig`)
    expect(fromPraetoriumText(text)!.units[0]!.selections).toEqual([
      { name: 'Tankbusta', count: 5 },
      { name: 'Rokkit launcha', count: 5, model: 'Tankbusta' },
      { name: rokkit, count: 1, model: 'Tankbusta' },
      { name: rokkit, count: 1 },
      { name: 'Bomb squig', count: 1 },
    ])
  })

  it('keeps upgrades apart from enhancements and the allegiance apart from wargear', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({
            name: 'Soul Grinder',
            points: 180,
            allegiance: 'Tzeentch',
            modelLines: [{ name: 'Soul Grinder', models: 1, wargear: [] }],
          }),
          unit({
            name: 'Tank Commander',
            group: 'character',
            points: 170,
            enhancements: ['Steel Commander'],
            upgrades: ['Veteran Crew'],
            allegiance: 'Steel Hammer Character',
          }),
        ],
      }),
      META,
    )
    expect(text).toContain(
      'Tank Commander (170 pts) · Enhancement: Steel Commander · Upgrade: Veteran Crew · Allegiance: Steel Hammer Character',
    )
    expect(text).toContain('Soul Grinder (180 pts) · Allegiance: Tzeentch')
    const [commander, grinder] = fromPraetoriumText(text)!.units
    expect(commander).toMatchObject({
      allegiance: 'Steel Hammer Character',
      selections: [
        { name: 'Enhancement: Steel Commander', count: 1 },
        { name: 'Upgrade: Veteran Crew', count: 1 },
      ],
    })
    expect(grinder).toMatchObject({ allegiance: 'Tzeentch', selections: [] })
  })

  it('quotes nicknames so their own quotes and backslashes read back exactly', () => {
    const nickname = 'The "Silent" King \\o/'
    const text = toPraetoriumText(roster({ units: [unit({ name: 'Overlord', group: 'character', points: 85, nickname })] }), META)
    expect(text).toContain('Overlord "The \\"Silent\\" King \\\\o/" (85 pts)')
    expect(fromPraetoriumText(text)!.units[0]!.nickname).toBe(nickname)
  })

  it('tags Legends and Crucible units and reads their marks back onto the name', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({ name: 'Tesseract Ark [Legends]', points: 160 }),
          unit({ name: 'Canoptek Tomb Crawlers', points: 50, nonMatchedPlay: 'crucible' }),
        ],
      }),
      META,
    )
    expect(text).toContain('Tesseract Ark [Legends] (160 pts)')
    expect(text).toContain('Canoptek Tomb Crawlers [Crucible] (50 pts)')
    expect(fromPraetoriumText(text)!.units.map((candidate) => candidate.name)).toEqual([
      'Tesseract Ark [Legends]',
      'Canoptek Tomb Crawlers [Crucible]',
    ])
  })

  it('puts allies under their book and tags a joiner from another book than its host', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({ name: 'Immortals', group: 'battleline', models: 5, points: 70 }),
          unit({ name: 'Callidus Assassin', group: 'character', points: 100, alliedFaction: 'Imperial Agents' }),
          unit({ name: 'Inquisitor', group: 'character', points: 55, alliedFaction: 'Imperial Agents', attachedTo: 0, joinRole: 'leader' }),
        ],
      }),
      META,
    )
    expect(text).toContain('Immortals (5 models, 70 pts)\n  + Inquisitor [Leader, Allied: Imperial Agents] (55 pts)')
    expect(text).toContain('\n\nALLIED UNITS · Imperial Agents\nCallidus Assassin (100 pts)\n')
    const units = fromPraetoriumText(text)!.units
    expect(units.map((candidate) => [candidate.name, candidate.alliedFaction])).toEqual([
      ['Immortals', undefined],
      ['Inquisitor', 'Imperial Agents'],
      ['Callidus Assassin', 'Imperial Agents'],
    ])
  })

  it('tags a joiner from the main army under an allied host so it reads back from its own book', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({ name: 'Inquisitor', group: 'character', points: 55, alliedFaction: 'Imperial Agents' }),
          unit({ name: 'Overlord', group: 'character', points: 85, attachedTo: 0, joinRole: 'leader' }),
        ],
      }),
      META,
    )
    expect(text).toContain('\n\nALLIED UNITS · Imperial Agents\nInquisitor (55 pts)\n  + Overlord [Leader, Own book] (85 pts)\n')
    expect(fromPraetoriumText(text)!.units.map((candidate) => [candidate.name, candidate.alliedFaction])).toEqual([
      ['Inquisitor', 'Imperial Agents'],
      ['Overlord', undefined],
    ])
    expect(fromPraetoriumText(text.replace('[Leader, Own book]', '[Leader, Own book, Allied: Imperial Agents]'))).toBeNull()
  })

  it('names Detachments with their points and a custom budget beside the battle size', () => {
    const text = toPraetoriumText(
      roster({
        limit: 2000,
        pointsBudget: 1750,
        detachments: [
          { name: 'Awakened Dynasty', points: 2 },
          { name: 'Hypercrypt Legion', points: null },
          { name: 'Obeisance Phalanx', points: 1 },
        ],
      }),
      META,
    )
    expect(text).toMatch(/^Tomb World — 1,995 \/ 2,000 pts \(budget: 1,750 pts\)\n/)
    expect(text).toContain('Detachments (3 DP): Awakened Dynasty (2 DP) · Hypercrypt Legion · Obeisance Phalanx (1 DP)\n')
    expect(fromPraetoriumText(text)).toMatchObject({
      limit: 1750,
      detachment: 'Awakened Dynasty, Hypercrypt Legion, Obeisance Phalanx',
    })
    expect(toPraetoriumText(roster({ detachments: [] }), META)).toContain('Necrons · Strike Force\nNo detachment\n')
  })

  it('names a valid borrowed Force Disposition and keeps an undecided one open', () => {
    const borrowed = toPraetoriumText(
      roster({ disposition: { chosen: 'Reconnaissance', offered: ['Reconnaissance'], borrowedFrom: 'Starshatter Arsenal' } }),
      META,
    )
    expect(borrowed).toContain('Force Disposition: Reconnaissance · Borrowed detachment: Starshatter Arsenal\n')
    expect(fromPraetoriumText(borrowed)).toMatchObject({ disposition: 'Reconnaissance', borrowedDetachment: 'Starshatter Arsenal' })

    const open = toPraetoriumText(
      roster({ disposition: { chosen: null, offered: ['Disruption', 'Reconnaissance'], borrowedFrom: 'Starshatter Arsenal' } }),
      META,
    )
    expect(open).toContain('Force Disposition: Undecided (Disruption or Reconnaissance) · Borrowed detachment: Starshatter Arsenal\n')
    expect(fromPraetoriumText(open)).toMatchObject({ disposition: null, borrowedDetachment: 'Starshatter Arsenal' })

    // A list can borrow a detachment and still pick its own Force Disposition.
    const kept = toPraetoriumText(
      roster({ disposition: { chosen: 'Disruption', offered: ['Disruption', 'Reconnaissance'], borrowedFrom: 'Starshatter Arsenal' } }),
      META,
    )
    expect(kept).toContain('Force Disposition: Disruption · Borrowed detachment: Starshatter Arsenal\n')
    expect(fromPraetoriumText(kept)).toMatchObject({ disposition: 'Disruption', borrowedDetachment: 'Starshatter Arsenal' })

    const own = fromPraetoriumText(
      toPraetoriumText(roster({ disposition: { chosen: null, offered: ['Disruption', 'Reconnaissance'] } }), META),
    )
    expect(own).toMatchObject({ disposition: null })
    expect(own).not.toHaveProperty('borrowedDetachment')
  })

  it('refuses text whose indentation no longer says which unit a line belongs to', () => {
    const text = toPraetoriumText(
      roster({
        units: [
          unit({
            name: 'Immortals',
            group: 'battleline',
            models: 5,
            points: 70,
            modelLines: [{ name: 'Immortal', models: 5, wargear: [{ name: 'Gauss blaster', count: 5 }] }],
          }),
          unit({
            name: 'Overlord',
            group: 'character',
            points: 85,
            attachedTo: 0,
            joinRole: 'leader',
            modelLines: [{ name: 'Overlord', models: 1, wargear: [{ name: 'Voidscythe', count: 1 }] }],
          }),
        ],
      }),
      META,
    )
    expect(fromPraetoriumText(text)).not.toBeNull()
    const flat = text
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
    expect(fromPraetoriumText(flat)).toBeNull()
    expect(fromPraetoriumText(text.replace('  5× Immortal', '    5× Immortal'))).toBeNull()
    expect(fromPraetoriumText(text.replace('\nImmortals (5', '\n  Immortals (5'))).toBeNull()
    expect(fromPraetoriumText(text.replace('  + Overlord', '    + Overlord'))).toBeNull()
  })

  it('refuses text that carries its footer but not its shape', () => {
    const text = toPraetoriumText(roster({ units: [unit({ name: 'Overlord', group: 'character', points: 85 })] }), META)
    expect(fromPraetoriumText(text)).not.toBeNull()
    expect(fromPraetoriumText(text.replace('Overlord (85 pts)', 'Overlord, 85 points'))).toBeNull()
    expect(fromPraetoriumText(text.replace('Tomb World — 1,995', 'Tomb World 1,995'))).toBeNull()
    expect(fromPraetoriumText(text.replace('CHARACTERS\n', 'CHARACTERS\n  + Overlord [Leader] (85 pts)\n'))).toBeNull()
    expect(fromPraetoriumText('Tomb World\n\nExported with Praetorium.gg v1.2.3\n')).toBeNull()
  })

  it('reads a footer whose rules version was removed, so the list imports onto the current rules', () => {
    const text = toPraetoriumText(roster({ units: [unit({ name: 'Overlord', group: 'character', points: 85 })] }), {
      ...META,
      edition: { name: 'Codex 2026', status: 'preview' },
    })
    expect(fromPraetoriumText(text)).toMatchObject({ native: true, ruleset: 'v42~necrons' })
    const removed = fromPraetoriumText(text.replace(' · Ruleset: v42~necrons', ''))
    expect(removed).toMatchObject({ native: true, units: [{ name: 'Overlord' }] })
    expect(removed).not.toHaveProperty('ruleset')
    expect(fromPraetoriumText(text.replace('Ruleset: v42~necrons', 'Ruleset: v42 necrons'))).toBeNull()
  })

  it('reads the rules version from a footer without an edition and refuses a damaged one', () => {
    const text = toPraetoriumText(roster({ units: [unit({ name: 'Overlord', group: 'character', points: 85 })] }), META)
    expect(text).toContain('Praetorium.gg · v1.2.3 · Ruleset: v42~necrons')
    expect(fromPraetoriumText(text)).toMatchObject({ native: true, ruleset: 'v42~necrons' })
    expect(fromPraetoriumText(text.replace(' · Ruleset: v42~necrons', ''))).not.toHaveProperty('ruleset')
    expect(fromPraetoriumText(text.replace('Ruleset: v42~necrons', 'Ruleset: '))).toBeNull()
    expect(fromPraetoriumText(text.replace('Ruleset: v42~necrons', 'Ruleset: v42 necrons'))).toBeNull()
  })
})

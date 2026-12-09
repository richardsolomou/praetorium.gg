import { describe, expect, it } from 'vitest'
import type { Roster } from './battle'
import { parseRosterSnapshot } from './commands'
import { fromPraetoriumText } from './praetoriumText'
import { rosterSnapshot } from './rosterSnapshot'
import { sealedEventRosterBundle, sealedRosterText, SEALED_COPIES_NOTICE } from './sealedEventRosterBundle'

type PricedUnit = Parameters<typeof rosterSnapshot>[1]['units'][number]

const priced = (unit: Partial<PricedUnit> & Pick<PricedUnit, 'key' | 'entryId' | 'name' | 'points' | 'group'>): PricedUnit => ({
  keywords: [],
  toggles: [],
  size: { models: 1, resizable: false },
  attachment: null,
  wargear: [],
  enhancements: [],
  upgrades: [],
  formationOptions: [],
  prebattleRules: [],
  ...unit,
})

/** A list sealed as an event seals one: frozen from its price, then read back through the stored command's schema. */
const sealed: Roster = parseRosterSnapshot(
  JSON.stringify(
    rosterSnapshot(
      {
        id: 'list',
        name: 'Blood Tithe',
        catalogueId: 'chaos-space-marines',
        detachmentIds: ['veterans'],
        disposition: 'recon',
        limit: 2_000,
        pointsBudget: 1_750,
        waivedRules: [],
        picks: [
          { entryId: 'lord', attachedTo: 1 },
          { entryId: 'legionaries', embarkedIn: 4 },
          { entryId: 'firebrand', attachedTo: 0 },
          { entryId: 'rhino' },
          { entryId: 'rhino', nickname: 'Second Wind' },
          { entryId: 'bloodletters' },
          { entryId: 'prince' },
        ],
      },
      {
        points: 920,
        revision: 'r',
        edition: { id: 'codex-2026', name: 'Codex 2026', status: 'released' },
        label: 'Blood Tithe',
        detachment: 'Veterans of the Long War',
        detachments: [{ name: 'Veterans of the Long War', points: 2 }],
        detachmentPointBudget: 3,
        disposition: 'recon',
        dispositions: ['recon', 'take'],
        borrowedDetachment: 'Pactbound Zealots',
        borrowedError: null,
        units: [
          priced({
            key: 0,
            entryId: 'lord',
            name: 'Chaos Lord',
            points: 90,
            group: 'character',
            toggles: [{ name: 'Warlord', selected: true }],
            attachment: { kind: 'leader', targets: ['Legionaries'] },
            enhancements: ['Talisman of Burning Blood'],
            wargear: [
              { name: 'Plasma pistol', count: 1 },
              { name: 'Power fist', count: 1 },
            ],
            kindLines: [
              {
                name: 'Chaos Lord',
                models: 1,
                wargear: [
                  { name: 'plasma pistol', count: 1 },
                  { name: 'Power fist', count: 1 },
                ],
              },
            ],
          }),
          priced({
            key: 1,
            entryId: 'legionaries',
            name: 'Legionaries',
            points: 180,
            group: 'battleline',
            size: { models: 10, resizable: true },
            upgrades: ['Mark of Khorne'],
            wargear: [
              { name: 'Plasma pistol', count: 1 },
              { name: 'Boltgun', count: 9 },
              { name: 'Balefire tome', count: 1 },
            ],
            kindLines: [
              { name: 'Aspiring Champion', models: 1, wargear: [{ name: 'Plasma pistol', count: 1 }] },
              { name: 'Legionary', models: 9, wargear: [{ name: 'Boltgun', count: 9 }] },
            ],
          }),
          priced({
            key: 2,
            entryId: 'firebrand',
            name: 'Cultist Firebrand',
            points: 50,
            group: 'character',
            attachment: { kind: 'leader', targets: [], joins: [{ targets: ['Chaos Lord'] }] },
          }),
          priced({ key: 3, entryId: 'rhino', name: 'Chaos Rhino', points: 75, group: 'transport', transport: true }),
          priced({ key: 4, entryId: 'rhino', name: 'Chaos Rhino', points: 75, group: 'transport', transport: true }),
          priced({
            key: 5,
            entryId: 'bloodletters',
            name: 'Bloodletters',
            points: 110,
            group: 'infantry',
            size: { models: 10, resizable: true },
            wargear: [{ name: 'Hellblade', count: 10 }],
            kindLines: [{ name: 'Bloodletter', models: 10, wargear: [{ name: 'Hellblade', count: 10 }] }],
          }),
          priced({
            key: 6,
            entryId: 'prince',
            name: 'Daemon Prince',
            points: 340,
            group: 'monster',
            allegiance: 'Khorne',
            wargear: [
              { name: 'Hellforged weapons', count: 1 },
              { name: 'Khorne', count: 1 },
            ],
            kindLines: [{ name: 'Daemon Prince', models: 1, wargear: [{ name: 'Hellforged weapons', count: 1 }] }],
          }),
        ],
      },
      [{ entryId: 'bloodletters', alliedFaction: 'Chaos Daemons' }],
    ),
  ),
)

/** A list sealed before the readable text, with its relations only in words and its wargear whole. */
const legacy: Roster = {
  name: 'Iron Tide',
  text: '',
  built: {
    catalogueId: 'space-marines',
    edition: { id: 'codex-2026', name: 'Codex 2026', status: 'released' },
    revision: 'r',
    limit: 2_000,
    detachment: 'Gladius Task Force',
    detachments: [{ name: 'Gladius Task Force', points: 2 }],
    disposition: 'recon',
    units: [
      {
        key: 'u0',
        name: 'Captain',
        points: 80,
        models: 1,
        group: 'character',
        warlord: true,
        attachedTo: 'u1',
        joined: [{ label: 'Leading', name: 'Intercessor Squad' }],
        wargear: [{ name: 'Master-crafted bolt rifle', count: 1 }],
        enhancements: ['Artificer Armour'],
      },
      {
        key: 'u1',
        name: 'Intercessor Squad',
        points: 160,
        models: 10,
        group: 'battleline',
        joined: [{ label: 'Leader', name: 'Captain' }],
        wargear: [{ name: 'Bolt rifle', count: 9 }],
      },
      { key: 'u2', name: 'Redemptor Dreadnought', points: 210, models: 1 },
    ],
  },
}

const DISPOSITIONS = new Map([
  ['recon', 'Reconnaissance'],
  ['take', 'Take and Hold'],
])
const dispositionName = (id: string) => DISPOSITIONS.get(id)
const bundle = (rosters: Parameters<typeof sealedEventRosterBundle>[0]['rosters']) =>
  sealedEventRosterBundle({
    event: 'Autumn Open',
    capturedAt: new Date('2026-10-26T12:00:00Z'),
    rosters,
    dispositionName,
    version: '1.0.0',
  })

describe('sealedEvent roster bundle', () => {
  it('says later edits to saved rosters are not included', () => {
    expect(bundle([]).split('\n').slice(0, 3)).toContain(SEALED_COPIES_NOTICE)
  })

  it('writes a sealed list as readable text from every field its stored snapshot keeps', () => {
    expect(sealedRosterText(sealed, 'Chaos Space Marines', dispositionName, '1.0.0')).toBe(
      [
        'Blood Tithe — 920 / 2,000 pts (budget: 1,750 pts)',
        'Chaos Space Marines · Strike Force',
        'Detachment: Veterans of the Long War (2 DP)',
        'Force Disposition: Reconnaissance · Borrowed detachment: Pactbound Zealots',
        '',
        'BATTLELINE',
        'Legionaries (10 models, 180 pts) · Upgrade: Mark of Khorne — embarked in Chaos Rhino #2',
        '  • 1× Aspiring Champion — Plasma pistol',
        '  • 9× Legionary — Boltgun',
        '  Unit: Balefire tome',
        '  + Chaos Lord [Leader, Warlord] (90 pts) · Enhancement: Talisman of Burning Blood',
        '    Plasma pistol, Power fist',
        '    + Cultist Firebrand [Joins] (50 pts)',
        '',
        'DEDICATED TRANSPORTS',
        'Chaos Rhino #1 (75 pts)',
        '',
        'Chaos Rhino #2 "Second Wind" (75 pts)',
        '',
        'OTHER DATASHEETS',
        'Daemon Prince (340 pts) · Allegiance: Khorne',
        '  Hellforged weapons',
        '',
        'ALLIED UNITS · Chaos Daemons',
        'Bloodletters (10 models, 110 pts)',
        '  10× Bloodletter — Hellblade',
        '',
        'Praetorium.gg · v1.0.0 · Codex 2026 · Ruleset: chaos-space-marines',
        '',
      ].join('\n'),
    )
  })

  it('reads a sealed list back, copied alone or cut from the bundle as one player’s section', () => {
    const alone = sealedRosterText(sealed, 'Chaos Space Marines', dispositionName, '1.0.0')
    const file = bundle([
      { player: 'Ana', roster: sealed, faction: 'Chaos Space Marines' },
      { player: 'Ben', absent: 'No list sealed.' },
    ])
    const section = file.split('===== Ana =====\n')[1]!.split('\n=====')[0]!
    const read = [alone, section].map((text) => fromPraetoriumText(text))
    expect(read[1]).toEqual(read[0])
    expect(read[0]).toMatchObject({
      faction: 'Chaos Space Marines',
      limit: 1_750,
      ruleset: 'chaos-space-marines',
      borrowedDetachment: 'Pactbound Zealots',
      units: expect.arrayContaining([
        expect.objectContaining({ name: 'Cultist Firebrand', attachedToEntry: 2 }),
        expect.objectContaining({ name: 'Bloodletters', alliedFaction: 'Chaos Daemons' }),
        expect.objectContaining({ name: 'Daemon Prince', allegiance: 'Khorne' }),
      ]),
    })
    expect(read[0]).not.toHaveProperty('unread')
  })

  it('writes a list sealed before the readable text from its words and whole wargear', () => {
    expect(sealedRosterText(legacy, 'Space Marines', dispositionName, '1.0.0')).toBe(
      [
        'Iron Tide — 450 / 2,000 pts',
        'Space Marines · Strike Force',
        'Detachment: Gladius Task Force (2 DP)',
        'Force Disposition: Reconnaissance',
        '',
        'BATTLELINE',
        'Intercessor Squad (10 models, 160 pts)',
        '  • 9× Bolt rifle',
        '  + Captain [Leader, Warlord] (80 pts) · Enhancement: Artificer Armour',
        '    • 1× Master-crafted bolt rifle',
        '',
        'OTHER DATASHEETS',
        'Redemptor Dreadnought (210 pts)',
        '',
        'Praetorium.gg · v1.0.0 · Codex 2026 · Ruleset: space-marines',
        '',
      ].join('\n'),
    )
  })

  it('copies a list sealed as text alone as it was sealed', () => {
    expect(sealedRosterText({ name: 'Pasted', text: 'As pasted\n' }, 'Space Marines', dispositionName, '1.0.0')).toBe('As pasted\n')
  })
})

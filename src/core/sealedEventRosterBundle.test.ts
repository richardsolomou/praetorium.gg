import { describe, expect, it } from 'vitest'
import type { Roster } from './battle'
import { parseRosterSnapshot } from './commands'
import { fromPraetoriumText } from './praetoriumText'
import { sealedEventRosterBundle, sealedRosterText, SEALED_COPIES_NOTICE } from './sealedEventRosterBundle'

const plasmaPistol = { name: 'Plasma pistol', count: 1 }

/** A list as an event seals one, with what its readable copy writes, read back through the stored command's schema. */
const sealed: Roster = parseRosterSnapshot(
  JSON.stringify({
    name: 'Blood Tithe',
    text: '',
    built: {
      catalogueId: 'chaos-space-marines',
      edition: { id: 'codex-2026', name: 'Codex 2026', status: 'released' },
      revision: 'r',
      limit: 2_000,
      pointsBudget: 1_750,
      detachment: 'Veterans of the Long War',
      detachments: [{ name: 'Veterans of the Long War', points: 2 }],
      disposition: 'recon',
      dispositions: ['recon', 'take'],
      borrowedDetachment: 'Pactbound Zealots',
      units: [
        {
          key: '0-lord',
          name: 'Chaos Lord',
          points: 90,
          models: 1,
          group: 'character',
          warlord: true,
          attachedTo: '1-legionaries',
          joinRole: 'leader',
          alliedFaction: null,
          enhancements: ['Talisman of Burning Blood'],
          wargear: [plasmaPistol, { name: 'Power fist', count: 1 }],
          kindLines: [{ name: 'Chaos Lord', models: 1, wargear: [plasmaPistol, { name: 'Power fist', count: 1 }] }],
        },
        {
          key: '1-legionaries',
          name: 'Legionaries',
          points: 180,
          models: 10,
          group: 'battleline',
          alliedFaction: null,
          upgrades: ['Mark of Khorne'],
          wargear: [plasmaPistol, { name: 'Boltgun', count: 9 }, { name: 'Balefire tome', count: 1 }],
          kindLines: [
            { name: 'Aspiring Champion', models: 1, wargear: [plasmaPistol] },
            { name: 'Legionary', models: 9, wargear: [{ name: 'Boltgun', count: 9 }] },
          ],
          startsEmbarkedIn: '4-rhino',
        },
        {
          key: '2-firebrand',
          name: 'Cultist Firebrand',
          points: 50,
          models: 1,
          group: 'character',
          attachedTo: '0-lord',
          joinRole: 'joins',
          alliedFaction: null,
        },
        { key: '3-rhino', name: 'Chaos Rhino', points: 75, models: 1, group: 'transport', alliedFaction: null },
        { key: '4-rhino', name: 'Chaos Rhino', nickname: 'Second Wind', points: 75, models: 1, group: 'transport', alliedFaction: null },
        {
          key: '5-bloodletters',
          name: 'Bloodletters',
          points: 110,
          models: 10,
          group: 'infantry',
          alliedFaction: 'Chaos Daemons',
          wargear: [{ name: 'Hellblade', count: 10 }],
          kindLines: [{ name: 'Bloodletter', models: 10, wargear: [{ name: 'Hellblade', count: 10 }] }],
        },
        {
          key: '6-prince',
          name: 'Daemon Prince',
          points: 340,
          models: 1,
          group: 'monster',
          alliedFaction: null,
          allegiance: 'Khorne',
          wargear: [
            { name: 'Hellforged weapons', count: 1 },
            { name: 'Khorne', count: 1 },
          ],
          kindLines: [{ name: 'Daemon Prince', models: 1, wargear: [{ name: 'Hellforged weapons', count: 1 }] }],
        },
      ],
    },
  }),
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

  describe('sealed before its units named whom they joined or rode in', () => {
    const base = { catalogueId: 'necrons', revision: 'r', limit: 2_000, detachment: null, disposition: null }
    const copied = (built: NonNullable<Roster['built']>) => {
      const text = sealedRosterText({ name: 'Old Guard', text: '', built }, 'Necrons', dispositionName, '1.0.0')
      return { text, units: fromPraetoriumText(text)?.units ?? [] }
    }
    const entryOf = (units: ReturnType<typeof copied>['units'], name: string, models?: number) =>
      units.find((unit) => unit.name === name && (models === undefined || unit.models === models))?.entry

    it('reads each from its frozen picks, past one that could not be built and a name two units share', () => {
      const { text, units } = copied({
        ...base,
        picks: [
          { entryId: 'overlord', attachedTo: 3 },
          { entryId: 'immortals' },
          { entryId: 'retired' },
          { entryId: 'immortals' },
          { entryId: 'ark' },
          { entryId: 'warriors', embarkedIn: 4 },
        ],
        units: [
          {
            key: '0-overlord',
            entryId: 'overlord',
            name: 'Overlord',
            points: 85,
            models: 1,
            group: 'character',
            joined: [{ label: 'Leading', name: 'Immortals' }],
          },
          { key: '1-immortals', entryId: 'immortals', name: 'Immortals', points: 70, models: 5, group: 'battleline' },
          {
            key: '2-immortals',
            entryId: 'immortals',
            name: 'Immortals',
            points: 140,
            models: 10,
            group: 'battleline',
            joined: [{ label: 'Leader', name: 'Overlord' }],
          },
          { key: '3-ark', entryId: 'ark', name: 'Ghost Ark', points: 115, models: 1, group: 'transport' },
          { key: '4-warriors', entryId: 'warriors', name: 'Necron Warriors', points: 90, models: 10, group: 'battleline' },
        ],
      })
      expect(text).toContain('Immortals (10 models, 140 pts)\n  + Overlord [Leader] (85 pts)\n')
      expect(text).toContain('Necron Warriors (10 models, 90 pts) — embarked in Ghost Ark\n')
      expect(units).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Overlord', attachedToEntry: entryOf(units, 'Immortals', 10) }),
          expect.objectContaining({ name: 'Necron Warriors', embarkTarget: entryOf(units, 'Ghost Ark') }),
        ]),
      )
    })

    const joinedOnly = (hosts: number) => ({
      ...base,
      units: [
        {
          key: 'u0',
          name: 'Overlord',
          points: 85,
          models: 1,
          group: 'character' as const,
          joined: [{ label: 'Leading', name: 'Immortals' }],
        },
        ...Array.from({ length: hosts }, (_, at) => ({
          key: `u${at + 1}`,
          name: 'Immortals',
          points: 70,
          models: 5,
          group: 'battleline' as const,
        })),
      ],
    })

    it('reads whom a character leads from its words where no other unit shares its host’s name', () => {
      const { text, units } = copied(joinedOnly(1))
      expect(text).toContain('Immortals (5 models, 70 pts)\n  + Overlord [Leader] (85 pts)\n')
      expect(units).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'Overlord', attachedToEntry: entryOf(units, 'Immortals') })]),
      )
    })

    it('leaves a character standing alone where its words could name either of two units', () => {
      const { text, units } = copied(joinedOnly(2))
      expect(text).not.toContain('+ Overlord')
      expect(units.find((unit) => unit.name === 'Overlord')?.attachedToEntry).toBeUndefined()
    })
  })

  it('names a Force Disposition by its ID until the reference data names it', () => {
    expect(sealedRosterText(sealed, 'Chaos Space Marines', () => undefined, '1.0.0')).toContain(
      '\nForce Disposition: recon · Borrowed detachment: Pactbound Zealots\n',
    )
  })

  it('copies a list sealed as text alone as it was sealed', () => {
    expect(sealedRosterText({ name: 'Pasted', text: 'As pasted\n' }, 'Space Marines', dispositionName, '1.0.0')).toBe('As pasted\n')
  })
})

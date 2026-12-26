import { describe, expect, it } from 'vitest'
import type { Roster } from './battle'
import { parseRosterSnapshot } from './commands'
import { fromBattleBaseText } from './battlebase'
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
        'Blood Tithe (920 Points)',
        '',
        'Chaos Space Marines',
        'Veterans of the Long War (2 Detachment Points)',
        'Force Disposition: Reconnaissance',
        'Borrowed detachment: Pactbound Zealots',
        'Strike Force (2,000 Points, budget 1,750)',
        '',
        'CHARACTERS',
        '',
        'Chaos Lord (90 Points)',
        '  • Warlord',
        '  • Leading: Legionaries',
        '  • Enhancement: Talisman of Burning Blood',
        '  • 1x Plasma pistol',
        '  • 1x Power fist',
        '',
        'Cultist Firebrand (50 Points)',
        '  • Joining: Chaos Lord',
        '',
        'BATTLELINE',
        '',
        'Legionaries (180 Points)',
        '  • Leader: Chaos Lord',
        '  • Mark of Khorne',
        '  • 1x Balefire tome',
        '  • 1x Aspiring Champion',
        '     ◦ 1x Plasma pistol',
        '  • 9x Legionary',
        '     ◦ 9x Boltgun',
        '',
        'DEDICATED TRANSPORTS',
        '',
        'Chaos Rhino (75 Points)',
        '',
        'Chaos Rhino (75 Points)',
        '  • Custom name: Second Wind',
        '',
        'OTHER DATASHEETS',
        '',
        'Daemon Prince (340 Points)',
        '  • Allegiance: Khorne',
        '  • 1x Hellforged weapons',
        '',
        'ALLIED UNITS',
        '',
        'Bloodletters (110 Points)',
        '  • Allied from: Chaos Daemons',
        '  • 10x Bloodletter',
        '     ◦ 10x Hellblade',
        '',
        'Exported with Praetorium.gg v1.0.0',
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
    const read = [alone, section].map((text) => fromBattleBaseText(text))
    expect(read[1]).toEqual(read[0])
    // Written in section order: the Lord, the Firebrand, the Legionaries, both Rhinos, the Prince, then the ally.
    expect(read[0]).toMatchObject({
      faction: 'Chaos Space Marines',
      detachment: 'Veterans of the Long War',
      disposition: 'Reconnaissance',
      limit: 1_750,
      sizeName: 'Strike Force',
      borrowedDetachment: 'Pactbound Zealots',
      native: true,
      units: [
        { name: 'Chaos Lord', warlord: true, attachedToEntry: 3 },
        { name: 'Cultist Firebrand', attachedToEntry: 1 },
        { name: 'Legionaries' },
        { name: 'Chaos Rhino', entry: 4 },
        { name: 'Chaos Rhino', entry: 5, nickname: 'Second Wind' },
        { name: 'Daemon Prince', allegiance: 'Khorne' },
        { name: 'Bloodletters', alliedFaction: 'Chaos Daemons' },
      ],
    })
    expect(read[0]!.units.flatMap((unit) => unit.unread ?? [])).toEqual([])
    // Where the Legionaries start stays their player's own, in a list sealed before plans too.
    expect(read[0]!.units.map((unit) => unit.embarkTarget)).toEqual(read[0]!.units.map(() => undefined))
    expect(read[0]).not.toHaveProperty('unread')
  })

  it('writes a list sealed before the readable text from its words and whole wargear', () => {
    expect(sealedRosterText(legacy, 'Space Marines', dispositionName, '1.0.0')).toBe(
      [
        'Iron Tide (450 Points)',
        '',
        'Space Marines',
        'Gladius Task Force (2 Detachment Points)',
        'Force Disposition: Reconnaissance',
        'Strike Force (2,000 Points)',
        '',
        'CHARACTERS',
        '',
        'Captain (80 Points)',
        '  • Warlord',
        '  • Leading: Intercessor Squad',
        '  • Enhancement: Artificer Armour',
        '  • 1x Master-crafted bolt rifle',
        '',
        'BATTLELINE',
        '',
        'Intercessor Squad (160 Points)',
        '  • Leader: Captain',
        '  • 10 models',
        '  • 9x Bolt rifle',
        '',
        'OTHER DATASHEETS',
        '',
        'Redemptor Dreadnought (210 Points)',
        '',
        'Exported with Praetorium.gg v1.0.0',
        '',
      ].join('\n'),
    )
  })

  describe('sealed before its units named whom they joined', () => {
    const base = { catalogueId: 'necrons', revision: 'r', limit: 2_000, detachment: null, disposition: null }
    const copied = (built: NonNullable<Roster['built']>) => {
      const text = sealedRosterText({ name: 'Old Guard', text: '', built }, 'Necrons', dispositionName, '1.0.0')
      return { text, units: fromBattleBaseText(text)?.units ?? [] }
    }
    const entryOf = (units: ReturnType<typeof copied>['units'], name: string, models?: number) =>
      units.find((unit) => unit.name === name && (models === undefined || unit.models === models))?.entry

    it('reads it from its frozen picks, past one that could not be built and a name two units share, never from its words', () => {
      const { text, units } = copied({
        ...base,
        picks: [
          { entryId: 'overlord', attachedTo: 3 },
          { entryId: 'immortals' },
          { entryId: 'retired' },
          { entryId: 'immortals' },
          { entryId: 'ark' },
          { entryId: 'cryptek' },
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
          // Words written by place: the skipped pick moved them onto a character its picks leave alone.
          {
            key: '4-cryptek',
            entryId: 'cryptek',
            name: 'Cryptek',
            points: 70,
            models: 1,
            group: 'character',
            joined: [{ label: 'Leading', name: 'Ghost Ark' }],
          },
        ],
      })
      expect(text).toContain('Overlord (85 Points)\n  • Leading: Immortals (2)\n')
      expect(text).not.toContain('Leading: Ghost Ark')
      expect(units).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'Overlord', attachedToEntry: entryOf(units, 'Immortals', 10) })]),
      )
      expect(units.find((unit) => unit.name === 'Cryptek')?.attachedToEntry).toBeUndefined()
    })
  })

  it('names a Force Disposition by its ID until the reference data names it', () => {
    expect(sealedRosterText(sealed, 'Chaos Space Marines', () => undefined, '1.0.0')).toContain(
      '\nForce Disposition: recon\nBorrowed detachment: Pactbound Zealots\n',
    )
  })

  it('copies a list sealed as text alone as it was sealed', () => {
    expect(sealedRosterText({ name: 'Pasted', text: 'As pasted\n' }, 'Space Marines', dispositionName, '1.0.0')).toBe('As pasted\n')
  })
})

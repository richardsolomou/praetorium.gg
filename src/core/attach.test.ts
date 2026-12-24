import { describe, expect, it } from 'vitest'
import { admitsHost, attachmentRefusals, beforeHostChoices, inArmy } from './attach'
import { attachedUnit } from './attachedUnits'

describe('the unit an attachment makes', () => {
  // A Leader and a supporting character on one bodyguard unit: all three are one
  // unit, so each of them counts the other two.
  const attached = [{}, { attachedTo: 0 }, { attachedTo: 0 }]

  it('counts the host and everything else joined to it', () => {
    expect(attachedUnit(attached, 1)).toEqual([0, 2])
    expect(attachedUnit(attached, 2)).toEqual([0, 1])
  })

  it('counts everything joined to a host, from the host', () => {
    expect(attachedUnit(attached, 0)).toEqual([1, 2])
  })

  it('leaves a unit standing on its own alone', () => {
    expect(attachedUnit([{}, { attachedTo: 0 }, {}], 2)).toEqual([])
  })

  // A Loyal Protector joins a Command Squad, which can then lead its bodyguard unit.
  const protected_ = [{}, { attachedTo: 0 }, { attachedTo: 1 }]

  it('counts a character joined to an attached character with the whole unit', () => {
    expect(attachedUnit(protected_, 2)).toEqual([0, 1])
  })

  it('counts a character joined to an attached character from the bodyguard', () => {
    expect(attachedUnit(protected_, 0)).toEqual([1, 2])
  })
})

it('admits a host whose condition the army or the unit meets through any one of its alternatives, and only then', () => {
  const attachment = {
    kind: 'leader' as const,
    targets: [],
    conditional: [
      { kind: 'leader' as const, targets: ['Chosen'], requires: [['raiders', 'zealots']] },
      { kind: 'leader' as const, targets: ['Termagants'], bearerKeywords: ['INFANTRY', 'MOUNTED'] },
      { kind: 'leader' as const, targets: ['Paladin Squad'], wargear: ['Terminator Armour', 'Cataphractii Armour'] },
    ],
  }
  expect([
    inArmy(attachment, new Set(['zealots']), ['Infantry'], ['Terminator Armour']).targets,
    inArmy(attachment, new Set(['warband']), ['Monster'], ['Power Armour']).targets,
  ]).toEqual([['Chosen', 'Termagants', 'Paladin Squad'], []])
})

describe('an attachment settled in its army', () => {
  const cultists = { kind: 'support' as const, targets: ['Cultist Mob'] }

  it('keeps its own role where it names hosts or keywords of its own, whatever role the conditions that hold give', () => {
    expect([
      inArmy({ kind: 'leader' as const, targets: ['Chosen'], conditional: [cultists] }, new Set()),
      inArmy({ kind: 'leader' as const, targets: [], keywords: ['BATTLELINE'], conditional: [cultists] }, new Set()),
    ]).toEqual([
      { kind: 'leader', targets: ['Chosen'] },
      { kind: 'leader', targets: [], keywords: ['BATTLELINE'] },
    ])
  })

  it("keeps its own role where it names no hosts and a condition of that role holds, taking only that condition's hosts", () => {
    const chosen = { kind: 'leader' as const, targets: ['Chosen'] }
    expect(inArmy({ kind: 'leader' as const, targets: [], conditional: [cultists, chosen] }, new Set())).toEqual({
      kind: 'leader',
      targets: ['Chosen'],
    })
  })

  it('admits hosts by keywords, or beside a keyword both units share, only through the conditions that name them', () => {
    const attachment = {
      kind: 'leader' as const,
      targets: ['Chosen'],
      conditional: [
        { kind: 'leader' as const, keywords: ['INFANTRY'], excludedKeywords: ['VEHICLE'] },
        { kind: 'leader' as const, targets: ['Legionaries'], keywords: ['CULTISTS'], shared: 'KHORNE' },
      ],
    }
    expect(inArmy(attachment, new Set())).toEqual({
      kind: 'leader',
      targets: ['Chosen'],
      holding: [{ keywords: ['INFANTRY'], excluded: ['VEHICLE'] }],
      sharing: [{ keyword: 'KHORNE', targets: ['Legionaries'], keywords: ['CULTISTS'] }],
    })
  })

  it('admits, before a host is fielded, the keywords a shared condition names though it names no hosts', () => {
    const settled = inArmy(
      {
        kind: 'leader' as const,
        targets: ['Chosen'],
        conditional: [
          { kind: 'leader' as const, keywords: ['CULTISTS'], shared: 'KHORNE' },
          { kind: 'leader' as const, targets: ['Legionaries'], shared: 'SLAANESH' },
        ],
      },
      new Set(),
    )
    expect([settled, beforeHostChoices(settled)]).toEqual([
      {
        kind: 'leader',
        targets: ['Chosen'],
        sharing: [
          { keyword: 'KHORNE', targets: [], keywords: ['CULTISTS'] },
          { keyword: 'SLAANESH', targets: ['Legionaries'] },
        ],
      },
      { kind: 'leader', targets: ['Chosen', 'Legionaries'], holding: [{ keywords: ['CULTISTS'] }] },
    ])
  })

  it('admits, before its army is known, a host holding every keyword a condition names and none it excludes', () => {
    const conditional = [{ kind: 'leader' as const, keywords: ['IMPERIUM', 'INFANTRY'], excludedKeywords: ['VEHICLE'] }]
    const inquisitor = { kind: 'leader' as const, targets: [], conditional }
    expect([
      admitsHost(inquisitor, 'Cadian Shock Troops', ['Faction: Imperium', 'Infantry']),
      admitsHost(inquisitor, 'Sentinels', ['Imperium', 'Infantry', 'Vehicle']),
      admitsHost(inquisitor, 'Boyz', ['Infantry']),
    ]).toEqual([true, false, false])
  })
})

describe('why a unit may not join a host, as the attach menus ask', () => {
  const leader = (name: string, keywords?: string[], more: object = {}) => ({
    name,
    attachment: { kind: 'leader' as const, targets: ['Boyz'], ...more },
    ...(keywords ? { keywords } : {}),
  })
  const boyz = (limits: object = {}) => ({
    name: 'Boyz',
    attachment: null,
    attachmentLimits: { leader: 1, support: 1, categories: {}, ...limits },
  })
  const joining = (name: string, keywords: string[], ...joins: object[]) => ({
    name,
    keywords,
    attachment: { kind: 'support' as const, targets: [], joins: joins.length ? joins : [{ anyHost: true as const }] },
  })
  const warriors = { name: 'Necron Warriors', attachment: null }

  it("raises only its own role's limit, and refuses two of the same Leader only where a raise makes the room", () => {
    const warboss = leader('Warboss')
    expect([
      attachmentRefusals(leader('Big Mek'), boyz({ raises: [{ kind: 'support', maximum: 2, when: [] }] }), [warboss]),
      attachmentRefusals(leader('Warboss'), boyz({ leader: 2, raises: [{ kind: 'leader', maximum: 2, when: [] }] }), [warboss]),
    ]).toEqual([[{ rule: 'full', limit: 1, holder: warboss }], []])
  })

  it('leads beside the other Leader its record names, by any name or keyword it gives, on any bodyguard it names', () => {
    const mek = (beside: object) => leader('Big Mek', undefined, { besideAnother: [{ targets: ['Gretchin', 'Boyz'], ...beside }] })
    const judge = (beside: object, partner = leader('Warboss', ['Character'])) => attachmentRefusals(mek(beside), boyz(), [partner])
    expect([
      judge({}),
      judge({ besideNames: ['Warboss'] }),
      judge({ besideKeywords: ['PSYKER', 'CHARACTER'] }),
      judge({ besideNames: ['Weirdboy'] }, leader('Warboss')),
    ]).toEqual([[], [], [], [{ rule: 'full', limit: 1, holder: leader('Warboss') }]])
  })

  it('counts against a keyword limit only the Leaders and Support units holding every keyword, for a unit holding every one', () => {
    const limited = boyz({ leader: 3, keywordLimits: [{ keywords: ['CHARACTER', 'COMMAND SQUAD'], maximum: 1 }] })
    const both = ['Character', 'Command Squad']
    expect([
      attachmentRefusals(leader('Castellan', ['Character']), limited, [leader('Command Squad', both)]),
      attachmentRefusals(leader('Command Squad', both), limited, [leader('Castellan', ['Character'])]),
      attachmentRefusals(leader('Command Squad', both), limited, [joining('Gretchin', both)]),
      attachmentRefusals(leader('Command Squad', both), limited, [leader('Command Squad', both)]),
    ]).toEqual([[], [], [], [{ rule: 'category', name: 'Character Command Squad', maximum: 1 }]])
  })

  it('counts against a category limit only the attached units the category names', () => {
    const painboy = { name: 'Painboy', attachment: { kind: 'support' as const, targets: ['Boyz'] }, attachmentCategories: ['id:painboy'] }
    const limited = boyz({ categories: { 'id:painboy': { name: 'Painboy', maximum: 1 } } })
    expect([
      attachmentRefusals(painboy, limited, [leader('Warboss')]),
      attachmentRefusals(painboy, limited, [{ ...leader('Mad Dok'), attachmentCategories: ['id:painboy'] }]),
    ]).toEqual([[], [{ rule: 'category', name: 'Painboy', maximum: 1 }]])
  })

  it('joins a host its join names only where the host is one of the units its record says that name stands for', () => {
    const wraiths = {
      name: 'Canoptek Wraiths',
      attachment: {
        kind: 'support' as const,
        targets: [],
        joins: [{ targets: ['Necron Warriors'] }],
        hostUnits: { 'necron warriors': ['necrons.warriors'] },
      },
    }
    expect([
      attachmentRefusals(wraiths, { ...warriors, vsUnit: 'necrons.warriors' }, []),
      attachmentRefusals(wraiths, { ...warriors, vsUnit: 'other.warriors' }, []),
    ]).toEqual([[], [{ rule: 'host' }]])
  })

  it('joins as part of a host only once a Leader or Support unit there holds every keyword its join asks for', () => {
    const thralls = joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, ledBy: ['CRYPTEK', 'CHARACTER'] })
    const cryptek = {
      name: 'Cryptek',
      keywords: ['Cryptek', 'Character'],
      attachment: { kind: 'support' as const, targets: ['Necron Warriors'] },
    }
    expect([
      attachmentRefusals(thralls, warriors, [], [{ ...cryptek, keywords: ['Cryptek'] }]),
      attachmentRefusals(thralls, warriors, [], [joining('Canoptek Scarabs', cryptek.keywords), { ...cryptek, attachment: null }]),
      attachmentRefusals(thralls, warriors, [], [cryptek]),
    ]).toEqual([[{ rule: 'leaderless' }], [{ rule: 'leaderless' }], []])
  })

  it('keeps out a unit that a joined unit shuts out by one keyword either names, unless another of its joins is clear', () => {
    const crawlers = joining(
      'Tomb Crawlers',
      ['Tomb Crawlers'],
      { anyHost: true },
      { targets: ['Necron Warriors'], exclusive: ['SCARABS'] },
    )
    expect([
      attachmentRefusals(
        joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, exclusive: ['TOMB CRAWLERS', 'WRAITHS'] }),
        warriors,
        [crawlers],
      ),
      attachmentRefusals(joining('Canoptek Scarabs', ['Scarabs']), warriors, [crawlers]),
      attachmentRefusals(
        joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, exclusive: ['TOMB CRAWLERS'] }, { targets: ['Necron Warriors'] }),
        warriors,
        [crawlers],
      ),
    ]).toEqual([[{ rule: 'exclusive', holder: crawlers }], [{ rule: 'exclusive', holder: crawlers }], []])
  })

  it('refuses a joining unit whose datasheet allows no attachments, beside a host none of its joins names', () => {
    const gretchin = { ...joining('Gretchin', ['Gretchin'], { targets: ['Boyz'] }), unattachable: true as const }
    expect([attachmentRefusals(gretchin, boyz(), []), attachmentRefusals(gretchin, warriors, [])]).toEqual([
      [{ rule: 'unattachable' }],
      [{ rule: 'host' }, { rule: 'unattachable' }],
    ])
  })
})

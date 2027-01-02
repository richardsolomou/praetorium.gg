import { describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from './catalogueIndex'
import type { RosterPick } from '../core/roster'
import {
  buildPick,
  savedVersionOf,
  savedVersionsRead,
  vsOwnSelections,
  vsPickFieldedKeywordsFor,
  vsPickKeywords,
  vsPickModelKeywords,
  vsPickPrices,
  vsPickSheetKeywords,
  vsPickShelfReadFor,
} from './vsDataBuild'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { textFactsOfVsData } from './vsDataEffects'
import { vsRosterData } from './vsDataLegality'
import { onRoster } from '../server/catalogue.fixtures'
import { record, releaseOf } from '../core/vsRecord.fixtures'
import { keywordName } from '../core/text'

const vsRoster = vsRosterData(
  releaseOf({
    faction: { host: record('Host', {}) },
    unit: { 'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20] }) },
    model: {
      'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {} }),
      'host.mob.boss': record('Boss', { unit: 'host.mob', min: 0, max: 1, wargear: {}, keywords: ['CHARACTER'] }),
    },
  }),
  { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
  null,
  () => 'Mob',
)
const built = (models?: number, vs?: RosterPick['vs']) =>
  buildPick(
    onRoster({ revision: 'test-revision', detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
    { entryId: 'bs-mob', models, ...(vs ? { vs } : {}) },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
  )

describe('a VS pick moved into this rules version', () => {
  it('builds by VS Data where the version holds its models', () =>
    expect(built(undefined, { models: { 'host.mob.grunt': 10 }, options: {} })!.vs).toBeDefined())
})

describe('a VS pick’s keywords', () => {
  const keywordsOf = (models: Record<string, number>) =>
    vsPickKeywords(
      onRoster({ revision: 'test-revision', detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
      { catalogueId: 'bs-host', detachmentIds: [], limit: 2000 },
      [{ entryId: 'bs-mob', vs: built(undefined, { models, options: {} })!.vs }],
      0,
    )

  it('take a fielded model’s own', () => expect(keywordsOf({ 'host.mob.grunt': 9, 'host.mob.boss': 1 })).toContain('Character'))

  it('leave out those of a model it does not field', () => expect(keywordsOf({ 'host.mob.grunt': 10 })).not.toContain('Character'))

  it('hold a keyword only some models have on those models', () =>
    expect(
      vsPickModelKeywords(
        onRoster({ revision: 'test-revision', detachments: new Map() }, vsRoster) as unknown as LoadedCatalogue,
        built(undefined, { models: { 'host.mob.grunt': 9, 'host.mob.boss': 1 }, options: {} })!.vs,
      ),
    ).toEqual([{ models: ['Boss'], keywords: ['Character'] }]))
})

describe('a VS pick holding an upgrade that removes a keyword', () => {
  const mounted = {
    ...vsRosterData(
      releaseOf({
        faction: { host: record('Host', {}) },
        unit: {
          'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20], wargear: { 'host.mob.steed': 1 } }),
        },
        model: { 'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {}, keywords: ['INFANTRY'] }) },
        wargear: { 'host.mob.steed': record('Steed', { rules: ['host.mob.ride'] }) },
      }),
      { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
      null,
      () => 'Mob',
    ),
    facts: {
      'ability:host.mob.ride': textFactsOfVsData({
        removes: { keywords: [{ keyword: 'INFANTRY', to: 'unit' }] },
        grants: { keywords: [{ keyword: 'MOUNTED', to: 'unit' }] },
      }),
    },
  }
  const loaded = onRoster({ revision: 'test-revision', detachments: new Map() }, mounted) as unknown as LoadedCatalogue
  const vs = buildPick(
    loaded,
    { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
    { catalogueId: 'bs-host', detachmentIds: [] },
    {},
  )!.vs

  it('loses it on its models too', () => expect(vsPickModelKeywords(loaded, vs)).toEqual([]))

  it('loses the keyword', () =>
    expect(
      vsPickKeywords(loaded, { catalogueId: 'bs-host', detachmentIds: [], limit: 2000 }, [{ entryId: 'bs-mob', vs }], 0),
    ).not.toContain('Infantry'))
})

describe('a VS pick holding a rule that lets it join units', () => {
  // The Mob's Steed gives the rule; a release's facts name the units it joins and, as Murdermind does, the role.
  const holding = (attachment: Record<string, unknown>) => {
    const loaded = onRoster(
      { revision: 'test-revision', detachments: new Map() },
      {
        ...vsRosterData(
          releaseOf({
            faction: { host: record('Host', {}) },
            unit: {
              'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [10, 20], wargear: { 'host.mob.steed': 1 } }),
            },
            model: { 'host.mob.grunt': record('Grunt', { unit: 'host.mob', min: 10, max: 20, wargear: {}, keywords: ['INFANTRY'] }) },
            wargear: { 'host.mob.steed': record('Steed', { rules: ['host.mob.ride'] }) },
          }),
          { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob' }, enhancements: {} },
          null,
          () => 'Mob',
        ),
        facts: { 'ability:host.mob.ride': textFactsOfVsData({ attachment }) },
      },
    ) as unknown as LoadedCatalogue
    const vs = buildPick(
      loaded,
      { entryId: 'bs-mob', vs: { models: { 'host.mob.grunt': 10 }, options: {} } },
      { catalogueId: 'bs-host', detachmentIds: [] },
      {},
    )!.vs
    return vsOwnSelections(loaded, 'bs-mob', vs)?.claims?.()
  }

  it('claims the units a supports rule names in the support role', () =>
    expect(holding({ units: ['Ember Drones'], role: 'supports' })).toEqual([
      { kind: 'support', claim: { names: ['Ember Drones'], kind: 'support' } },
    ]))

  it('claims the units a leads rule names as their Leader', () =>
    expect(holding({ units: ['Ember Drones'], role: 'leads' })).toEqual([
      { kind: 'leader', claim: { names: ['Ember Drones'], kind: 'leader' } },
    ]))
})

describe('a roster unit only VS Data defines', () => {
  const beasts = vsRosterData(
    releaseOf({
      faction: { host: record('Host', {}) },
      unit: { 'host.beast': record('Beast', { faction: 'host', keywords: ['MONSTER'], sizes: [1] }) },
      model: { 'host.beast.beast': record('Beast', { unit: 'host.beast', min: 1, max: 1, wargear: {} }) },
    }),
    { books: { 'bs-host': 'host' }, detachments: {}, units: {}, enhancements: {} },
    null,
    () => 'Beast',
  )
  const fielded = rosterDatasheetSelections(
    { revision: 'test-revision', vsRoster: beasts, detachments: new Map() } as unknown as LoadedCatalogue,
    {
      catalogueId: 'bs-host',
      detachmentIds: [],
      picks: [{ entryId: 'vs:host.beast', vs: { models: { 'host.beast.beast': 1 }, options: {} } }],
    },
  )

  // It has no catalogue tree, so it stands in the roster by its own ID, which the simulator fields it from (`vsOnlySheet`).
  it('keeps its place in the list, standing by its own ID', () =>
    expect([fielded.unitSelections.map((unit) => [unit.pickIndex, unit.selectionIndex]), fielded.selections]).toEqual([
      [[0, 0]],
      [{ id: 'vs:host.beast' }],
    ]))
})

describe('a list holding a pick kept in the rules version it was saved in', () => {
  // The earlier release fielded the Mob as a VETERAN model the current one has retired, so only that release holds a pick of
  // it. Each makes a Mob BATTLELINE while the Boss is the Warlord, charges more for a second Mob, and prices the Boss its own;
  // only the earlier one's facts let the Mob's Banner join it to the Boss.
  const boss = 'host.boss.boss'
  const tiers = (...points: number[]) =>
    points.map((cost, copy) => ({
      copies: { from: copy + 1, ...(copy < points.length - 1 ? { to: copy + 1 } : {}) },
      costs: [{ models: 1, points: cost }],
    }))
  const release = (update: string, model: string, keywords: string[], mob: number[], chief: number) =>
    vsRosterData(
      {
        release: update,
        rulesVersion: { edition: '11th', update },
        unavailable: [],
        points: [
          {
            id: update,
            factions: [
              {
                id: 'host',
                detachments: [],
                units: [
                  { id: 'host.mob', name: 'Mob', tiers: tiers(...mob) },
                  { id: 'host.boss', name: 'Boss', tiers: tiers(chief) },
                ],
              },
            ],
          },
        ],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: {
            'host.mob': record('Mob', {
              faction: 'host',
              keywords,
              sizes: [1],
              wargear: { 'host.mob.banner': 1 },
              conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { warlord: boss } }],
            }),
            'host.boss': record('Boss', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
          },
          model: {
            [`host.mob.${model}`]: record(model, { unit: 'host.mob', min: 1, max: 1, wargear: {} }),
            [boss]: record('Boss', { unit: 'host.boss', min: 1, max: 1, wargear: {} }),
          },
          wargear: { 'host.mob.banner': record('Banner', { rules: ['host.mob.oath'] }) },
        },
      },
      { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-mob': 'host.mob', 'bs-boss': 'host.boss' }, enhancements: {} },
      null,
      (id) => ({ 'bs-mob': 'Mob', 'bs-boss': 'Boss' })[id],
    )
  const earlier = {
    ...release('earlier', 'veteran', ['INFANTRY', 'VETERAN'], [90, 120], 60),
    facts: { 'ability:host.mob.oath': textFactsOfVsData({ attachment: { units: ['Boss'], role: 'supports' } }) },
  }
  const loaded = onRoster(
    { revision: 'test-revision', detachments: new Map(), vsRosterIn: (version: string) => (version === 'earlier' ? earlier : null) },
    release('current', 'trooper', ['INFANTRY'], [80, 100], 50),
  ) as unknown as LoadedCatalogue
  const list = { catalogueId: 'bs-host', detachmentIds: [] as string[] }
  const roster = { ...list, limit: 2000 }
  const pickOf = (entryId: string, model: string, more: Partial<RosterPick> = {}): RosterPick => ({
    entryId,
    vs: { models: { [model]: 1 }, options: {}, ...(entryId === 'bs-boss' ? { warlord: boss } : {}) },
    ...more,
  })
  const kept = pickOf('bs-mob', 'host.mob.veteran', { rulesVersion: 'earlier' })
  const listed = (pick: RosterPick) => ({ entryId: pick.entryId, vs: buildPick(loaded, pick, list, {})!.vs })
  const keptUnit = listed(kept)
  const units = [keptUnit, listed(pickOf('bs-mob', 'host.mob.trooper')), listed(pickOf('bs-boss', boss))]

  it('prices each pick in its own release, the kept one counting as a copy of its datasheet in the current one', () =>
    expect(Object.fromEntries(vsPickPrices(loaded, roster, units))).toEqual({ 0: 90, 1: 100, 2: 50 }))

  // Its release's keywords, with the BATTLELINE a Warlord of another release gives it; the shelf reads its release's picks alone.
  it('reads a pick’s keywords in its own release, seeing a Warlord any release built', () => {
    const fielded = vsPickFieldedKeywordsFor(loaded, roster, units)
    const holds = (keywords: readonly string[] | null | undefined) =>
      ['Veteran', 'Battleline'].map((keyword) => keywords?.includes(keyword))
    expect([
      holds(fielded(0)),
      holds(fielded(1)),
      holds(vsPickSheetKeywords(loaded, list, units, 0)?.given),
      holds(vsPickShelfReadFor(loaded, roster, units)(0)?.keywords.map(keywordName)),
    ]).toEqual([
      [true, true],
      [false, true],
      [false, true],
      [true, false],
    ])
  })

  it('claims the units a kept pick joins by its own release’s rules', () =>
    expect(vsOwnSelections(loaded, 'bs-mob', keptUnit.vs)?.claims?.()).toEqual([
      { kind: 'support', claim: { names: ['Boss'], kind: 'support' } },
    ]))

  it('names a saved rules version to read only for a pick the current one does not hold', () =>
    expect(savedVersionsRead(loaded, list, [kept, pickOf('bs-mob', 'host.mob.trooper', { rulesVersion: 'older' })])).toEqual(
      new Set(['earlier']),
    ))

  // A device reads a version's part only once a list needs it.
  it('asks again for a rules version the host had not read, and reads each version', () => {
    let read = false
    const device = { ...loaded, vsRosterIn: (version: string) => (version === 'older' || read ? earlier : null) }
    const before = [savedVersionOf(device, 'earlier')?.vsRoster, savedVersionOf(device, 'older')?.vsRoster]
    read = true
    expect([...before, savedVersionOf(device, 'earlier')?.vsRoster]).toEqual([undefined, earlier, earlier])
  })
})

describe('a VS pick holding wargear this release retired', () => {
  // It is built as its datasheet's first pick, keeping what the player chose beyond its wargear where this release holds it.
  const daemon = vsRosterData(
    releaseOf({
      faction: { host: record('Host', {}) },
      allegiance: { 'host.wrath': record('Wrath'), 'host.change': record('Change') },
      unit: {
        'host.daemon': record('Daemon', {
          faction: 'host',
          keywords: ['MONSTER'],
          sizes: [1],
          allegiances: [{ choices: ['host.wrath', 'host.change'] }],
        }),
      },
      model: { 'host.daemon.daemon': record('Daemon', { unit: 'host.daemon', min: 1, max: 1, wargear: {} }) },
    }),
    { books: { 'bs-host': 'host' }, detachments: {}, units: { 'bs-daemon': 'host.daemon' }, enhancements: {} },
    null,
    () => 'Daemon',
  )
  const rebuilt = (vs: Partial<NonNullable<RosterPick['vs']>>, more: Partial<RosterPick> = {}) => {
    const unit = buildPick(
      onRoster({ revision: 'test-revision', detachments: new Map() }, daemon) as unknown as LoadedCatalogue,
      {
        entryId: 'bs-daemon',
        vs: { models: { 'host.daemon.daemon': 1 }, options: { 'host.daemon.retired': { 'host.daemon.axe': 1 } }, ...vs },
        ...more,
      },
      { catalogueId: 'bs-host', detachmentIds: [] },
      {},
    )?.vs?.unit
    return unit && [unit.unit, unit.allegiance, unit.warlord, unit.enhancement]
  }

  it('keeps the allegiance it swore where the datasheet still offers it', () =>
    expect(rebuilt({ allegiance: 'host.change' })).toEqual(['host.daemon', 'host.change', undefined, undefined]))

  it('drops a Warlord model and an Enhancement this release no longer holds', () =>
    expect(rebuilt({ warlord: 'host.daemon.retired', enhancement: 'host.retired-relic' })).toEqual([
      'host.daemon',
      undefined,
      undefined,
      undefined,
    ]))

  // Pricing keeps it as saved, as a device that holds only its list's own rules version does.
  it('builds nothing for one saved in a rules version this host cannot read', () =>
    expect(rebuilt({}, { rulesVersion: 'earlier' })).toBeUndefined())
})

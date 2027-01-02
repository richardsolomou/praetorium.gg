import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import retiredIds from '../../catalogue/retired-ids.json' with { type: 'json' }
import rosterMigrations from '../../catalogue/roster-migrations.json' with { type: 'json' }
import type { RosterPick } from './roster'
import {
  currentCatalogueId,
  currentCatalogueFamilyId,
  currentDetachmentId,
  currentEntryId,
  currentRosterIds,
  picksForRulesVersion,
} from './retiredCatalogueIds'
import { historyList } from './historyIds'
import { retiredIdsSchema, rosterMigrationsSchema } from './retiredIdsSchema'

const ultramarines = { retired: 'a603-5039-f08d-e841', current: '4029-9237-e8db-af55' }
const spaceMarines = { retired: 'e0af-67df-9d63-8fb8', current: 'e0af-67df-9d63-8fb7' }
const gladius = { retired: 'profile-detachment-option-a603-5039-f08d-e841-f367-3240-47c1-7e1a', current: 'd2dc-693e-b491-b16d' }
const calgar = { retired: 'profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9', current: '984d-c25b-86dd-9970' }
const intercessors = { retired: 'profile-unit-e0af-67df-9d63-8fb8-34c7-75dd-fcff-ec94', current: '85b1-eb9a-17a6-e5be' }
const captain = { retired: 'profile-unit-e0af-67df-9d63-8fb8-024a-3fea-7765-4e82', current: '91e3-a419-8c58-98f5' }
const captainWeapon = { retired: 'e038-1d97-3bd5-d639', current: 'ccdb-b984-df14-9b54/c6aa-b3a5-4ff3-e0d3/1591-a4ae-50fb-3c21' }
const powerFist = { retired: '1e33-9a19-2d1c-418f', current: '667f-2fe-d8c8-c6f7' }
const masterCrafted = { retired: '7f6a-be5f-6a19-acf4', current: 'e77-5303-12ad-cbde' }
const warlord = { retired: 'profile-warlord-e0af-67df-9d63-8fb8-024a-3fea-7765-4e82', current: 'a89c-b01e-ffab-8ebb' }
const unmatchedOption = 'retired-group'

describe('retired catalogue ids', () => {
  it('holds only what its readers expect', () => {
    expect(retiredIdsSchema.safeParse(retiredIds).error).toBeUndefined()
    expect(rosterMigrationsSchema.safeParse(rosterMigrations).error).toBeUndefined()
  })

  it('groups an archived faction with its verified replacement for rules conversion', () => {
    expect(currentCatalogueFamilyId(`earlier~${ultramarines.retired}`)).toBe(ultramarines.current)
  })

  it('converts generated Marine entries and allied books to their verified current identities', () => {
    expect(
      picksForRulesVersion(
        [
          { entryId: calgar.retired },
          { entryId: intercessors.retired, catalogueId: `earlier~${spaceMarines.retired}`, models: 10, attachedTo: 0 },
        ],
        ultramarines.current,
      ),
    ).toEqual([
      { entryId: calgar.current },
      { entryId: intercessors.current, catalogueId: spaceMarines.current, models: 10, attachedTo: 0 },
    ])
  })

  it('carries VS Data IDs with a retired datasheet to its replacement, for the reader to check there', () => {
    const vs = { models: { 'space-marines.marneus-calgar.marneus-calgar': 1 }, options: {} }
    expect(picksForRulesVersion([{ entryId: calgar.retired, vs }], ultramarines.current)[0]?.vs).toEqual(vs)
  })

  it('keeps the retained rules version a pick by VS Data IDs was saved in when its list converts', () => {
    const vs = { models: { 'space-marines.marneus-calgar.marneus-calgar': 1 }, options: {} }
    expect(
      picksForRulesVersion<RosterPick>([{ entryId: calgar.retired, vs }], ultramarines.current, `earlier~${ultramarines.retired}`)[0]
        ?.rulesVersion,
    ).toBe('earlier')
  })

  it('maps a retired Marine codex book to its current book', () => {
    expect(currentCatalogueId(ultramarines.retired)).toBe(ultramarines.current)
  })

  it('maps a retired detachment to the current detachment of the same name', () => {
    expect(currentDetachmentId(gladius.retired)).toBe(gladius.current)
  })

  it('maps a retired datasheet to the current datasheet of the same name', () => {
    expect(currentEntryId(calgar.retired)).toBe(calgar.current)
  })

  it('reads a unit saved by its VS Data ID before a datasheet stood for it as that datasheet', () => {
    expect(currentEntryId('vs:space-marines.captain-on-bike-legends')).toBe('3497-256c-f286-a424')
  })

  it('keeps an id that has no verified current equivalent', () => {
    expect(currentEntryId('retired-entry')).toBe('retired-entry')
  })

  it('keeps a current id', () => {
    expect(currentCatalogueId(ultramarines.current)).toBe(ultramarines.current)
  })

  it('moves the choices, spreads and Warlord toggle that match one to one', () => {
    const [pick] = currentRosterIds({
      catalogueId: spaceMarines.retired,
      detachmentIds: [],
      picks: [
        {
          entryId: captain.retired,
          choices: { [captainWeapon.retired]: powerFist.retired },
          spreads: { [captainWeapon.retired]: { [masterCrafted.retired]: 1 } },
          toggles: { [warlord.retired]: 1 },
        },
      ],
    }).picks
    expect(pick).toEqual({
      entryId: captain.current,
      choices: { [captainWeapon.current]: powerFist.current },
      spreads: { [captainWeapon.current]: { [masterCrafted.current]: 1 } },
      toggles: { [warlord.current]: 1 },
    })
  })

  it('keeps a choice without a one-to-one match for pricing to report', () => {
    const [pick] = currentRosterIds({
      catalogueId: spaceMarines.retired,
      detachmentIds: [],
      picks: [{ entryId: captain.retired, choices: { [unmatchedOption]: 'retired-option' }, toggles: { 'retired-toggle': 1 } }],
    }).picks
    expect(pick).toEqual({
      entryId: captain.current,
      choices: { [unmatchedOption]: 'retired-option' },
      toggles: { 'retired-toggle': 1 },
    })
  })

  it('leaves a roster without retired ids unchanged', () => {
    const roster = { catalogueId: 'necrons', detachmentIds: ['awakened'], borrowedDetachmentId: null, picks: [{ entryId: 'warriors' }] }
    expect(currentRosterIds(roster)).toEqual(roster)
  })

  it('moves a roster on a folded MFM 1.5 version to the current rules, keeping a removed choice to reselect', () => {
    const roster = {
      catalogueId: 'current-rosters~470a-6daa-9014-12df',
      detachmentIds: ['9d23-833a-17cb-2d7d'],
      picks: [{ entryId: '3c0a-10a9-8f84-26a3', models: 5, spreads: { 'd0cd-b8dc-82e-5eb8': { '5173-cc7b-b53a-514': 2 } } }],
    }
    expect(currentRosterIds(roster)).toEqual({ ...roster, catalogueId: '470a-6daa-9014-12df' })
  })

  it('moves a Marine roster on MFM 1.5 to the current rules', () => {
    expect(currentRosterIds({ catalogueId: 'marine-points-1013~470a-6daa-9014-12df', detachmentIds: [] }).catalogueId).toBe(
      '470a-6daa-9014-12df',
    )
  })

  it.each([undefined, 0])('moves a Custodes preview roster last saved at %s to the current codex', (updatedAt) => {
    expect(currentRosterIds({ catalogueId: 'custodes-11e~1f19-6509-d906-ca10', detachmentIds: [], updatedAt }).catalogueId).toBe(
      '1f19-6509-d906-ca10',
    )
  })

  it('reads a list a sealed event froze on the Custodes preview on the current codex', () => {
    expect(historyList({ catalogueId: 'custodes-11e~1f19-6509-d906-ca10', detachmentIds: [] }).catalogueId).toBe('1f19-6509-d906-ca10')
  })

  // The five books 1.6 advertised, and Agents of the Imperium, which it served only as an ally and whose units a battle opens alone.
  it.each([
    '2261-79a5-19d9-1668',
    '470a-6daa-9014-12df',
    '4ef9-15ce-e3e6-36de',
    'e0af-67df-9d63-8fb7',
    '1f19-6509-d906-ca10',
    'b00-cd86-4b4c-97ba',
  ])('reads a list, link or battle army on MFM 1.6 for book %s on the current rules', (book) => {
    expect([currentRosterIds, historyList].map((read) => read({ catalogueId: `mfm-1-6~${book}`, detachmentIds: [] }).catalogueId)).toEqual([
      book,
      book,
    ])
  })

  it('moves an allied pick on MFM 1.6 with its roster, whether or not the fold names its book', () => {
    const roster = {
      catalogueId: 'mfm-1-6~1f19-6509-d906-ca10',
      detachmentIds: [],
      picks: [{ entryId: 'allied-unit', models: 1, catalogueId: 'mfm-1-6~allied-book' }],
    }
    expect([currentRosterIds, historyList].map((read) => read(roster).picks?.[0]?.catalogueId)).toEqual(['allied-book', 'allied-book'])
  })

  it('moves an index Custodes roster on MFM 1.5 to the current codex', () => {
    expect(currentRosterIds({ catalogueId: 'marine-points-1013~1f19-6509-d906-ca10', detachmentIds: [] }).catalogueId).toBe(
      '1f19-6509-d906-ca10',
    )
  })
})

describe('the frozen BSData ID maps', () => {
  // `catalogue/retired-ids.json` and `catalogue/roster-migrations.json` are the permanent bridge for the BSData IDs that
  // links, exchange codes, battle commands, sealed entries and unit loadouts still hold. The BSData pins no longer move, so
  // no new BSData ID can need a move: an ID VS Data changes moves through its identity's `replacedBy`. Each move is pinned
  // by where it reads from (its map, source, book, Detachment, datasheet, and choice key with the saved option), so
  // correcting where an existing move leads stays possible, and any other move, even of an ID listed elsewhere, is refused.
  it('make no move they did not already make', () => {
    type Sheet = {
      choices?: Record<string, Record<string, unknown>>
      toggles?: Record<string, unknown>
      fixedChoices?: Record<string, string[]>
    }
    type Source = { catalogues: Record<string, unknown>; detachments: Record<string, unknown>; datasheets: Record<string, Sheet> }
    const moves = Object.entries({ retiredIds, rosterMigrations } as Record<string, Record<string, Source>>).flatMap(([map, sources]) =>
      Object.entries(sources).flatMap(([name, source]) => {
        const at = (...path: string[]) => [map, name, ...path].join(' ')
        return [
          ...Object.keys(source.catalogues).map((id) => at('book', id)),
          ...Object.keys(source.detachments).map((id) => at('detachment', id)),
          ...Object.entries(source.datasheets).flatMap(([sheet, moved]) => [
            at('datasheet', sheet),
            ...Object.entries(moved.choices ?? {}).flatMap(([key, options]) =>
              Object.keys(options).map((id) => at('choice', sheet, key, id)),
            ),
            ...Object.keys(moved.toggles ?? {}).map((key) => at('toggle', sheet, key)),
            ...Object.entries(moved.fixedChoices ?? {}).flatMap(([key, ids]) => ids.map((id) => at('fixed', sheet, key, id))),
          ]),
        ]
      }),
    )
    const sorted = moves.toSorted()
    expect({ count: sorted.length, moves: createHash('sha256').update(JSON.stringify(sorted)).digest('hex') }).toEqual({
      count: 877,
      moves: '515447fc1e71c1187bad21024397d8d03b3b9618a0feb515f4d789930e8040ca',
    })
  })
})

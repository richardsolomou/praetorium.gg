import { describe, expect, it } from 'vitest'
import { REPLAY_BATCH_SIZE } from '../contracts/battles'
import { TERRAIN_GEOMETRY_VERSION } from '../contracts/terrainReference'
import {
  battleReplayBatchSchema,
  createBattleSchema,
  createSealedEventBattleSchema,
  createHiddenListGameSchema,
  createSealedEventSchema,
  sealedEventBattleOptionsSchema,
  priceSchema,
  datasheetSchema,
  detachmentRulesSchema,
  factionSchema,
  favouriteDetachmentSchema,
  saveRosterSchema,
  savedRosterDatasheetSchema,
  submitSchema,
  terrainReferencesSchema,
  unitsSchema,
  updateSealedEventSchema,
} from '../contracts/schemas'
import { currentBattleDetachmentIds } from '../core/retiredCatalogueIds'

it.each([
  ['accepts a full', REPLAY_BATCH_SIZE, true],
  ['rejects an empty', 0, false],
  ['rejects an oversized', REPLAY_BATCH_SIZE + 1, false],
])('%s replay batch', (_, size, accepted) => {
  const seqs = Array.from({ length: size }, (_unused, index) => index + 1)
  expect(battleReplayBatchSchema.safeParse({ token: 'battle', seqs }).success).toBe(accepted)
})

describe('terrain reference input', () => {
  it('accepts the geometry cache version the client sends and keeps unversioned clients valid', () => {
    const legacy = { matchupIds: ['take-vs-purge'] }
    expect(
      [undefined, 8, TERRAIN_GEOMETRY_VERSION, TERRAIN_GEOMETRY_VERSION + 1].map(
        (geometryVersion) => terrainReferencesSchema.safeParse({ ...legacy, geometryVersion }).success,
      ),
    ).toEqual([true, true, true, false])
  })
})

describe('battle creation input', () => {
  it('keeps the legacy opponent-only payload valid', () => {
    expect(createBattleSchema.parse({ opponentId: 'bob' })).toEqual({
      opponentId: 'bob',
      missionPackId: null,
      casual: false,
      manual: false,
    })
  })

  it('requires an explicit casual confirmation to bypass a sealed event match', () => {
    expect(createBattleSchema.parse({ opponentId: 'bob', casual: true }).casual).toBe(true)
    expect(sealedEventBattleOptionsSchema.parse({ opponentIds: ['bob', 'carol'], allyId: 'dave' })).toEqual({
      opponentIds: ['bob', 'carol'],
      allyId: 'dave',
    })
  })

  it.each([
    ['seats an ally beside the opener, facing one opponent', { opponentIds: ['bob'], allyId: 'carol' }, true],
    ['seats the opener alone, facing two opponents', { opponentIds: ['bob', 'carol'] }, true],
    ['accepts doubles', { opponentIds: ['bob', 'carol'], allyId: 'dave' }, true],
    ['refuses a fifth chair', { opponentIds: ['bob', 'carol', 'dave'], allyId: 'erin' }, false],
    ['refuses an ally with nobody to play against', { allyId: 'carol' }, false],
  ])('%s', (_, seats, accepted) => expect(createBattleSchema.safeParse(seats).success).toBe(accepted))
})

describe('battle command input', () => {
  const submission = {
    token: 'battle',
    expectedSeq: 4,
    command: { kind: 'attach-saved-roster', rosterId: 'roster', playerId: 'player' },
  }

  it('accepts a saved roster reference', () => {
    expect(submitSchema.parse(submission)).toEqual(submission)
  })

  it('rejects roster contents beside the saved roster reference', () => {
    expect(submitSchema.safeParse({ ...submission, command: { ...submission.command, picks: [] } }).success).toBe(false)
  })
})

describe('saved roster datasheet input', () => {
  it('rejects out-of-range pick indexes', () => {
    expect(savedRosterDatasheetSchema.safeParse({ id: 'roster', pickIndex: 100 }).success).toBe(false)
  })
})

it.each([
  ['accepts the retired Colosseum size used by saved rosters', 500, true],
  ['rejects an unknown battle size', 501, false],
])('%s in the unit picker', (_, battleSize, accepted) => {
  expect(unitsSchema.safeParse({ catalogueId: 'necrons', battleSize }).success).toBe(accepted)
})

describe('sealedEvent creation input', () => {
  const sealedEvent = { name: 'Autumn tournament', visibility: 'public', admission: 'approval' }
  const update = { ...sealedEvent, token: 'tournament', description: '', playerLimit: null }

  it('allows an optional bounded player limit', () => {
    expect(createSealedEventSchema.parse({ ...sealedEvent, playerLimit: 16 })).toMatchObject({ playerLimit: 16 })
    expect(createSealedEventSchema.safeParse({ ...sealedEvent, playerLimit: 1 }).success).toBe(false)
  })

  it('defaults a new sealed event to a 2,000-point 1v1 its organizer does not play in', () => {
    expect(createSealedEventSchema.parse(sealedEvent)).toMatchObject({ format: '1v1', rosterLimit: 2_000, ownerPlays: false })
  })

  it.each([
    ['rejects a new 2v1 sealed event at King of the Colosseum', 600, false],
    ['accepts the supported 2v1 roster-size pair', 2_000, true],
  ])('%s', (_, rosterLimit, accepted) => {
    expect(createSealedEventSchema.safeParse({ ...sealedEvent, format: '2v1', rosterLimit }).success).toBe(accepted)
  })

  it('leaves the event rule alone when an update does not name one', () => {
    expect(updateSealedEventSchema.parse(update)).not.toHaveProperty('rule')
  })

  it('refuses an update carrying only some of a tournament’s details', () => {
    expect(updateSealedEventSchema.safeParse({ token: 'tournament', name: 'Autumn tournament' }).success).toBe(false)
  })

  it('refuses Swiss rounds for a group’s hidden-list game', () => {
    expect(createHiddenListGameSchema.safeParse({ groupToken: 'group', rounds: 3 }).success).toBe(false)
  })

  it('refuses a solo player’s points at a doubles event', () => {
    expect(updateSealedEventSchema.safeParse({ ...update, rule: { format: '2v2', rosterLimit: 2_000, soloPoints: 1_000 } }).success).toBe(
      false,
    )
  })

  it('accepts all four doubles seats', () => {
    expect(
      createSealedEventBattleSchema.safeParse({
        token: 'tournament',
        opponentId: 'solo',
        allyId: 'ally',
        secondOpponentId: 'other-ally',
      }).success,
    ).toBe(true)
  })

  it('takes an update that names every field', () => {
    expect(updateSealedEventSchema.safeParse(update).success).toBe(true)
  })

  it.each(['token', 'description', 'playerLimit'] as const)('requires an explicit %s when editing', (field) => {
    expect(updateSealedEventSchema.safeParse({ ...update, [field]: undefined }).success).toBe(false)
  })
})

describe('saved roster input', () => {
  const roster = {
    catalogueId: 'necrons',
    detachmentIds: ['hypercrypt'],
    disposition: null,
    limit: 1_000,
    picks: [],
    prep: null,
  }

  it('accepts a battle-round stratagem limit in saved prep', () => {
    expect(
      saveRosterSchema.safeParse({
        ...roster,
        name: '',
        prep: {
          stratagems: [{ key: 'titan-killer', name: 'Titan Killer', cp: 1, limit: 'battle-round' }],
          secondaries: [],
        },
      }).success,
    ).toBe(true)
  })

  it('accepts projected detachment ids throughout roster requests', () => {
    const detachmentId = 'profile-detachment-option-470a-6daa-9014-12df-f261-3980-2765-e3be'
    expect([
      saveRosterSchema.safeParse({ ...roster, name: '', detachmentIds: [detachmentId], borrowedDetachmentId: detachmentId }).success,
      priceSchema.safeParse({ ...roster, units: [], detachmentIds: [detachmentId], borrowedDetachmentId: detachmentId }).success,
      datasheetSchema.safeParse({ catalogueId: 'dark-angels', entryId: 'unit', detachmentIds: [detachmentId] }).success,
      favouriteDetachmentSchema.safeParse({ catalogueId: 'dark-angels', detachmentId, favourite: true }).success,
    ]).toEqual([true, true, true, true])
  })

  it('keeps detachment ids bounded', () => {
    expect(priceSchema.safeParse({ ...roster, units: [], detachmentIds: ['a'.repeat(129)] }).success).toBe(false)
  })

  it.each([
    ['saves a list nobody named, since a folded label is what it is called', '', ''],
    ['keeps a name the player typed, trimmed', '  Hypercrypt push  ', 'Hypercrypt push'],
  ])('%s', (_, name, saved) => expect(saveRosterSchema.parse({ ...roster, name }).name).toBe(saved))

  it('still refuses a name longer than a list can carry', () => {
    expect(saveRosterSchema.safeParse({ ...roster, name: 'a'.repeat(81) }).success).toBe(false)
  })

  it('keeps ability reminders with their roster', () => {
    const reminder = {
      key: 'datasheet:living-lightning:0',
      ability: 'Living Lightning',
      description: 'In your Shooting phase, select one enemy unit.',
      unit: { index: 0, name: 'Plasmancer' },
      timings: [{ moment: 'phase-start', phase: 'shooting', turn: 'your-turn' }],
    }

    expect(
      saveRosterSchema.parse({
        ...roster,
        name: 'Awakened Dynasty',
        prep: { stratagems: [], secondaries: [], reminders: [reminder], remindersEnabled: false },
      }).prep,
    ).toMatchObject({ reminders: [reminder], remindersEnabled: false })
  })
})

describe('a roster sent with retired Marine codex ids', () => {
  const retired = {
    catalogueId: 'e0af-67df-9d63-8fb8',
    detachmentIds: ['profile-detachment-option-e0af-67df-9d63-8fb8-f367-3240-47c1-7e1a'],
    disposition: null,
    limit: 2_000,
  }
  const current = { catalogueId: 'e0af-67df-9d63-8fb7', detachmentIds: ['d2dc-693e-b491-b16d'] }
  const captain = {
    retired: {
      entryId: 'profile-unit-e0af-67df-9d63-8fb8-024a-3fea-7765-4e82',
      toggles: { 'profile-warlord-e0af-67df-9d63-8fb8-024a-3fea-7765-4e82': 1 },
    },
    current: { entryId: '91e3-a419-8c58-98f5', toggles: { 'a89c-b01e-ffab-8ebb': 1 } },
  }

  it('is priced against current ids, as a stale guest draft or open tab sends it', () => {
    expect(priceSchema.parse({ ...retired, units: [captain.retired] })).toMatchObject({ ...current, units: [captain.current] })
  })

  it('is saved under current ids', () => {
    expect(
      saveRosterSchema.parse({
        ...retired,
        name: '',
        borrowedDetachmentId: retired.detachmentIds[0],
        picks: [captain.retired],
        prep: null,
      }),
    ).toMatchObject({ ...current, borrowedDetachmentId: current.detachmentIds[0], picks: [captain.current] })
  })

  it("reads a battle army's stratagems from its current book", () => {
    expect(detachmentRulesSchema.parse({ catalogueId: retired.catalogueId, detachmentNames: ['Gladius Task Force'] }).catalogueId).toBe(
      current.catalogueId,
    )
  })

  it.each([
    ['a retired plain book and Detachment', retired, current],
    // Qualified by its rules version, the IDs are that version's own, which no retired map moves.
    [
      'a rules version’s own book and Detachment',
      { catalogueId: `earlier~${retired.catalogueId}`, detachmentIds: retired.detachmentIds },
      { catalogueId: `earlier~${retired.catalogueId}`, detachmentIds: retired.detachmentIds },
    ],
  ])("reads %s in a battle army's Stratagem request as MCP and the freezer read them", (_, sent, read) => {
    expect(currentBattleDetachmentIds(sent)).toEqual(read)
    expect(
      detachmentRulesSchema.parse({
        catalogueId: sent.catalogueId,
        detachmentNames: ['Gladius Task Force'],
        detachmentIds: sent.detachmentIds,
      }),
    ).toEqual({ ...read, detachmentNames: ['Gladius Task Force'] })
  })

  it("names a battle army's current faction", () => {
    expect(factionSchema.parse({ catalogueId: retired.catalogueId }).catalogueId).toBe(current.catalogueId)
  })

  it('opens the current datasheet for a loadout or simulation', () => {
    expect(datasheetSchema.parse({ catalogueId: retired.catalogueId, entryId: captain.retired.entryId })).toMatchObject({
      catalogueId: current.catalogueId,
      entryId: captain.current.entryId,
    })
  })
})

describe('catalogue loadout migrations at request boundaries', () => {
  const pick = {
    entryId: '8b71-580f-ad19-83d7',
    choices: { '692c-f7be-75d4-ba2d/f1f6-718e-222f-9ed5': 'b440-75d0-9e95-486a' },
  }
  const roster = { catalogueId: 'f89b-84e0-6e3b-f1e2', detachmentIds: [], disposition: null, limit: 2_000 }

  it('migrates current loadouts before pricing and saving', () => {
    const expected = {
      ...pick,
      choices: { '266c-3f4c-4aed-9472/8d7b-3dfe-7b91-2490/692c-f7be-75d4-ba2d/f1f6-718e-222f-9ed5': 'b440-75d0-9e95-486a' },
    }
    expect([
      priceSchema.parse({ ...roster, units: [pick] }).units,
      saveRosterSchema.parse({ ...roster, name: '', picks: [pick], prep: null }).picks,
      datasheetSchema.parse({ ...roster, entryId: pick.entryId, picks: [pick] }).picks,
    ]).toEqual([[expected], [expected], [expected]])
  })

  it('preserves retained edition loadouts before pricing, saving, and opening a datasheet', () => {
    const retained = { ...roster, catalogueId: `previous~${roster.catalogueId}` }
    expect([
      priceSchema.parse({ ...retained, units: [pick] }).units,
      saveRosterSchema.parse({ ...retained, name: '', picks: [pick], prep: null }).picks,
      datasheetSchema.parse({ ...retained, entryId: pick.entryId, picks: [pick] }).picks,
    ]).toEqual([[pick], [pick], [pick]])
  })
})

it('reads an undated plain book ID as the current rules when a roster is priced, saved, or opened', () => {
  const roster = {
    catalogueId: 'a603-5039-f08d-e841',
    detachmentIds: ['profile-detachment-option-a603-5039-f08d-e841-f367-3240-47c1-7e1a'],
    disposition: null,
    limit: 2000,
  }
  const pick = { entryId: 'profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9' }
  expect([
    priceSchema.parse({ ...roster, units: [pick] }).catalogueId,
    saveRosterSchema.parse({ ...roster, name: '', picks: [pick], prep: null }).catalogueId,
    datasheetSchema.parse({ ...roster, entryId: pick.entryId, picks: [pick] }).catalogueId,
  ]).toEqual(Array(3).fill('4029-9237-e8db-af55'))
})

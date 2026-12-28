import { beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from './app'
import { copyRosterSchema } from '../contracts/schemas'
import { copyRosterRevision, copySavedRoster } from './saveOwnedRoster'
import { revisionAsList } from './rosterHistory'
import { rosterVersionKey } from './rosterVersionKey'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./rosterHistory', () => ({ revisionAsList: vi.fn() }))

const base = {
  id: 'base',
  name: 'Gladius 2K',
  automaticName: false,
  catalogueId: 'marines',
  detachmentIds: ['gladius'],
  disposition: 'take-and-hold',
  borrowedDetachmentId: 'armoury',
  limit: 2_000,
  picks: [{ entryId: 'captain' }],
  waivedRules: ['kotc-epic-heroes'],
  optionalRules: ['lone-operative'],
  prep: { stratagems: [], secondaries: [], reminders: [], remindersEnabled: true },
  visibility: 'public',
  source: 'editable',
}

let saveRoster: ReturnType<typeof vi.fn>
function library(rosters: (typeof base)[], editable = true) {
  saveRoster = vi.fn().mockResolvedValue({ id: 'copy', created: true, updatedAt: 1 })
  vi.mocked(app).mockReturnValue({
    repository: { playerDefaults: vi.fn().mockResolvedValue({ rosterVisibility: 'private', battleSize: 2_000 }) },
    service: {
      rosterService: {
        rosterAccess: vi.fn(async (id: string) => {
          const roster = rosters.find((candidate) => candidate.id === id)
          return roster ? { roster, editable } : null
        }),
        saveRoster,
      },
    },
    catalogueFor: async () => null,
    rulesFor: async () => null,
  } as never)
}
const saved = () => saveRoster.mock.calls[0]?.[1]

beforeEach(() => vi.mocked(app).mockReset())

it('copies the selected codex and its equipment without adopting the current default', async () => {
  const preview = {
    ...base,
    catalogueId: 'codex~marines',
    picks: [{ entryId: 'captain', catalogueId: 'codex~allies', choices: { weapon: 'spear' } }],
  }
  library([preview])
  await copySavedRoster('player', 'base')
  expect(saved()).toMatchObject({ catalogueId: preview.catalogueId, picks: preview.picks })
})

it('stores a copy with the current ID of a retired one its source holds, as every other save reads it', async () => {
  // A Marine codex datasheet ID retired-ids.json replaces, and its replacement.
  const stale = { ...base, picks: [{ entryId: 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff' }] }
  library([stale])
  await copySavedRoster('player', 'base')
  expect(saved().picks).toEqual([{ entryId: '287a-5c60-5a7e-80a8' }])
})

it('duplicates every choice of a roster at the default visibility', async () => {
  library([base])
  await copySavedRoster('player', 'base')
  const { prep, picks, ...setup } = base
  expect(saved()).toEqual({
    ...setup,
    id: undefined,
    name: 'Copy of Gladius 2K',
    automaticName: false,
    copiedFromRosterId: 'base',
    picks,
    prep,
    visibility: 'private',
    printedDefaults: true,
  })
})

it('keeps unit nicknames and notes in a copy', async () => {
  const picks = [
    { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
    { entryId: 'intercessors', nickname: 'Bravo', note: 'Push midfield.' },
  ]
  library([{ ...base, picks }])
  await copySavedRoster('player', 'base')
  expect(saved()?.picks).toEqual(picks)
})

it("copies another player's readable roster into the reader's own list", async () => {
  library([base], false)
  await copySavedRoster('player', 'base')
  expect(saved()).toMatchObject({ name: 'Copy of Gladius 2K', copiedFromRosterId: 'base', visibility: 'private' })
})

it('copies nothing from a roster the player cannot read', async () => {
  library([], false)
  expect(await copySavedRoster('player', 'base')).toBeNull()
})

it('saves a reviewed conversion as a new roster and leaves its name and access to the copy', async () => {
  library([base])
  const converted = {
    ...base,
    name: 'Ignored',
    catalogueId: 'codex~marines',
    picks: [{ entryId: 'captain', models: 1 }],
    waivedRules: [],
    optionalRules: [],
  }
  await copySavedRoster('player', 'base', converted as never)
  expect(saved()).toMatchObject({
    name: 'Copy of Gladius 2K',
    visibility: 'private',
    copiedFromRosterId: 'base',
    catalogueId: 'codex~marines',
    picks: converted.picks,
  })
})

it('makes no converted copy of a roster the player cannot edit', async () => {
  library([base], false)
  expect(await copySavedRoster('player', 'base', base as never)).toBeNull()
})

it.each([['2261-79a5-19d9-1668', '2261-79a5-19d9-1668']])(
  'keeps a reviewed copy on the rules resolved from %s',
  async (catalogueId, expected) => {
    library([base])
    const data = copyRosterSchema.parse({
      id: 'base',
      setup: { ...base, catalogueId, detachmentIds: ['3caf-c168-c372-51b1'], optionalRules: [], waivedRules: [] },
    })
    await copySavedRoster('player', data.id, data.setup)
    expect(saved()?.catalogueId).toBe(expected)
  },
)

describe('a copy of a version an agent proposed', () => {
  const approved = '{"name":"Gladius 2K"}'
  const version = (content: string) =>
    vi.mocked(revisionAsList).mockResolvedValue({ list: base, rosterName: base.name, revision: { id: 'base:1', content } } as never)

  it('is made at the visibility its approval showed, though the default changed since', async () => {
    library([])
    version(approved)
    await copyRosterRevision('player', 'base:1', undefined, { visibility: 'public', versionKey: rosterVersionKey(approved) })
    expect(saved()).toMatchObject({ name: 'Copy of Gladius 2K', visibility: 'public', copiedFromRosterId: 'base' })
  })

  it('is refused, and nothing made, once the version holds something else than when it was approved', async () => {
    library([])
    version('{"name":"Gladius 2K, edited since"}')
    await expect(
      copyRosterRevision('player', 'base:1', undefined, { visibility: 'public', versionKey: rosterVersionKey(approved) }),
    ).rejects.toMatchObject({ status: 409 })
    expect(saveRoster).not.toHaveBeenCalled()
  })
})

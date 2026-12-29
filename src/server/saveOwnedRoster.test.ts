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
  baseRosterId: null as string | null,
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
const summary = (id: string, name: string, baseRosterId: string | null = 'base') => ({ ...base, id, name, baseRosterId })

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
        rosterGroup: vi.fn(async (_userId: string, roster: typeof base) =>
          rosters.filter((saved) => (saved.baseRosterId ?? saved.id) === (roster.baseRosterId ?? roster.id)),
        ),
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
  await copySavedRoster('player', 'base', false)
  expect(saved()).toMatchObject({ catalogueId: preview.catalogueId, picks: preview.picks })
})

it('stores a copy with the current ID of a retired one its source holds, as every other save reads it', async () => {
  // A Marine codex datasheet ID retired-ids.json replaces, and its replacement.
  const stale = { ...base, picks: [{ entryId: 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff' }] }
  library([stale])
  await copySavedRoster('player', 'base', false)
  expect(saved().picks).toEqual([{ entryId: '287a-5c60-5a7e-80a8' }])
})

it('duplicates every choice of a roster at the default visibility, outside its group', async () => {
  library([base])
  await copySavedRoster('player', 'base', false)
  const { prep, picks, ...setup } = base
  expect(saved()).toEqual({
    ...setup,
    id: undefined,
    name: 'Copy of Gladius 2K',
    automaticName: false,
    baseRosterId: null,
    copiedFromRosterId: 'base',
    picks,
    prep,
    visibility: 'private',
    printedDefaults: true,
  })
})

it('records no copy source on a variant, which already names its base', async () => {
  library([base])
  await copySavedRoster('player', 'base', true)
  expect(saved()).toMatchObject({ baseRosterId: 'base', copiedFromRosterId: null })
})

it.each([false, true])('keeps unit nicknames and notes in a copy (variant: %s)', async (variant) => {
  const picks = [
    { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
    { entryId: 'intercessors', nickname: 'Bravo', note: 'Push midfield.' },
  ]
  library([{ ...base, picks }])
  await copySavedRoster('player', 'base', variant)
  expect(saved()?.picks).toEqual(picks)
})

it('numbers a variant after its base and joins it to the base', async () => {
  library([base, summary('second', 'Gladius 2K · 2')])
  await copySavedRoster('player', 'base', true)
  expect(saved()).toMatchObject({ name: 'Gladius 2K · 3', baseRosterId: 'base' })
})

it('numbers a variant of a variant after the group base rather than the variant', async () => {
  library([base, summary('second', 'Gladius 2K · 2')])
  await copySavedRoster('player', 'second', true)
  expect(saved()?.name).toBe('Gladius 2K · 3')
})

it('names a variant of an automatically named roster automatically', async () => {
  library([{ ...base, name: 'G 2K - Captain', automaticName: true }])
  await copySavedRoster('player', 'base', true)
  expect(saved()).toMatchObject({ name: '', automaticName: true })
})

it('makes no variant of a roster the player does not own', async () => {
  library([base], false)
  expect(await copySavedRoster('player', 'base', true)).toBeNull()
})

it("copies another player's readable roster into the reader's own list, outside any group", async () => {
  library([{ ...base, baseRosterId: null }], false)
  await copySavedRoster('player', 'base', false)
  expect(saved()).toMatchObject({ name: 'Copy of Gladius 2K', baseRosterId: null, visibility: 'private' })
})

it('copies nothing from a roster the player cannot read', async () => {
  library([], false)
  expect(await copySavedRoster('player', 'base', false)).toBeNull()
})

it('saves a reviewed conversion as a variant and leaves its name and access to the copy', async () => {
  library([base])
  const converted = {
    ...base,
    name: 'Ignored',
    catalogueId: 'codex~marines',
    picks: [{ entryId: 'captain', models: 1 }],
    waivedRules: [],
    optionalRules: [],
  }
  await copySavedRoster('player', 'base', true, converted as never)
  expect(saved()).toMatchObject({
    name: 'Gladius 2K · 2',
    visibility: 'private',
    baseRosterId: 'base',
    catalogueId: 'codex~marines',
    picks: converted.picks,
  })
})

it.each([['2261-79a5-19d9-1668', '2261-79a5-19d9-1668']])(
  'keeps a reviewed variant on the rules resolved from %s',
  async (catalogueId, expected) => {
    library([base])
    const data = copyRosterSchema.parse({
      id: 'base',
      variant: true,
      setup: { ...base, catalogueId, detachmentIds: ['3caf-c168-c372-51b1'], optionalRules: [], waivedRules: [] },
    })
    await copySavedRoster('player', data.id, data.variant, data.setup)
    expect(saved()?.catalogueId).toBe(expected)
  },
)

describe('a copy of a version', () => {
  const approved = '{"name":"Gladius 2K"}'
  const version = (content: string, list = base) =>
    vi.mocked(revisionAsList).mockResolvedValue({ list, rosterName: list.name, revision: { id: `${list.id}:1`, content } } as never)

  it('is made at the visibility its approval showed, though the default changed since', async () => {
    library([])
    version(approved)
    await copyRosterRevision('player', 'base:1', undefined, { visibility: 'public', versionKey: rosterVersionKey(approved) })
    expect(saved()).toMatchObject({ name: 'Copy of Gladius 2K', visibility: 'public', copiedFromRosterId: 'base' })
  })

  it('is a list of its own, never a variant, though the version is a variant’s', async () => {
    library([])
    version(approved, summary('second', 'Gladius 2K · 2'))
    await copyRosterRevision('player', 'second:1')
    expect(saved()).toMatchObject({ name: 'Copy of Gladius 2K · 2', baseRosterId: null, copiedFromRosterId: 'second' })
  })

  it('sends the version’s own records, since the list may no longer hold a unit the version priced', async () => {
    library([])
    const held = { entryId: 'captain', frozen: { key: 'captain', points: 80 } }
    version(approved, { ...base, picks: [held] })
    await copyRosterRevision('player', 'base:1')
    expect(saved()).toMatchObject({ records: [held], copiedFromRosterId: 'base' })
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

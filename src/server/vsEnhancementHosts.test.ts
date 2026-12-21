import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import { type LoadedCatalogue, treelessCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, categories, onRoster } from './catalogue.fixtures'

// VS picks whose held rules add hosts, checked as a list is (`calculateRosterPrice`): a Warboss's Kaptin's Hat and a
// Technomancer's Murdermind, Enhancements whose hosts the catalogue's associations no longer give, under the role each
// bearer's VS Data record gives it (the Technomancer supports, as v0.18.29's record says), and a Master of Executions'
// unit ability adding Legionaries, which its record allows only in Pactbound Zealots and only beside a unit sharing its Mark.
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const unit = (name: string, keywords: string[] = [], abilities: string[] = []) =>
  record(name, { faction: 'host', keywords: ['INFANTRY', ...keywords], sizes: [1], ...(abilities.length ? { abilities } : {}) })
const model = (name: string, owner: string) => record(name, { unit: owner, min: 1, max: 1, wargear: {} })
const attachment = (name: string, data: Record<string, unknown>) => ({ name, data })
const entries = {
  warboss: ['host.warboss', 'Warboss'],
  technomancer: ['host.technomancer', 'Technomancer'],
  'lokhust-lord': ['host.lokhust-lord', 'Lokhust Lord'],
  master: ['host.master', 'Master of Executions'],
  boyz: ['host.boyz', 'Boyz'],
  gitz: ['host.gitz', 'Flash Gitz'],
  warriors: ['host.warriors', 'Necron Warriors'],
  destroyers: ['host.destroyers', 'Lokhust Destroyers'],
  legionaries: ['host.legionaries', 'Legionaries'],
  chosen: ['host.chosen', 'Chosen'],
} as const
const keywords: Partial<Record<keyof typeof entries, string[]>> = {
  warboss: ['CHARACTER', 'WARBOSS'],
  technomancer: ['CHARACTER', 'CRYPTEK'],
  master: ['KHORNE'],
  legionaries: ['NURGLE'],
  chosen: ['KHORNE'],
}
const vsRoster = {
  ...vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        // The Detachments whose Enhancements the picks take: a list keeps an Enhancement only under a Detachment it buys.
        detachment: {
          'host.wreckas': record('Wreckas', { faction: 'host' }),
          'host.cursed-legion': record('Cursed Legion', { faction: 'host' }),
          'host.pactbound': record('Pactbound Zealots', { faction: 'host' }),
        },
        // A VS pick keeps only an Enhancement the release defines (`vsPickIn`), and a list checks who may take it: each
        // eligibility is its v0.18.29 record's, with its unit ID moved into this fixture's faction.
        enhancement: {
          'host.wreckas.kaptins-hat': record("Kaptin's Hat", {
            detachment: 'host.wreckas',
            type: 'model',
            eligibility: {
              anyOf: [{ keywords: ['BIG MEK', 'INFANTRY'] }, { keywords: ['INFANTRY', 'WARBOSS'] }, { unit: { id: 'host.big-mek' } }],
            },
          }),
          'host.cursed-legion.murdermind': record('Murdermind', {
            detachment: 'host.cursed-legion',
            type: 'model',
            eligibility: { anyOf: [{ keywords: ['CRYPTEK'] }] },
          }),
        },
        unit: Object.fromEntries(
          Object.entries(entries).map(([key, [id, name]]) => [
            id,
            unit(name, keywords[key as keyof typeof entries], key === 'master' ? ['host.master.support'] : []),
          ]),
        ),
        model: Object.fromEntries(Object.values(entries).map(([id, name]) => [`${id}.model`, model(name, id)])),
        attachment: {
          'host.warboss': attachment('Warboss', { unit: 'host.warboss', leads: ['host.boyz'] }),
          'host.technomancer': attachment('Technomancer', { unit: 'host.technomancer', supports: ['host.warriors'] }),
          'host.lokhust-lord': attachment('Lokhust Lord', { unit: 'host.lokhust-lord', leads: ['host.destroyers'] }),
          'host.master': attachment('Master of Executions', {
            unit: 'host.master',
            conditional: [
              { role: 'supports', units: ['host.legionaries', 'host.chosen'], when: { detachment: 'host.pactbound' }, shared: 'KHORNE' },
            ],
          }),
        },
      },
    },
    {
      books: { cat: 'host' },
      detachments: { 'det-wreckas': 'host.wreckas', 'det-cursed': 'host.cursed-legion', 'det-pactbound': 'host.pactbound' },
      units: Object.fromEntries(Object.entries(entries).map(([key, [id]]) => [key, id])),
      enhancements: {},
    },
    null,
    (id) => entries[id as keyof typeof entries]?.[1],
  ),
  facts: {
    'ability:host.wreckas.kaptins-hat': textFactsOfVsData({ attachment: { units: ['Flash Gitz'] } }),
    'ability:host.cursed-legion.murdermind': textFactsOfVsData({ attachment: { units: ['Lokhust Destroyers'], role: 'supports' } }),
    'ability:host.master.support': textFactsOfVsData({ attachment: { units: ['Legionaries'] } }),
  },
}
const book = bookOf({
  selectionEntries: Object.entries(entries).map(([key, [id, name]]) =>
    id.endsWith('boyz') || ['gitz', 'warriors', 'destroyers', 'legionaries', 'chosen'].includes(key)
      ? { id: key, name, type: 'unit' as const }
      : { id: key, name, type: 'model' as const, categoryLinks: categories('Character') },
  ),
})
const loaded = onRoster(
  { ...book, index: { ...book.index, attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts } },
  vsRoster,
) as unknown as LoadedCatalogue
const picked = (key: keyof typeof entries, attachedTo?: number, enhancement?: string): RosterPick => ({
  entryId: key,
  ...(attachedTo === undefined ? {} : { attachedTo }),
  vs: { models: { [`${entries[key][0]}.model`]: 1 }, options: {}, ...(enhancement ? { enhancement } : {}) },
})
const refusals = (units: RosterPick[], detachmentIds: string[] = [], on: LoadedCatalogue = loaded) =>
  (
    calculateRosterPrice({ catalogueId: 'cat', detachmentIds, disposition: null, waivedRules: ['warlord'], limit: 2000, units }, on, null)
      ?.errors ?? []
  )
    .map((error) => error.message)
    // A host refused, and a bearer its Enhancement's eligibility refuses ("Warboss cannot take Kaptin's Hat").
    .filter((message) => /\bcannot\b/.test(message))

describe('the hosts a held VS Data rule adds, as a list checks them', () => {
  it("lets a Warboss with Kaptin's Hat lead Flash Gitz, and not without it", () => {
    expect([
      refusals([{ entryId: 'gitz' }, picked('warboss', 0, 'host.wreckas.kaptins-hat')], ['det-wreckas']),
      refusals([{ entryId: 'gitz' }, picked('warboss', 0)], ['det-wreckas']),
    ]).toEqual([[], ['cannot be attached to Flash Gitz']])
  })

  it('lets a Technomancer with Murdermind join Lokhust Destroyers as a support unit, as its record makes it, beside their Leader', () => {
    expect([
      refusals(
        [{ entryId: 'destroyers' }, picked('technomancer', 0, 'host.cursed-legion.murdermind'), picked('lokhust-lord', 0)],
        ['det-cursed'],
      ),
      refusals([{ entryId: 'destroyers' }, picked('technomancer', 0)], ['det-cursed']),
    ]).toEqual([[], ['cannot be attached to Lokhust Destroyers']])
  })

  it("keeps a unit ability's added hosts to what the unit's record allows: in Pactbound Zealots, only beside its own Mark", () => {
    // Both hosts are VS picks, so the Marks compared are the ones their VS Data records give them.
    expect([
      refusals([picked('legionaries'), picked('master', 0)], ['det-pactbound']),
      refusals([picked('chosen'), picked('master', 0)], ['det-pactbound']),
    ]).toEqual([['cannot be attached to Legionaries'], []])
  })
})

describe('the hosts a held VS Data rule adds, on a rules version with no catalogue tree', () => {
  // No tree defines the saved entries, as once BSData is gone: every pick is VS Data's alone, and so is what it holds.
  const treeless = treelessCatalogue({ vsRoster: { ...vsRoster, rulesVersion: 'test' } }, 'test')

  it("lets a Warboss with Kaptin's Hat lead Flash Gitz, and not without it, as with a tree", () => {
    expect([
      refusals([picked('gitz'), picked('warboss', 0, 'host.wreckas.kaptins-hat')], ['det-wreckas'], treeless),
      refusals([picked('gitz'), picked('warboss', 0)], ['det-wreckas'], treeless),
    ]).toEqual([[], ['cannot be attached to Flash Gitz']])
  })
})

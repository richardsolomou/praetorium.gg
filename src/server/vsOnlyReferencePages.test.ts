import { describe, expect, it } from 'vitest'
import { withEnhancementBearers } from '../shared/detachmentRecords'
import { detachmentReference } from '../shared/detachmentReference'
import { factionsFor } from '../shared/factionReferences'
import { isReferenceDatasheet } from '../shared/catalogueIndex'
import { unitIdsIn } from '../shared/cataloguePicker'
import type { LoadedRules } from '../shared/rules'
import { editionCatalogueId } from '../core/catalogueEdition'
import { gladiusTaskForce, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
/** The Blood Angels book a saved list holds, a chapter that takes the Space Marines' Detachments. */
const bloodAngels = { catalogueId: '4ef9-15ce-e3e6-36de', faction: 'blood-angels' } as const
const armour = `${gladiusTaskForce.id}.artificer-armour`
const doctrines = 'space-marines.combat-doctrines'

/** A rules version of VS Data alone: the Space Marines with an army rule and a priced Enhancement, and a chapter beside them. */
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: {
      faction: {
        [spaceMarines.faction]: record('Adeptus Astartes', { armyRules: [doctrines] }),
        [bloodAngels.faction]: record('Blood Angels', { parent: spaceMarines.faction }),
      },
      detachment: {
        [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, rules: [], enhancements: [armour] }),
      },
      enhancement: {
        [armour]: record('Artificer Armour', {
          detachment: gladiusTaskForce.id,
          type: 'model',
          eligibility: { anyOf: [{ factionKeywords: ['ADEPTUS ASTARTES'] }] },
        }),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [{ id: gladiusTaskForce.id, dp: 3, enhancements: [{ id: armour, points: 15 }] }],
        units: [],
      },
    ],
  }),
)
const rules = {
  factionKeys: new Map(),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
  dispositions: new Map(),
  byDetachment: new Map(),
} as Partial<LoadedRules> as LoadedRules

describe('the faction and Detachment pages of a rules version read from VS Data alone', () => {
  it("lists a book's army rules and Detachments, and links a chapter's repeated Detachment to its faction's page", () => {
    const factions = factionsFor(loaded, rules).factions
    const page = (catalogueId: string) => factions.find((faction) => faction.id === catalogueId)
    expect(page(spaceMarines.catalogueId)).toMatchObject({
      armyRules: [{ vsDataId: doctrines }],
      detachments: [
        {
          vsDataId: gladiusTaskForce.id,
          points: 3,
          referenceRoute: { catalogueId: 'space-marines', slug: 'gladius-task-force' },
          reference: { enhancements: 1 },
        },
      ],
    })
    expect(page(bloodAngels.catalogueId)).toMatchObject({
      armyRules: [{ vsDataId: doctrines }],
      referenceDetachmentIds: [],
      detachments: [{ name: 'Gladius Task Force', referenceRoute: { catalogueId: 'space-marines', slug: 'gladius-task-force' } }],
    })
  })

  it("shows a Detachment's page by its VS Data record, priced and credited to VS Data alone", () => {
    expect(detachmentReference(loaded, rules, spaceMarines.catalogueId, 'gladius-task-force')).toMatchObject({
      name: 'Gladius Task Force',
      vsDataId: gladiusTaskForce.id,
      points: 3,
      enhancements: [{ name: 'Artificer Armour', points: 15, vsDataId: armour, bearer: 'a CHARACTER that is not an EPIC HERO' }],
      attribution: 'Rules data from VS Data',
    })
  })

  it("counts the datasheets a book's datasheets page lists, which the tree no longer holds", () => {
    const factions = factionsFor(vsOnlyCatalogue(), rules).factions
    expect(factions.find((faction) => faction.id === spaceMarines.catalogueId)?.references[0]?.datasheets).toBe(1)
  })

  it('prints a Legends unit VS Data gives no points where the tree printed it, and never offers it to a list', () => {
    // The Castellum Stronghold, an ally the Space Marines book offered under its own entry ID, as the frozen maps say.
    const fortress = { entryId: 'e137-53d3-833-4389', unit: 'unaligned-forces.castellum-stronghold' }
    const withFortress = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: {
            [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [fortress.unit] }] }),
            'unaligned-forces': record('Unaligned Forces'),
          },
          unit: {
            [fortress.unit]: record('Castellum Stronghold', {
              faction: 'unaligned-forces',
              legends: true,
              coreAbilities: [],
              factionKeywords: ['UNALIGNED FORCES'],
              keywords: ['FORTIFICATION', 'CASTELLUM STRONGHOLD'],
              sizes: [1],
            }),
          },
          model: {
            [`${fortress.unit}.castellum-stronghold`]: record('Castellum Stronghold', { unit: fortress.unit, min: 1, max: 1, wargear: {} }),
          },
        },
      }),
    )
    const page = factionsFor(withFortress, rules).factions.find((faction) => faction.id === spaceMarines.catalogueId)
    expect(page?.references[0]?.datasheets).toBe(2)
    expect(isReferenceDatasheet(withFortress, spaceMarines.catalogueId, fortress.entryId)).toBe(true)
    const offered = unitIdsIn(withFortress, spaceMarines.catalogueId, { nonMatchedPlay: true })
    expect(offered.filter((entryId) => entryId === fortress.entryId)).toEqual([])
  })

  it('says who may take each Enhancement of a Detachment the reference serves agents', () => {
    const detachment = { catalogueId: spaceMarines.catalogueId, enhancements: [{ vsDataId: armour }] }
    expect(withEnhancementBearers(loaded, detachment).enhancements).toEqual([
      { vsDataId: armour, bearer: 'a CHARACTER that is not an EPIC HERO' },
    ])
    // The catalogue that serves the current rules holds a book under its plain ID, whose Detachments name it by the version's.
    const served = { ...loaded, servedEdition: { id: VS_ONLY_RULES_VERSION, name: 'MFM 1.7' } }
    const versioned = { ...detachment, catalogueId: editionCatalogueId(VS_ONLY_RULES_VERSION, spaceMarines.catalogueId) }
    expect(withEnhancementBearers(served, versioned).enhancements[0]).toHaveProperty('bearer')
    expect(withEnhancementBearers(loaded, versioned)).toBe(versioned)
  })
})

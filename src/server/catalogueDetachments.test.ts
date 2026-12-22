import { describe, expect, it } from 'vitest'
import { detachmentCatalogueDetail } from '../shared/catalogueDescriptions'
import type { Catalogue } from '../core/catalogue'
import { ability, bookOf, points } from './catalogue.fixtures'

describe('detachment enhancements', () => {
  const detail = (...entries: NonNullable<Catalogue['sharedSelectionEntries']>) => {
    const loaded = bookOf({
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'host', name: 'Plague Host', type: 'upgrade' }] },
          ],
        },
        ...entries,
      ],
    })
    return detachmentCatalogueDetail(loaded, 'cat', 'host', ['Living Relic'])?.enhancements[0]
  }

  it('finds description text without a detachment comment', () => {
    expect(
      detail({ id: 'relic', name: 'Living Relic', type: 'upgrade', profiles: [ability('relic-rule', 'Living Relic')] })?.description,
    ).toBe('Living Relic text')
  })

  it('matches an aura suffix supplied by the rules source', () => {
    expect(
      detail({ id: 'relic', name: 'Living Relic (Aura)', type: 'upgrade', profiles: [ability('relic-rule', 'Living Relic')] })?.description,
    ).toBe('Living Relic text')
  })

  it('prefers the entry named for the detachment', () => {
    expect(
      detail(
        { id: 'other', name: 'Living Relic', type: 'upgrade', comment: 'Other Host', profiles: [ability('other-rule', 'Other')] },
        { id: 'relic', name: 'Living Relic', type: 'upgrade', comment: 'Plague Host', profiles: [ability('relic-rule', 'Living Relic')] },
      )?.description,
    ).toBe('Living Relic text')
  })

  it('does not choose between conflicting descriptions', () => {
    expect(
      detail(
        { id: 'first', name: 'Living Relic', type: 'upgrade', profiles: [ability('first-rule', 'First')] },
        { id: 'second', name: 'Living Relic', type: 'upgrade', profiles: [ability('second-rule', 'Second')] },
      )?.description,
    ).toBeNull()
  })

  it('finds an enhancement the detachment makes mandatory on its bearer', () => {
    const loaded = bookOf({
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'host', name: 'Pantheon', type: 'upgrade' }] },
          ],
        },
        {
          id: 'binding',
          name: 'Singularity Matrix',
          type: 'upgrade',
          hidden: true,
          costs: points(45),
          constraints: [{ id: 'binding-min', type: 'min', value: 0, field: 'selections', scope: 'parent' }],
          profiles: [ability('binding-rule', 'Singularity Matrix')],
          modifierGroups: [
            {
              conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'force', childId: 'host' }],
              modifiers: [{ type: 'set', field: 'binding-min', value: 1 }],
            },
          ],
        },
      ],
    })

    expect(detachmentCatalogueDetail(loaded, 'cat', 'host', [])?.forcedEnhancements).toEqual([
      { name: 'Singularity Matrix', points: 45, description: 'Singularity Matrix text' },
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { answersToDetachmentSlug, canonicalDetachmentName, detachmentNameVariants, listedDetachmentPage } from './detachmentName'
import { routeSlug } from './slug'

it.each([
  ['Brood Brother Auxilia', 'Brood Brothers Auxilia'],
  ['Deathwatch Support (ITS NOT READY)', 'Deathwatch Support'],
  ['Deathwatch Support', 'Deathwatch Support'],
  ['Deathwatch Support (Legends)', 'Deathwatch Support (Legends)'],
  ['Other Detachment (ITS NOT READY)', 'Other Detachment (ITS NOT READY)'],
  ['Brood Brother Vanguard', 'Brood Brother Vanguard'],
])('joins %s as %s', (name, expected) => {
  expect(canonicalDetachmentName(name)).toBe(expected)
})

it('matches a detachment by the unfinished name older lists were exported under', () => {
  expect(detachmentNameVariants('Deathwatch Support')).toContain('Deathwatch Support (ITS NOT READY)')
})

// A page's address under the other source's spelling, either way round, finds it; another Detachment's never does.
it('finds a Detachment page by the slug of an alias of its name', () => {
  expect({
    older: answersToDetachmentSlug('brood-brothers-auxilia', 'brood-brother-auxilia'),
    newer: answersToDetachmentSlug('brood-brother-auxilia', 'brood-brothers-auxilia'),
    other: answersToDetachmentSlug('brood-brothers-auxilia', 'brood-brother-vanguard'),
  }).toEqual({ older: true, newer: true, other: false })
})

// An accented letter's slug holds a dash in its place: Dêlve Assault Shift lives at d-lve-assault-shift.
describe('a Detachment asked for by the plain spelling of an accented name', () => {
  const listed = (name: string) => ({ slug: routeSlug(name), name })
  const faction = {
    slug: 'leagues-of-votann',
    detachments: [listed('Dêlve Assault Shift'), listed('Vôid Watch'), listed('Voíd Watch'), listed('Oathband')],
  }

  it('opens its page', () => {
    expect(listedDetachmentPage(faction, 'delve-assault-shift')).toEqual({ catalogueId: 'leagues-of-votann', slug: 'd-lve-assault-shift' })
  })

  it('opens none when two Detachments share the plain spelling', () => {
    expect(listedDetachmentPage(faction, 'void-watch')).toBeUndefined()
  })

  it('opens none by a name no Detachment has', () => {
    expect(listedDetachmentPage(faction, 'oathbands')).toBeUndefined()
  })
})

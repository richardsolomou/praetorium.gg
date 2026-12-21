import { expect, it } from 'vitest'
import { answersToDetachmentSlug, canonicalDetachmentName, detachmentNameVariants } from './detachmentName'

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

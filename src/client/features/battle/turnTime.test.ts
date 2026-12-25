import { expect, it } from 'vitest'
import { formatDuration } from './turnTime'

it.each([
  { ms: 12 * 60_000 + 4_999, shown: '12:04' },
  { ms: 5_000, shown: '0:05' },
  { ms: 3_600_000 + 3 * 60_000 + 7_000, shown: '1:03:07' },
])('reads a turn of $ms ms as $shown', ({ ms, shown }) => {
  expect(formatDuration(ms)).toBe(shown)
})

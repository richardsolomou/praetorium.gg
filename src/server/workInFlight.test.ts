import { expect, it } from 'vitest'
import { trackWork, workInFlight } from './workInFlight'

it('keeps naming work while another call of the same name still runs', async () => {
  let finish = () => undefined as void
  const long = trackWork('compare_rosters', () => new Promise<void>((resolve) => (finish = resolve)))
  await trackWork('compare_rosters', async () => undefined)
  expect(workInFlight()).toEqual(['compare_rosters'])
  finish()
  await long
})

it('forgets work once it settles, even by failing', async () => {
  await trackWork('compare_rosters', () => Promise.reject(new Error('broken'))).catch(() => undefined)
  expect(workInFlight()).toEqual([])
})

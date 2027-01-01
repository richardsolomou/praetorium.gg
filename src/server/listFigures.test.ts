import { expect, it, vi } from 'vitest'
import { listMeasurer } from './listFigures'

const figures = (units: number) => ({ units, models: 0, wounds: 0, objectiveControl: 0 })

it('measures in the background once, leaving out a list that fails and standing older figures in meanwhile', async () => {
  let start = () => {}
  const started = new Promise<void>((resolve) => (start = resolve))
  const measured: string[] = []
  const { read } = listMeasurer({
    revision: () => 'revision',
    kept: async (id) => (id === 'new' || id === 'broken' ? undefined : { figures: figures(1), current: id === 'kept' }),
    measure: async (id) => {
      await started
      measured.push(id)
      if (id === 'broken') throw new Error('unreadable')
      return figures(2)
    },
    pause: async () => undefined,
    onError: () => undefined,
  })
  const ids = ['kept', 'stale', 'new', 'broken']

  expect(Object.fromEntries(await read(ids))).toEqual({ kept: figures(1), stale: figures(1) })
  start()
  await vi.waitFor(async () =>
    expect(Object.fromEntries(await read(ids))).toEqual({ kept: figures(1), stale: figures(2), new: figures(2), broken: null }),
  )
  expect(measured.toSorted()).toEqual(['broken', 'new', 'stale'])
})

it('measures lists ahead of any reader, and first the ones a reader has nothing to show for', async () => {
  const release: (() => void)[] = []
  const measured: string[] = []
  const { read, ahead } = listMeasurer({
    revision: () => 'revision',
    kept: async () => undefined,
    measure: async (id) => {
      measured.push(id)
      await new Promise<void>((resolve) => release.push(resolve))
      return figures(1)
    },
    pause: async () => undefined,
    onError: () => undefined,
  })
  const finish = async (count: number) => {
    await vi.waitFor(() => expect(release).toHaveLength(count))
    release[count - 1]!()
  }

  await ahead(['first', 'second', 'opened'])
  expect((await read(['opened'])).has('opened')).toBe(false)
  for (const count of [1, 2, 3]) await finish(count)

  expect(measured).toEqual(['first', 'opened', 'second'])
})

it('measures a list again only once its figures are no longer current', async () => {
  let isCurrent = true
  let count = 0
  const { read, ahead, isDue } = listMeasurer({
    revision: () => 'revision',
    kept: async () => ({ figures: figures(1), current: isCurrent }),
    measure: async () => figures(1 + ++count),
    pause: async () => undefined,
    onError: () => undefined,
  })

  await ahead(['list'])
  expect([isDue('list'), count]).toEqual([false, 0])
  isCurrent = false
  await ahead(['list'])
  await vi.waitFor(async () => expect((await read(['list'])).get('list')).toEqual(figures(2)))
})

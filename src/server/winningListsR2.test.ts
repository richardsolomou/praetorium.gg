import { expect, it, vi } from 'vitest'
import { winningListsObjects } from './winningListsR2'

it('lists and reads winning list objects from the catalogue bucket', async () => {
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const href = input instanceof Request ? input.url : String(input)
    const method = input instanceof Request ? input.method : init?.method
    if (method === 'PUT') return new Response(null, { status: 200 })
    if (href.includes('list-type=2')) {
      return new Response(
        '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>winning-lists/lists/a.txt</Key></Contents></ListBucketResult>',
      )
    }
    if (href.includes('/winning-lists/events.json')) return new Response(JSON.stringify([]))
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  const objects = winningListsObjects({
    R2_ACCOUNT_ID: '0'.repeat(32),
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
  } as unknown as NodeJS.ProcessEnv)
  expect(objects).not.toBeNull()
  await expect(objects!.get('events.json')).resolves.toEqual(new Uint8Array(Buffer.from('[]')))
  await expect(objects!.list('lists/')).resolves.toEqual(['lists/a.txt'])
  await objects!.put('events.json', new Uint8Array([1]), 'application/json')
  expect(fetch).toHaveBeenCalled()
  vi.unstubAllGlobals()
})

import { catalogueR2Client, r2Objects } from './r2Client'

export type WinningListsObjects = {
  get: (key: string) => Promise<Uint8Array | null>
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>
  list: (prefix: string) => Promise<string[]>
}

export function winningListsObjects(environment: NodeJS.ProcessEnv = process.env): WinningListsObjects | null {
  const r2 = catalogueR2Client(environment)
  if (!r2) return null
  const store = r2Objects(r2)
  return {
    get: (key) => store.get(`winning-lists/${key}`),
    put: (key, body, contentType) => store.put(`winning-lists/${key}`, body, { 'content-type': contentType, 'cache-control': 'no-store' }),
    async list(prefix) {
      const keys: string[] = []
      let token: string | undefined
      for (;;) {
        const url = new URL(r2.base)
        url.searchParams.set('list-type', '2')
        url.searchParams.set('prefix', `winning-lists/${prefix}`)
        if (token) url.searchParams.set('continuation-token', token)
        const response = await r2.client.fetch(url, { signal: AbortSignal.timeout(30_000) })
        if (!response.ok) throw new Error(`R2 list failed with HTTP ${response.status}`)
        const xml = await response.text()
        for (const match of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(match[1]!.slice('winning-lists/'.length))
        if (!xml.includes('<IsTruncated>true</IsTruncated>')) return keys
        token = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1]
        if (!token) return keys
      }
    },
  }
}

import { catalogueR2Client, r2Objects } from './r2Client'

export type WinningListsObjects = {
  get: (key: string) => Promise<Uint8Array | null>
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>
}

export function winningListsObjects(environment: NodeJS.ProcessEnv = process.env): WinningListsObjects | null {
  const r2 = catalogueR2Client(environment)
  if (!r2) return null
  const store = r2Objects(r2)
  return {
    get: (key) => store.get(`winning-lists/${key}`),
    put: (key, body, contentType) => store.put(`winning-lists/${key}`, body, { 'content-type': contentType, 'cache-control': 'no-store' }),
  }
}

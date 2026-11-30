import fs from 'node:fs/promises'
import path from 'node:path'
import { replaceFile } from './replaceFile'
import type { WinningListsObjects } from './winningListsR2'

const MANIFEST = 'manifest.json'
const textType = 'text/plain; charset=utf-8'
const jsonType = 'application/json'

type Manifest = { files: Record<string, string> }

const sha256 = async (bytes: Uint8Array) => {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const read = async (file: string) => {
  try {
    return await fs.readFile(file)
  } catch {
    return null
  }
}

async function filesUnder(directory: string, prefix = ''): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => [])
  const files = await Promise.all(
    entries.map(async (entry) => {
      const key = path.posix.join(prefix, entry.name)
      if (entry.isDirectory()) return filesUnder(path.join(directory, entry.name), key)
      return [key]
    }),
  )
  return files.flat()
}

export async function publishWinningListsSource(directory: string, objects: WinningListsObjects) {
  const files = (await filesUnder(directory)).filter((file) => file !== MANIFEST && !file.endsWith('.tmp'))
  const manifest: Manifest = { files: {} }
  for (const file of files.toSorted()) {
    const bytes = await fs.readFile(path.join(directory, file))
    const key = file === 'events.json' || file.startsWith('lists/') || file.startsWith('miniheadquarters/') ? file : null
    if (!key) continue
    manifest.files[key] = await sha256(bytes)
    const contentType = key.endsWith('.json') ? jsonType : textType
    await objects.put(key, bytes, contentType)
  }
  await objects.put(MANIFEST, new TextEncoder().encode(JSON.stringify(manifest)), jsonType)
  return manifest
}

export async function pullWinningListsSource(directory: string, objects: WinningListsObjects) {
  const raw = await objects.get(MANIFEST)
  if (!raw) return false
  const manifest = JSON.parse(new TextDecoder().decode(raw)) as Manifest
  await fs.mkdir(directory, { recursive: true })
  for (const [key, hash] of Object.entries(manifest.files ?? {})) {
    const file = path.join(directory, key)
    const local = await read(file)
    if (local && (await sha256(local)) === hash) continue
    const bytes = await objects.get(key)
    if (!bytes) throw new Error(`Winning lists R2 object missing: ${key}`)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await replaceFile(file, (temporary) => fs.writeFile(temporary, bytes))
  }
  await replaceFile(path.join(directory, MANIFEST), (temporary) => fs.writeFile(temporary, raw))
  return true
}

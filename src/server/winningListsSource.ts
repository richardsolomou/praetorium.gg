import fs from 'node:fs/promises'
import path from 'node:path'
import { replaceFile } from './replaceFile'
import type { WinningListsObjects } from './winningListsR2'

const MANIFEST = 'manifest.json'
const textType = 'text/plain; charset=utf-8'
const jsonType = 'application/json'

type Manifest = { files: Record<string, string> }

const sha256 = async (bytes: Uint8Array) => {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const read = async (file: string) => {
  try {
    return await fs.readFile(file)
  } catch {
    return null
  }
}

const safeKey = (key: string) => {
  if (
    key !== 'events.json' &&
    key !== 'discover-events.json' &&
    key !== 'listhammer.json' &&
    key !== 'listhammer-pages.json' &&
    key !== 'tournament-events.json' &&
    !key.startsWith('lists/') &&
    !key.startsWith('miniheadquarters/')
  )
    return null
  const normalized = path.posix.normalize(key)
  if (normalized !== key || normalized.startsWith('../') || normalized.includes('/../')) return null
  return normalized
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
  const remoteRaw = await objects.get(MANIFEST).catch(() => null)
  const remote = (() => {
    if (!remoteRaw) return {} as Record<string, string>
    try {
      return (JSON.parse(new TextDecoder().decode(remoteRaw)) as Manifest).files ?? {}
    } catch {
      return {} as Record<string, string>
    }
  })()
  const files = (await filesUnder(directory)).filter((file) => file !== MANIFEST && !file.endsWith('.tmp'))
  const manifest: Manifest = { files: {} }
  for (const file of files.toSorted()) {
    const key = safeKey(file)
    if (!key) continue
    const bytes = await fs.readFile(path.join(directory, file))
    const hash = await sha256(bytes)
    manifest.files[key] = hash
    if (remote[key] === hash) continue
    const contentType = key.endsWith('.json') ? jsonType : textType
    await objects.put(key, bytes, contentType)
  }
  const encoded = new TextEncoder().encode(JSON.stringify(manifest))
  if (!remoteRaw || (await sha256(remoteRaw)) !== (await sha256(encoded))) {
    await objects.put(MANIFEST, encoded, jsonType)
  }
  return manifest
}

export async function pullWinningListsSource(directory: string, objects: WinningListsObjects) {
  const raw = await objects.get(MANIFEST)
  if (!raw) return false
  const manifest = JSON.parse(new TextDecoder().decode(raw)) as Manifest
  await fs.mkdir(directory, { recursive: true })
  for (const [key, hash] of Object.entries(manifest.files ?? {})) {
    const safe = safeKey(key)
    if (!safe) continue
    const file = path.join(directory, safe)
    const local = await read(file)
    if (local && (await sha256(local)) === hash) continue
    const bytes = await objects.get(safe)
    if (!bytes) throw new Error(`Winning lists R2 object missing: ${safe}`)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await replaceFile(file, (temporary) => fs.writeFile(temporary, bytes))
  }
  await replaceFile(path.join(directory, MANIFEST), (temporary) => fs.writeFile(temporary, raw))
  return true
}

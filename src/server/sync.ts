import fs from 'node:fs'
import { hash } from 'node:crypto'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { type ReleaseArchive } from './releasePins.ts'
import { boundedBytes } from './boundedBody'
import { fetchWithRetry } from './fetch'
import { replaceDirectory } from './replaceDirectory'
import type { SyncStatus } from '../contracts/serviceStatus'

export type SyncState = { status: SyncStatus; detail: string | null }

async function boundedDownload(url: URL, label: string, limit: number) {
  const response = await fetchWithRetry(url)
  if (!response.ok) throw new Error(`${label} answered ${response.status}`)
  return boundedBytes(response, limit, `${label} exceeds ${limit} bytes`)
}

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024
const MAX_EXTRACTED_BYTES = 512 * 1024 * 1024

export async function fetchInto(repository: string, revision: string, target: string, sourcePath?: string) {
  const response = await fetchWithRetry(`https://codeload.github.com/${repository}/zip/${revision}`)
  if (!response.ok) throw new Error(`${repository} answered ${response.status}`)
  const archive = await boundedBytes(response, MAX_ARCHIVE_BYTES, `${repository} archive exceeds ${MAX_ARCHIVE_BYTES} bytes`)
  extractSourceArchive(archive, repository, target, sourcePath)
}

/** Checked against its pinned SHA-256 before any file of it is laid out. */
export async function fetchReleaseInto(source: ReleaseArchive, target: string) {
  const url = new URL(`https://github.com/${source.repository}/releases/download/${source.release}/${source.asset}`)
  const archive = await boundedDownload(url, source.asset, MAX_RELEASE_BYTES)
  if (hash('sha256', archive) !== source.revision) throw new Error(`${source.asset} does not match the pinned revision`)
  const staging = `${target}.incoming`
  fs.rmSync(staging, { recursive: true, force: true })
  for (const [name, bytes] of ustarFiles(archive)) {
    const file = path.resolve(staging, name)
    if (!file.startsWith(`${path.resolve(staging)}${path.sep}`)) throw new Error(`${source.asset} contains an unsafe path`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, bytes)
  }
  replaceDirectory(staging, target)
}

// A release carries the datasheets and points it summarizes as well, about 70 MB a rules version.
const MAX_RELEASE_BYTES = 128 * 1024 * 1024

/**
 * Refuses any entry but a regular file, such as a link; a PAX header is read only for the long path the ustar name
 * field cannot hold.
 */
function* ustarFiles(archive: Uint8Array): Generator<[string, Uint8Array]> {
  const text = (start: number, length: number) => new TextDecoder().decode(archive.subarray(start, start + length)).replace(/\0.*$/s, '')
  let longPath: string | undefined
  for (let at = 0; at + 512 <= archive.length;) {
    if (archive.subarray(at, at + 512).every((byte) => byte === 0)) return
    if (text(at + 257, 5) !== 'ustar') throw new Error('release archive is not ustar')
    const type = text(at + 156, 1)
    const prefix = text(at + 345, 155)
    const name = longPath ?? `${prefix ? `${prefix}/` : ''}${text(at, 100)}`
    const size = Number.parseInt(text(at + 124, 12).trim() || '0', 8)
    if (!Number.isSafeInteger(size) || at + 512 + size > archive.length) throw new Error(`release archive entry ${name} is truncated`)
    const body = archive.slice(at + 512, at + 512 + size)
    longPath = undefined
    if (type === 'x') longPath = /(?:^|\n)\d+ path=([^\n]+)\n/.exec(new TextDecoder().decode(body))?.[1]
    else if (type === '0' || type === '') yield [name, body]
    else if (type !== '5') throw new Error(`release archive entry ${name} is not a regular file`)
    at += 512 + Math.ceil(size / 512) * 512
  }
}

/** Strips the archive's single top-level directory, keeps only `sourcePath`, and swaps the whole in at once. */
export function extractSourceArchive(compressed: Uint8Array, repository: string, target: string, sourcePath?: string) {
  if (compressed.length > MAX_ARCHIVE_BYTES) throw new Error(`${repository} archive exceeds ${MAX_ARCHIVE_BYTES} bytes`)
  const archive = unzipSync(compressed)
  const staging = `${target}.incoming`
  fs.rmSync(staging, { recursive: true, force: true })
  const stagingRoot = `${path.resolve(staging)}${path.sep}`
  let extracted = 0

  for (const [entry, bytes] of Object.entries(archive)) {
    const relative = entry.split('/').slice(1).join('/')
    if (!relative || entry.endsWith('/')) continue
    if (sourcePath && relative !== sourcePath && !relative.startsWith(`${sourcePath}/`)) continue
    const file = path.resolve(staging, relative)
    if (!file.startsWith(stagingRoot)) throw new Error(`${repository} archive contains an unsafe path`)
    extracted += bytes.length
    if (extracted > MAX_EXTRACTED_BYTES) throw new Error(`${repository} expands beyond ${MAX_EXTRACTED_BYTES} bytes`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, bytes)
  }

  if (!extracted) throw new Error(`${repository} archive contains no files under ${sourcePath ?? 'its root'}`)

  replaceDirectory(staging, target)
}

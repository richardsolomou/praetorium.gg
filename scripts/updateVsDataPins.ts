// Pins each rules version's summaries in catalogue/sources.json to VS Data's newest release of it within the pinned
// release's MAJOR, by the digest GitHub records for the asset. Prints the releases it moved as a Markdown list, and
// nothing when every pin is current. With `--held <file>`, writes there each pin and the newest release above its MAJOR
// that it holds back, as `<pinned tag> <held tag>` lines.
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { isEntryPoint } from './lib/entryPoint.ts'

const SOURCES = 'catalogue/sources.json'
const pinSchema = z.looseObject({ release: z.string(), asset: z.string(), revision: z.string() })
const sourcesSchema = z.looseObject({ summaries: pinSchema.extend({ repository: z.string(), earlier: z.array(pinSchema) }) })
const releaseSchema = z.object({
  tag_name: z.string(),
  draft: z.boolean(),
  assets: z.array(z.object({ name: z.string(), digest: z.string().nullable() })),
})
type Pin = z.infer<typeof pinSchema>
type Release = z.infer<typeof releaseSchema>

// A tag is `rules-<line>-vMAJOR.MINOR.PATCH`.
const lineOf = (tag: string) => tag.slice(0, tag.lastIndexOf('-v') + 2)
const versionOf = (tag: string) => {
  const version = tag.slice(lineOf(tag).length)
  return /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : null
}
const newer = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!
  return false
}

/**
 * The newest of `tags` a pin at `pinned` moves to: its line's newest release with the same MAJOR, if newer than the pin.
 * A MAJOR release changes what a reader must understand, so the updater never crosses one, `0.x` included: a person
 * pins the first release of a new MAJOR by hand.
 */
export function nextRelease(pinned: string, tags: readonly string[]): string | null {
  const current = versionOf(pinned)
  if (!current) return null
  let best: { tag: string; version: number[] } | null = null
  for (const tag of tags) {
    const version = versionOf(tag)
    if (lineOf(tag) !== lineOf(pinned) || !version || version[0] !== current[0]) continue
    if (newer(version, best?.version ?? current)) best = { tag, version }
  }
  return best?.tag ?? null
}

/** The newest of `tags` on a pin's line with a higher MAJOR than `pinned`, which the updater leaves to a person. */
export function heldMajor(pinned: string, tags: readonly string[]): string | null {
  const current = versionOf(pinned)
  if (!current) return null
  let best: { tag: string; version: number[] } | null = null
  for (const tag of tags) {
    const version = versionOf(tag)
    if (lineOf(tag) !== lineOf(pinned) || !version || version[0]! <= current[0]!) continue
    if (!best || newer(version, best.version)) best = { tag, version }
  }
  return best?.tag ?? null
}

/** `<pinned tag> <held tag>` for each pin, the current and the earlier ones, that a release above its MAJOR waits on. */
export function heldLines(summaries: Pin & { earlier: readonly Pin[] }, tags: readonly string[]) {
  return [summaries, ...summaries.earlier].flatMap((pin) => {
    const major = heldMajor(pin.release, tags)
    return major ? [`${pin.release} ${major}`] : []
  })
}

async function releasesOf(repository: string, token: string | undefined) {
  const all: Release[] = []
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`, {
      headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    })
    if (!response.ok) throw new Error(`GitHub releases: ${response.status}`)
    const batch = z.array(releaseSchema).parse(await response.json())
    all.push(...batch.filter((release) => !release.draft))
    if (batch.length < 100) return all
  }
}

if (isEntryPoint(import.meta.url)) {
  const { values } = parseArgs({ options: { held: { type: 'string' } } })
  // Validated, but written back as read, so the file keeps its key order.
  const sources = JSON.parse(fs.readFileSync(SOURCES, 'utf8')) as z.infer<typeof sourcesSchema>
  sourcesSchema.parse(sources)
  const published = await releasesOf(sources.summaries.repository, process.env.GITHUB_TOKEN)
  const tags = published.map((release) => release.tag_name)
  // Before any pin moves, so a held release still reaches the owner when a move below fails.
  const held = heldLines(sources.summaries, tags)
  if (values.held) fs.writeFileSync(values.held, held.map((line) => `${line}\n`).join(''))
  const moved: string[] = []
  const update = (pin: Pin) => {
    const tag = nextRelease(pin.release, tags)
    const next = tag && published.find((release) => release.tag_name === tag)
    if (!next) return
    // An asset is named after its release's version, as `vs-data-mfm-1-7-rule-summaries-v0.1.0.tar`.
    const assetName = pin.asset.replace(/-v\d+\.\d+\.\d+\.tar$/, `-v${next.tag_name.slice(lineOf(next.tag_name).length)}.tar`)
    const digest = next.assets.find((asset) => asset.name === assetName)?.digest
    if (!digest?.startsWith('sha256:')) throw new Error(`${next.tag_name} has no digest for ${assetName}`)
    moved.push(`- ${pin.release} -> ${next.tag_name}`)
    Object.assign(pin, { release: next.tag_name, asset: assetName, revision: digest.slice('sha256:'.length) })
  }
  update(sources.summaries)
  sources.summaries.earlier.forEach(update)

  if (moved.length) fs.writeFileSync(SOURCES, `${JSON.stringify(sources, null, 2)}\n`)
  for (const line of moved) console.log(line)
}

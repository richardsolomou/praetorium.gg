/** Each key is the tag that opens a changeset, such as `[simulator]`. */
export const RELEASE_AREAS = {
  rosters: 'Army building',
  simulator: 'Simulator',
  battles: 'Battles',
  events: 'Groups and events',
  reference: 'Rules and datasheets',
  assistant: 'AI assistants',
  app: 'Everywhere else',
} as const

export type ReleaseArea = keyof typeof RELEASE_AREAS

/** `area` is null for an entry written before tags. */
export type ReleaseChange = { area: ReleaseArea | null; text: string }

/** `date` is the UTC day it shipped, `features` its minor or major changesets and `fixes` its patches. */
export type ReleaseNote = { version: string; date: string | null; features: ReleaseChange[]; fixes: ReleaseChange[] }

const areaTag = /^\[(\w+)\]\s+/

export function releaseChange(entry: string): ReleaseChange {
  const tag = areaTag.exec(entry)?.[1]
  if (!tag || !Object.hasOwn(RELEASE_AREAS, tag)) return { area: null, text: entry }
  return { area: tag as ReleaseArea, text: entry.replace(areaTag, '') }
}

/** Enough to cover the weekly notice when it is a few days late. */
export const RELEASE_DAYS = 14

const releaseHeading = /^## (\d+\.\d+\.\d+)(?: \((\d{4}-\d{2}-\d{2})\))?\s*$/

export function parseReleaseNotes(changelog: string, limit: number): ReleaseNote[] {
  const releases: ReleaseNote[] = []
  let changes: ReleaseChange[] = []
  for (const line of changelog.split('\n')) {
    const heading = releaseHeading.exec(line)
    if (heading) {
      releases.push({ version: heading[1]!, date: heading[2] ?? null, features: [], fixes: [] })
      changes = releases.at(-1)!.fixes
      continue
    }
    const release = releases.at(-1)
    if (!release) continue
    const section = /^### (Major|Minor|Patch) Changes/.exec(line)
    if (section) {
      changes = section[1] === 'Patch' ? release.fixes : release.features
      continue
    }
    const change = /^- (?:[0-9a-f]{7,40}: )?(.+)$/.exec(line)
    if (change) changes.push(releaseChange(change[1]!.trim()))
    else if (/^ {2}\S/.test(line) && changes.length) changes.at(-1)!.text += ` ${line.trim()}`
  }
  return releases.filter((release) => release.features.length + release.fixes.length).slice(0, limit)
}

export function recentReleaseNotes(changelog: string, days: number) {
  const notes = parseReleaseNotes(changelog, Infinity)
  const recent = new Set([...new Set(notes.map((note) => note.date))].slice(0, days))
  return notes.filter((note) => recent.has(note.date))
}

/** `current` holds the releases `recentReleaseNotes` keeps; the rest archive by the month each shipped. */
export function archiveChangelog(changelog: string, days: number) {
  const lines = changelog.split('\n')
  const oldest = recentReleaseNotes(changelog, days).at(-1)
  const start = lines.findIndex((line) => releaseHeading.exec(line)?.[1] === oldest?.version)
  const end = oldest ? lines.findIndex((line, index) => index > start && releaseHeading.test(line)) : -1
  const archived = new Map<string, string>()
  if (end === -1) return { current: changelog, archived }
  let month = 'undated'
  for (const line of lines.slice(end)) {
    month = releaseHeading.exec(line)?.[2]?.slice(0, 7) ?? month
    archived.set(month, `${archived.get(month) ?? ''}${line}\n`)
  }
  return { current: lines.slice(0, end).join('\n'), archived }
}

export function dateReleaseHeadings(changelog: string, date: string) {
  return changelog.replace(/^## (\d+\.\d+\.\d+)[ \t]*$/gm, `## $1 (${date})`)
}

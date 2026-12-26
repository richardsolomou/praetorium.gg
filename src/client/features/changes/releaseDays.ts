import type { ReleaseChange, ReleaseNote } from '../../../core/releaseNotes'
import type { Story } from './stories'

/** `anchor` is on the first row a release has on the page, so a link to the release lands there. */
export type Row = { change: ReleaseChange; version: string; anchor?: string }
export type Day = { date: string; stories: { story: Story; anchor?: string }[]; shown: Row[]; more: Row[]; fixes: Row[] }

/** Lines a day shows before the rest fold away, fewer beside a picture. */
const SHOWN = 4

/** Each area's newest before any area's second, so one busy area doesn't take every line a day shows. */
export function varied(rows: readonly Row[]) {
  const seen = new Map<string | null, number>()
  return rows
    .map((row) => {
      const turn = seen.get(row.change.area) ?? 0
      seen.set(row.change.area, turn + 1)
      return { row, turn }
    })
    .toSorted((left, right) => left.turn - right.turn)
    .map(({ row }) => row)
}

/** The releases by day, newest first, with each day's stories in place of the lines that open with their titles. */
export function releaseDays(notes: readonly ReleaseNote[], stories: readonly Story[]): Day[] {
  const dates = [...new Set(notes.flatMap(({ date }) => (date ? [date] : [])))]
  return dates.map((date) => {
    const releases = notes.filter((note) => note.date === date)
    const rows = (kind: 'features' | 'fixes') =>
      releases.flatMap((release) => release[kind].map((change): Row => ({ change, version: release.version })))
    const features = rows('features')
    const pictured = stories.filter((story) => story.date === date)
    const tells = (story: Story, row: Row) => row.change.text.startsWith(story.title)
    const lines = varied(features.filter((row) => !pictured.some((story) => tells(story, row))))
    const room = pictured.length ? SHOWN - 1 : SHOWN
    // One left over shows too, rather than a fold of one.
    const cut = lines.length === room + 1 ? lines.length : room
    const anchored = new Set<string>()
    const anchor = (version: string | undefined) => {
      if (!version || anchored.has(version)) return {}
      anchored.add(version)
      return { anchor: `release-${version}` }
    }
    const place = (each: Row): Row => ({ ...each, ...anchor(each.version) })
    return {
      date,
      stories: pictured.map((story) => ({ story, ...anchor(features.find((row) => tells(story, row))?.version) })),
      shown: lines.slice(0, cut).map(place),
      more: lines.slice(cut).map(place),
      fixes: rows('fixes').map(place),
    }
  })
}

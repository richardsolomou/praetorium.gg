/** A choice parity output in `--from`, which the retired `vsDataChoiceParity.ts --json` wrote: each compared datasheet and the checks it differs on that keep it off VS Data. */
export type ChoiceParityResult = {
  edition: string
  units: { unit: string; held?: string; differences: Record<string, string[]> }[]
  /** The units the picker offers only by a `vs:` entry no catalogue datasheet stands for, which a list adds as VS picks. */
  vsOnly?: string[]
}

/**
 * The units the builder adds as VS picks in a rules version, each once: those `vsNativeUnits.json` holds and those the
 * picker offers only by a `vs:` entry, which are VS picks without a place in that file.
 */
export const builtAsVsPicks = (native: readonly string[] = [], choice?: Pick<ChoiceParityResult, 'vsOnly'>) =>
  new Set([...native, ...(choice?.vsOnly ?? [])])

/** One thing measured: done, or not with the short reason the parity tool gives. */
export type Item = { name: string; done: boolean; reason?: string }
export type Group = { label: string; items: Item[] }
export type Section = { title: string; groups: Group[] }
export type Row = { kind: string; done: number; total: number }

/** GitHub refuses an issue body over 65,536 characters; the rest is headroom for the markers and edits by hand. */
export const BODY_LIMIT = 60_000
const REASON_LENGTH = 140

/** Text a parity tool wrote, made safe inside a Markdown list item: one line, no table pipes or HTML. */
const inline = (text: string) => text.replace(/\s+/g, ' ').replace(/[|<>]/g, (character) => `\\${character}`)

/** The first check a datasheet differs on, with its first detail and how many more there are, cut to one short line. */
export function reasonOf(differences: Record<string, string[]>): string | undefined {
  const [check, details] = Object.entries(differences)[0] ?? []
  if (!check || !details?.length) return undefined
  const more = Object.values(differences).reduce((total, list) => total + list.length, 0) - 1
  const reason = `${check}: ${inline(details[0]!)}`
  const cut = reason.length > REASON_LENGTH ? `${reason.slice(0, REASON_LENGTH - 1)}…` : reason
  return more ? `${cut} (+${more} more)` : cut
}

export const percent = ({ done, total }: Pick<Row, 'done' | 'total'>) => (total ? `${((100 * done) / total).toFixed(1)}%` : '–')

export const rowOf = (kind: string, items: readonly Item[]): Row => ({
  kind,
  done: items.filter((item) => item.done).length,
  total: items.length,
})

const itemLine = (item: Item) => `- [${item.done ? 'x' : ' '}] ${inline(item.name)}${item.reason && !item.done ? ` — ${item.reason}` : ''}`

type Mode = 'all' | 'remaining' | 'counts'
/** A group this short is listed even where its section falls back to counts. */
const SHORT_GROUP = 10

/** A faction's collapsed checklist: every item, only those left to do, or only the counts when even that is too long. */
export function renderSection(section: Section, mode: Mode): string {
  const counts = section.groups.flatMap((group) => {
    if (!group.items.length) return []
    const { done } = rowOf(group.label, group.items)
    const label = group.label.toLowerCase()
    return [done ? `${done} of ${group.items.length} ${label}` : `${group.items.length} ${label} left`]
  })
  const lines = [`<details><summary><b>${inline(section.title)}</b>: ${counts.join(', ')}</summary>`, '']
  for (const group of section.groups) {
    if (!group.items.length) continue
    const left = group.items.filter((item) => !item.done)
    if (mode === 'counts' && left.length > SHORT_GROUP) {
      lines.push(`**${group.label}**: ${left.length} left, too many to list here.`, '')
      continue
    }
    const shown = mode === 'all' ? group.items : left
    if (!shown.length) continue
    lines.push(`**${group.label}**${mode === 'remaining' ? ' (only those left)' : ''}`, ...shown.map(itemLine), '')
  }
  lines.push('</details>')
  return lines.join('\n')
}

/**
 * The body with every section in full where it fits under `limit`; else the longest sections list only what is left, one at
 * a time, then only their counts, and last as many sections as fit with how many more there are. It never passes `limit`.
 */
export function fitSections(head: string, sections: readonly Section[], limit = BODY_LIMIT): string {
  const join = (parts: readonly string[]) => [head, ...parts].join('\n\n')
  const parts = sections.map((section) => renderSection(section, 'all'))
  const longest = sections.map((_, at) => at).toSorted((one, other) => parts[other]!.length - parts[one]!.length)
  for (const mode of ['remaining', 'counts'] as const) {
    if (join(parts).length <= limit) return join(parts)
    for (const at of longest) {
      parts[at] = renderSection(sections[at]!, mode)
      if (join(parts).length <= limit) return join(parts)
    }
  }
  for (let kept = parts.length - 1; kept >= 0; kept--) {
    const body = join([...parts.slice(0, kept), `…and ${parts.length - kept} more, too many to show here.`])
    if (body.length <= limit) return body
  }
  return `${head.slice(0, limit - 1)}…`
}

/** A Markdown table of rows, one column of done / total / % per rules version. */
export function renderTable(columns: readonly string[], rows: readonly { kind: string; cells: readonly (Row | null)[] }[]): string {
  const cell = (row: Row | null) => (row ? `${row.done} / ${row.total} (${percent(row)})` : '–')
  return [
    `| Measure | ${columns.map(inline).join(' | ')} |`,
    `| --- | ${columns.map(() => '---:').join(' | ')} |`,
    ...rows.map((row) => `| ${inline(row.kind)} | ${row.cells.map(cell).join(' | ')} |`),
  ].join('\n')
}

/** The marker an issue body carries its headline numbers in, so the next run can tell whether they moved. */
const HEADLINE = /<!-- progress-headline (\{.*?\}) -->/

export const headlineMarker = (headline: Readonly<Record<string, number>>) => `<!-- progress-headline ${JSON.stringify(headline)} -->`

export function headlineIn(body: string): Record<string, number> | null {
  const found = HEADLINE.exec(body)?.[1]
  return found ? (JSON.parse(found) as Record<string, number>) : null
}

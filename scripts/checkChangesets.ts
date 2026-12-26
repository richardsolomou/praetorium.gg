import { parseChangesetFile } from '@changesets/parse'
import { readdirSync, readFileSync } from 'node:fs'
import { RELEASE_AREAS, releaseChange } from '../src/core/releaseNotes.ts'
import { RELEASE_PACKAGES } from './releaseTag.ts'

// Changesets fails on a bad file, or on a package the release doesn't tag, only at release time, after the pull request merged.
const [appName, ...otherNames] = RELEASE_PACKAGES.map(
  ({ dir }) => (JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { name: string }).name,
)
const packageNames = new Set([appName, ...otherNames])
const areaTags = Object.keys(RELEASE_AREAS)
  .map((area) => `[${area}]`)
  .join(', ')
const WORDS_MAX = 22
const errors: string[] = []
for (const file of readdirSync('.changeset').filter((name) => name.endsWith('.md') && name !== 'README.md')) {
  const path = `.changeset/${file}`
  try {
    const { releases, summary } = parseChangesetFile(readFileSync(path, 'utf8'))
    for (const { name } of releases) if (!packageNames.has(name)) errors.push(`${path}: unknown package ${JSON.stringify(name)}`)
    // What's new groups the app's changes by this tag.
    if (releases.some(({ name }) => name === appName) && !releaseChange(summary).area)
      errors.push(`${path}: start the summary with one of ${areaTags}`)
    // What's new shows it as one line among many, so a long one hides the others.
    const words = releaseChange(summary).text.split(/\s+/).length
    if (releases.some(({ name }) => name === appName) && words > WORDS_MAX)
      errors.push(`${path}: shorten the summary from ${words} words to ${WORDS_MAX} at most, about fifteen`)
    // Changesets keeps every paragraph in one changelog entry, which What's new shows as one change.
    if (/\n\s*\n/.test(summary)) errors.push(`${path}: keep the summary to one paragraph and give each other change its own changeset`)
  } catch {
    errors.push(`${path}: missing or invalid frontmatter`)
  }
}
for (const error of errors) console.error(error)
if (errors.length) process.exitCode = 1

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * These words survive only in the shared links docs/development/groups-and-tournaments.md lists. Code still calls a round robin a
 * league, so only the player docs, which hold copy alone, are checked for that word.
 */
const EXEMPT = [
  /^catalogue\//,
  // Real lists as imported, whose catalogue ids and event names are not ours to word.
  /^scripts\/seedPreviewTournamentLists\.json$/,
  /^CHANGELOG\.md$/,
  /^changelog\//,
  /^\.changeset\//,
  /^e2e\/durations\.json$/,
  /^docs\/development\/groups-and-tournaments\.md$/,
  /^src\/routes\/clubs\./,
  /^scripts\/checkVocabulary\.ts$/,
]

/** The bare words stay legal only where they are data: a quoted name and the legacy `/clubs` address. */
const STORED_FORMS = /(['"`])clubs?\1|(?<![\w-])clubs(?=: )|\/clubs\b/g
const LOOKALIKES = /trench club|listforge\.club|season[ -]ticket/gi

const WORD = /[\w$:/-]*(?:club|season)[\w$:/-]*/gi
const SEALED_GAME = /sealed[\s_-]?games?/gi
const PLAYER_DOCS = /^src\/client\/features\/docs\/content\//
const LEAGUE = /\bleagues?\b(?! of votann)/gi
// Paths and resource keys are checked a segment at a time, so `/clubs/…` reads as its stored part.
const segments = (word: string) =>
  word
    .split(/[/:$]+/)
    .map((part) => part.replace(/^-+|-+$/g, ''))
    .filter((part) => /club|season/i.test(part))

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file && !EXEMPT.some((pattern) => pattern.test(file)) && !/\.(png|jpg|webp|ico|woff2?|wasm|zip)$/.test(file))

const problems = files.flatMap((file) => {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  return text.split('\n').flatMap((line, at) => {
    const words = [
      ...(line.replace(LOOKALIKES, '').replace(STORED_FORMS, '').match(WORD) ?? []).flatMap(segments),
      ...(line.match(SEALED_GAME) ?? []),
      ...(PLAYER_DOCS.test(file) ? (line.match(LEAGUE) ?? []) : []),
    ]
    return words.length ? [`${file}:${at + 1}: ${[...new Set(words)].join(', ')}`] : []
  })
})

if (problems.length) {
  console.error('Say group, round robin, hidden-list game or tournament, as docs/development/groups-and-tournaments.md defines them:')
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { VsDataMissionPack } from '../shared/vsData'

type FixtureRecord = {
  kind: string
  id: string
  aliases: string[]
  /** A summary record's text; a record of another category gives its `data` instead. */
  summary?: string
  name?: string
  category?: string
  /** A summary record's further data, such as a Stratagem's typed fields, or another record's whole data. */
  data?: unknown
  attribution?: { credit: string; url: string; licence: string }
  /** The entries the record's identity entry references, as an ability its unit. */
  references?: { kind: string; id: string }[]
}

/** The files of a VS Data catalogue release holding `records`, and identity `entries` without records, as an archive lays them out. */
export function vsDataReleaseFiles(
  records: FixtureRecord[],
  update = 'MFM 1.6',
  entries: {
    kind: string
    id: string
    name: string
    aliases?: string[]
    absent?: true
    retired?: { replacedBy: string[] }
    references?: { kind: string; id: string }[]
  }[] = [],
  localisation: Record<string, { kind: string; id: string; display?: string; aliases?: { name: string }[] }[]> = {},
): [string, string][] {
  const rulesVersion = { edition: '11th', update }
  const identity = JSON.stringify({
    formatVersion: 1,
    revision: 1,
    rulesVersion,
    entries: [
      ...records.map(({ kind, id, aliases, summary, name, references }) => ({
        kind,
        id,
        name: name ?? summary?.split(' ')[0],
        aliases,
        ...(references ? { references } : {}),
      })),
      ...entries,
    ],
  })
  const recordFiles = records.map(({ kind, id, summary, attribution, category = 'rules-reference', data }): [string, string] => [
    `records/${category}/${kind}/${id}.json`,
    JSON.stringify({
      formatVersion: 1,
      kind,
      id,
      rulesVersion,
      source: { title: 'An app build' },
      ...(attribution ? { attribution: { ...attribution, revision: 'abc', changes: 'Adapted.' } } : {}),
      data:
        summary === undefined
          ? data
          : {
              summary,
              citations: [{ type: 'publisher', title: 'A faction pack', url: 'https://example.com/pack.pdf', page: '3' }],
              ...(data as Record<string, unknown> | undefined),
            },
    }),
  ])
  const localisationFiles = Object.entries(localisation).map(([language, named]): [string, string] => [
    `localisation/${language}.json`,
    JSON.stringify({ formatVersion: 1, language, rulesVersion, entries: named }),
  ])
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
  const manifest = JSON.stringify({
    formatVersion: 1,
    release: '0.1.0',
    revision: 1,
    rulesVersion,
    identity: { path: 'identity.json', sha256: sha256(identity) },
    localisation: localisationFiles.map(([file, text]) => ({
      language: file.slice('localisation/'.length, -'.json'.length),
      path: file,
      sha256: sha256(text),
    })),
    schemas: [],
    categories: [...new Set(['rules-reference', ...records.map((record) => record.category ?? 'rules-reference')])]
      .toSorted()
      .map((name) => ({
        name,
        status: 'partial',
        sources: [],
        records: recordFiles
          .flatMap(([file, text], at) =>
            (records[at]!.category ?? 'rules-reference') === name
              ? [{ kind: records[at]!.kind, id: records[at]!.id, path: file, sha256: sha256(text) }]
              : [],
          )
          .toSorted((left, right) => (`${left.kind}:${left.id}` < `${right.kind}:${right.id}` ? -1 : 1)),
      })),
  })
  return [['manifest.json', manifest], ['identity.json', identity], ...recordFiles, ...localisationFiles]
}

export function writeFiles(directory: string, files: [string, string][]) {
  for (const [file, text] of files) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true })
    fs.writeFileSync(path.join(directory, file), text)
  }
}

/** A mission pack with nothing in it but what a test gives. */
export const missionPack = (parts: Partial<VsDataMissionPack> = {}): VsDataMissionPack => ({
  formatVersion: 1,
  id: 'test-pack',
  name: 'Test Pack',
  caps: { primary: {}, secondary: {}, fixedSecondaryPerCard: {} },
  dispositions: [],
  deployments: [],
  layouts: [],
  primaries: [],
  secondaries: [],
  twists: [],
  actions: [],
  ...parts,
})

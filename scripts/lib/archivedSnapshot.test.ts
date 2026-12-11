import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { archivedSnapshot } from './archivedSnapshot'

describe('archivedSnapshot', () => {
  const directories: string[] = []
  const snapshot = (...folders: string[]) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'archived-snapshot-'))
    directories.push(directory)
    for (const folder of [...folders, 'summaries']) fs.mkdirSync(path.join(directory, folder))
    return directory
  }
  afterEach(() => directories.splice(0).forEach((directory) => fs.rmSync(directory, { recursive: true, force: true })))

  it('reads a snapshot that holds BSData and Game Datacards', () => {
    const directory = snapshot('definitions', 'datacards')
    expect(archivedSnapshot(directory)).toBe(path.resolve(directory))
  })

  it('refuses a VS Data-only snapshot, naming what it lacks', () => {
    expect(() => archivedSnapshot(snapshot())).toThrow(/holds no BSData snapshot \(no definitions or datacards folder\)/)
    expect(() => archivedSnapshot(snapshot('definitions'))).toThrow(/\(no datacards folder\)/)
  })
})

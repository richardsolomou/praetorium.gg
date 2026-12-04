import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { CombatAnswer, CombatRequest } from '../core/combatMatchup'

type Saved = [CombatRequest, CombatAnswer]

/**
 * Combat answers on disk, one JSON line each, in a file named by the hash of the engine bundle that computed them.
 *
 * An answer depends only on its request and the engine, so a restart on the same engine reuses every saved answer and a
 * new engine starts empty. Replicas overlapping during a deploy append to the same file; a line one of them left half
 * written is skipped. Saving starts once `load` has settled, because trimming replaces the file.
 */
export function combatAnswerStore(directory: string, engineFile: string, onError: (error: unknown) => void = () => undefined) {
  const engine = createHash('sha256').update(fs.readFileSync(engineFile)).digest('hex').slice(0, 16)
  const file = path.join(directory, `${engine}.jsonl`)
  let loaded = false
  let output: fs.WriteStream | null | undefined
  const failed = (error: unknown) => {
    output = null
    onError(error)
  }
  async function read(maxBytes: number) {
    await fs.promises.mkdir(directory, { recursive: true })
    for (const name of await fs.promises.readdir(directory))
      if (name.endsWith('.jsonl') && name !== path.basename(file)) await fs.promises.rm(path.join(directory, name), { force: true })
    const text = await fs.promises.readFile(file, 'utf8').catch(() => '')
    const lines = text.split('\n').filter(Boolean)
    const kept: string[] = []
    let bytes = 0
    for (let at = lines.length - 1; at >= 0; at--) {
      bytes += lines[at]!.length + 1
      if (bytes > maxBytes) break
      kept.push(lines[at]!)
    }
    const saved = kept.toReversed().flatMap((line) => {
      try {
        return [JSON.parse(line) as Saved]
      } catch {
        return []
      }
    })
    // Only an oversized file is rewritten: a replica still appending keeps writing to the copy a rewrite replaces.
    if (kept.length < lines.length) {
      const trimmed = `${file}.${process.pid}`
      await fs.promises.writeFile(trimmed, saved.map((entry) => `${JSON.stringify(entry)}\n`).join(''))
      await fs.promises.rename(trimmed, file)
    }
    return saved
  }

  return {
    /** The newest saved answers that fit in `maxBytes`, oldest first, after deleting other engines' files. */
    async load(maxBytes: number): Promise<Saved[]> {
      try {
        return await read(maxBytes)
      } catch (error) {
        onError(error)
        return []
      } finally {
        loaded = true
      }
    },
    save(request: CombatRequest, answer: CombatAnswer) {
      if (!loaded || output === null) return
      output ??= fs.createWriteStream(file, { flags: 'a' }).on('error', failed)
      output.write(`${JSON.stringify([request, answer])}\n`)
    },
    async close() {
      const open = output
      output = null
      if (open) await new Promise<void>((resolve) => open.end(resolve))
    },
  }
}

export type CombatAnswerStore = ReturnType<typeof combatAnswerStore>

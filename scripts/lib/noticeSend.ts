import fs from 'node:fs'

/** `--send [--limit <n>]`, and the file whose presence stops a send before its next batch. */
export function noticeSend(values: { send?: boolean; limit?: string }, stopFile: string) {
  const limit = values.limit === undefined ? undefined : Number(values.limit)
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')
  if (limit !== undefined && !values.send) throw new Error('--limit only applies to --send')
  return {
    limit,
    stop: () => (fs.existsSync(stopFile) ? `stopped by ${stopFile}` : undefined),
    due: ({ due, sent }: { due: number; sent: number }) => `${due} notices ${values.send ? 'due' : 'it would send'}, ${sent} sent`,
    finish(counts: { stopped?: string | undefined }, pushes: string) {
      if (values.send) console.log(pushes)
      if (counts.stopped) console.log(counts.stopped)
      // A guest seat's or practice opponent's notice is never kept, so `sent` can fall short of `due` on a run that finished.
      process.exitCode = counts.stopped ? 1 : 0
    },
  }
}

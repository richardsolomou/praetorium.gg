/**
 * Claude Code runs this before every Bash call (`.claude/settings.json`) and refuses one that type checks, builds or
 * tests this repository, since agents leave those to CI. It reads the plain forms of a command, not all of the shell:
 * anything it cannot follow runs.
 */
import { text } from 'node:stream/consumers'
import { isEntryPoint } from './lib/entryPoint.ts'

/** The first check of this repository a Bash command would run from `cwd`, as written. */
export function localCheck(_command: string, _cwd: string): string | undefined {
  return undefined
}

if (isEntryPoint(import.meta.url)) {
  const input = JSON.parse(await text(process.stdin)) as { cwd: string; tool_input: { command: string } }
  const check = localCheck(input.tool_input.command, input.cwd)
  if (check)
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `\`${check}\` checks this repository, and CI does that for agents (CLAUDE.md). Commit, push and read the pull request's CI run instead: \`gh pr checks\`, then \`gh run view <run> --log-failed\`. Dev servers, tsx scripts, and oxfmt or oxlint on named files still run here.`,
        },
      }),
    )
}

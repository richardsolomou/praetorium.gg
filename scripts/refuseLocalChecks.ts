/**
 * Claude Code runs this before every Bash call (`.claude/settings.json`) and refuses one that type checks, builds or
 * tests this repository, since agents leave those to CI. It reads the plain forms of a command, not all of the shell:
 * anything it cannot follow runs.
 */
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { text } from 'node:stream/consumers'
import { isEntryPoint } from './lib/entryPoint.ts'

const repository = 'praetorium.gg'
const packageScripts = /^(?:typecheck|check|build|test.*)$/
const recipes = /^(?:typecheck|check|build|test(?:-.*)?|e2e(?:-(?:ui|cold|trace))?)$/

const heredoc = /(?<!<)<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n(?:[\s\S]*?\n)??[ \t]*\2(?=\n|$)/g
const lexeme =
  /(?<space>(?:[^\S\n]|\\\n)+|\d*>&\d|#[^\n]*)|(?<end>[\n;&|()])|(?<word>(?:'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\\[\s\S]|[^\s;&|()'"\\])+)/y
const quoting = /'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\\([\s\S])/g
/**
 * What can stand before the program: assignments, a wrapper with its flags and durations, shell keywords.
 * `hedge heavy -- <command>` queues a heavy command on a shared machine.
 */
const prefix = /^(?:\w+=.*|[-\d].*|time|timeout|nohup|nice|env|hedge|heavy|if|then|elif|else|while|until|do|!|\{)$/s

/** The directory `to` names from `from`, or undefined when it is missing or only the shell knows it. */
function directory(from: string | undefined, to = '~') {
  const target = to.replace(/^~(?=\/|$)/, os.homedir())
  const resolved = path.isAbsolute(target) ? target : from && path.resolve(from, target)
  return resolved && existsSync(resolved) ? resolved : undefined
}

function inRepository(from: string | undefined) {
  let root = from
  while (root && !existsSync(path.join(root, '.git'))) root = path.dirname(root) === root ? undefined : path.dirname(root)
  const manifest = root && path.join(root, 'package.json')
  return Boolean(manifest && existsSync(manifest) && (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name === repository)
}

function isCheck([program = '', ...args]: string[], from: string | undefined): boolean {
  const name = path.basename(program)
  const first = args.find((arg) => !arg.startsWith('-'))
  if (name === 'just') return recipes.test(args[0] ?? '') && inRepository(from)
  if (name === 'pnpm' || name === 'npm' || name === 'npx') {
    let cwd = from
    let rest = args
    while (rest[0]?.startsWith('-') || /^(?:run|exec|dlx)$/.test(rest[0] ?? '')) {
      const [flag, value] = rest
      if (flag === '--dir' || flag === '-C') cwd = directory(cwd, value)
      rest = rest.slice(/^(?:--dir|-C|--filter|-F)$/.test(flag ?? '') ? 2 : 1)
    }
    return (name !== 'npx' && packageScripts.test(rest[0] ?? '') && inRepository(cwd)) || isCheck(rest, cwd)
  }
  if (args.includes('--version') || args.includes('--help')) return false
  // Playwright with its own config is a walk of a dev stack for screenshots, not this repository's browser tests.
  const browserTests = name === 'playwright' && first === 'test' && !args.some((arg) => /^(?:-c|--config)(?:=|$)/.test(arg))
  return (name === 'tsc' || name === 'vitest' || browserTests || (name === 'vite' && first === 'build')) && inRepository(from)
}

/** The first check of this repository a Bash command would run from `cwd`, as written. */
export function localCheck(command: string, cwd: string): string | undefined {
  const script = `${command.replace(heredoc, '$3')}\n`
  const outer: (string | undefined)[] = []
  let from: string | undefined = cwd
  let words: string[] = []
  for (lexeme.lastIndex = 0; lexeme.lastIndex < script.length;) {
    const groups = lexeme.exec(script)?.groups
    if (!groups) return undefined
    if (groups.word)
      words.push(groups.word.replace(quoting, (_, single?: string, double?: string, escaped = '') => single ?? double ?? escaped))
    if (!groups.end) continue
    const start = words.findIndex((word) => !prefix.test(word))
    const simple = start < 0 ? [] : words.slice(start)
    words = []
    if (simple[0] === 'cd') from = directory(from, simple[1])
    else if (isCheck(simple, from)) return simple.join(' ')
    if (groups.end === '(') outer.push(from)
    if (groups.end === ')' && outer.length > 0) from = outer.pop()
  }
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

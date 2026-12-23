import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { localCheck } from './refuseLocalChecks.ts'

const here = process.cwd()
const other = mkdtempSync(path.join(os.tmpdir(), 'other-repository-'))
mkdirSync(path.join(other, '.git'))
writeFileSync(path.join(other, 'package.json'), '{ "name": "other" }')
afterAll(() => rmSync(other, { recursive: true }))

test.each([
  'pnpm exec tsc --noEmit -p . 2>&1 | head -30',
  'node_modules/.bin/tsc --noEmit & wait',
  'npx tsc',
  'pnpm typecheck',
  'pnpm --dir mobile typecheck',
  'pnpm -s run check',
  'pnpm build',
  'pnpm exec vite build',
  'pnpm test:unit scripts/laneScope.test.ts',
  'npx vitest run scripts/laneScope.test.ts',
  'pnpm exec playwright test e2e/battle.spec.ts',
  'just typecheck',
  'just check',
  'just test-unit scripts/laneScope.test.ts',
  'just e2e battle',
  'git add -A && CI=1 timeout 300 pnpm check',
  '(timeout 170 hedge heavy -- npx tsc --noEmit)',
  'for f in a b; do pnpm vitest run $f; done',
  "cat > note.md <<'EOF'\nit's a note\nEOF\npnpm check",
  `cd ${other} && ls; cd ${here}/src && pnpm check`,
  `(cd ${other} && ls); pnpm check`,
])('refuses %s', (command) => {
  expect(localCheck(command, here)).toBeDefined()
})

test.each([
  'just dev',
  'just dev-status',
  'pnpm install',
  'pnpm exec oxfmt --check scripts/laneScope.ts && pnpm exec oxlint scripts/laneScope.ts',
  'pnpm exec tsx scripts/syncCatalogue.ts --check',
  'pnpm catalogue:check',
  'just e2e-screenshots 123',
  'pnpm exec tsc --version',
  'pnpm exec playwright test --config /tmp/walk/playwright.config.ts',
  `cd ${other} && pnpm check`,
  `pnpm --dir ${other} test`,
  "grep -rn 'pnpm check; tsc' docs | head",
  'ls vitest.config.ts # then pnpm check',
  "cat > body.md <<'EOF'\npnpm check\njust test\nEOF",
  'git commit -m "Say when\npnpm check\nruns"',
  "pnpm check 'unterminated",
])('runs %s', (command) => {
  expect(localCheck(command, here)).toBeUndefined()
})

// Known gaps, kept so the hook stays small.
test.each([
  ['a command inside a string', "bash -c 'pnpm check'"],
  ['a substitution inside double quotes', 'echo "$(pnpm check)"'],
  ['a script on standard input', 'bash <<EOF\npnpm check\nEOF'],
  ['a directory only the shell knows', 'cd "$WORKTREE" && pnpm check'],
  ['a tool started by its file', 'node node_modules/typescript/bin/tsc --noEmit'],
  ['a wrapper the hook does not know', 'xargs pnpm vitest run'],
  ['a second just recipe', 'just lint typecheck'],
])('misses %s', (_, command) => {
  expect(localCheck(command, here)).toBeUndefined()
})

test.each([
  ['a check of files elsewhere, started from here', 'pnpm exec tsc -p /tmp/other/tsconfig.json'],
  ['a listing that runs no test', 'pnpm exec playwright test --list'],
  ['tool names in an array', 'tools=(tsc vitest)'],
])('also refuses %s', (_, command) => {
  expect(localCheck(command, here)).toBeDefined()
})

test('the committed settings run the hook, which denies the call and names the CI run', () => {
  const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
    hooks: { PreToolUse: [{ matcher: string; hooks: [{ command: string; args: string[] }] }] }
  }
  const [{ matcher, hooks }] = settings.hooks.PreToolUse
  expect(matcher).toBe('Bash')
  const run = (command: string) =>
    spawnSync(
      hooks[0].command,
      hooks[0].args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', here)),
      { cwd: os.tmpdir(), encoding: 'utf8', input: JSON.stringify({ cwd: here, tool_name: 'Bash', tool_input: { command } }) },
    )

  expect(JSON.parse(run('pnpm typecheck').stdout)).toEqual({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringMatching(/`pnpm typecheck`.*gh pr checks/),
    },
  })
  expect(run('just dev-status')).toMatchObject({ status: 0, stdout: '', stderr: '' })
})

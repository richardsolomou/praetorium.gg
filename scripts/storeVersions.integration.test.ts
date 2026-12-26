import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { parse } from 'yaml'

const repository = path.resolve(import.meta.dirname, '..')
const apple = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const google = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = { type: 'pkcs8', format: 'pem' } as const
let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'praetorium-store-versions-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Both stores as their API references describe them: each refuses a token or request the real one would refuse. */
const stores = `
import { readFileSync } from 'node:fs'
import { verify } from 'node:crypto'
const { status, versions, tracks, appleKey, googleKey } = JSON.parse(readFileSync(process.env.TEST_STORES, 'utf8'))
const answer = (body, code = 200) => new Response(JSON.stringify(body), { status: code })
function claims(jwt, key, alg) {
  const [header, payload, signature] = jwt.split('.')
  const read = (part) => JSON.parse(Buffer.from(part, 'base64url').toString())
  const valid = verify('sha256', Buffer.from(header + '.' + payload), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))
  const { iat, exp } = read(payload)
  return valid && read(header).alg === alg && exp > Date.now() / 1000 && exp - iat <= 1200 ? { ...read(header), ...read(payload) } : {}
}
globalThis.fetch = async (input, init) => {
  const url = new URL(input)
  const method = init.method ?? 'GET'
  const bearer = String(init.headers?.authorization).replace('Bearer ', '')
  if (status !== 200) return answer({ errors: [{ detail: 'refused' }] }, status)
  if (method === 'GET' && url.href.startsWith('https://api.appstoreconnect.apple.com/v1/apps/123/appStoreVersions?')) {
    const { aud, iss, kid } = claims(bearer, appleKey, 'ES256')
    if (aud !== 'appstoreconnect-v1' || iss !== 'issuer' || kid !== 'key-id') return answer({}, 401)
    if (url.searchParams.get('filter[platform]') !== 'IOS' || url.searchParams.get('include') !== 'build') return answer({}, 400)
    return answer({
      data: versions.map(([versionString, appVersionState, createdDate, build]) => ({
        type: 'appStoreVersions', id: versionString, attributes: { versionString, appVersionState, createdDate },
        relationships: { build: { data: build ? { type: 'builds', id: 'build-' + build } : null } },
      })),
      included: versions.filter((version) => version[3]).map(([, , , build]) => ({ type: 'builds', id: 'build-' + build, attributes: { version: build } })),
    })
  }
  if (method === 'POST' && url.href === 'https://oauth2.googleapis.com/token') {
    const { aud, iss, scope } = claims(init.body.get('assertion'), googleKey, 'RS256')
    const granted = aud === url.href && iss === 'robot@example.com' && scope === 'https://www.googleapis.com/auth/androidpublisher'
    return granted ? answer({ access_token: 'play-token' }) : answer({}, 400)
  }
  const track = /^\\/androidpublisher\\/v3\\/applications\\/gg\\.praetorium\\/tracks\\/(\\w+)\\/releases$/.exec(url.pathname)?.[1]
  if (method === 'GET' && url.host === 'androidpublisher.googleapis.com' && track) {
    if (bearer !== 'play-token') return answer({}, 401)
    if (tracks[track] === 'refused') return answer({}, 403)
    if (tracks[track] === 'over quota') return answer({ error: { code: 403, message: 'Listing releases quota exceeded', status: 'PERMISSION_DENIED' } }, 403)
    // Google sends no body at all for a track without releases.
    return tracks[track] ? answer({ releases: tracks[track] }) : new Response('')
  }
  return answer({}, 404)
}
`

type AppStoreVersion = [version: string, state: string, created: string, build?: string]

function storeVersions(platform: string, answers: { status?: number; versions?: AppStoreVersion[]; tracks?: object }) {
  mkdirSync(path.join(root, 'mobile'))
  const file = (name: string, content: string) => {
    writeFileSync(path.join(root, name), content)
    return path.join(root, name)
  }
  file('mobile/eas.json', JSON.stringify({ submit: { production: { ios: { ascAppId: '123' } } } }))
  const spki = { type: 'spki', format: 'pem' } as const
  const result = spawnSync(
    process.execPath,
    [path.join(repository, 'node_modules/tsx/dist/cli.mjs'), path.join(repository, 'scripts/storeVersions.ts'), platform],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_OPTIONS: `--import=${file('stores.mjs', stores)}`,
        TEST_STORES: file(
          'stores.json',
          JSON.stringify({
            status: 200,
            versions: [],
            tracks: {},
            ...answers,
            appleKey: apple.publicKey.export(spki),
            googleKey: google.publicKey.export(spki),
          }),
        ),
        APP_STORE_CONNECT_KEY_PATH: file('key.p8', apple.privateKey.export(pem)),
        APP_STORE_CONNECT_KEY_ID: 'key-id',
        APP_STORE_CONNECT_ISSUER_ID: 'issuer',
        GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'robot@example.com', private_key: google.privateKey.export(pem) }),
        GITHUB_OUTPUT: path.join(root, 'output'),
        GITHUB_STEP_SUMMARY: path.join(root, 'summary'),
      },
    },
  )
  const read = (name: string) => (existsSync(path.join(root, name)) ? readFileSync(path.join(root, name), 'utf8') : '')
  return { ...result, outputs: read('output'), summary: read('summary') }
}

const live: AppStoreVersion = ['1.4.4', 'READY_FOR_DISTRIBUTION', '2026-12-08T10:00:00Z', '210']

test('names the live version and leaves the listing alone when no later version exists', () => {
  const run = storeVersions('ios', { versions: [['1.4.3', 'REPLACED_WITH_NEW_VERSION', '2026-11-20T10:00:00Z', '190'], live] })
  expect(run.outputs).toBe('listing=locked\n')
  expect(run.stdout).toContain('::warning title=App Store listing not synced::Nothing was changed: iOS 1.4.4 is READY_FOR_DISTRIBUTION,')
  expect(run.summary).toContain('| 1.4.4 | READY_FOR_DISTRIBUTION | 210 |')
  expect(run.summary).not.toContain('1.4.3')
  expect(run.status).toBe(0)
})

test.each(['WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE'])('names a version that is %s as the reason', (state) => {
  const run = storeVersions('ios', { versions: [live, ['1.6.3', state, '2026-12-23T10:00:00Z', '300']] })
  expect(run.outputs).toBe('listing=locked\n')
  expect(run.stdout).toContain(`iOS 1.6.3 is ${state}, iOS 1.4.4 is READY_FOR_DISTRIBUTION`)
})

test('syncs the listing again once a version is being prepared', () => {
  const run = storeVersions('ios', { versions: [live, ['1.6.3', 'PREPARE_FOR_SUBMISSION', '2026-12-23T10:00:00Z']] })
  expect(run.outputs).toBe('listing=editable\n')
  expect(run.stdout).not.toContain('::warning')
  expect(run.summary).toContain('| 1.6.3 | PREPARE_FOR_SUBMISSION | none |')
})

test('fails instead of calling the listing locked when App Store Connect refuses the read', () => {
  const run = storeVersions('ios', { status: 401 })
  expect([run.status, run.outputs]).toEqual([1, ''])
  expect(run.stderr).toContain('/v1/apps/123/appStoreVersions answered HTTP 401')
})

test('shows which version code each Google Play track holds', () => {
  const run = storeVersions('android', {
    tracks: {
      alpha: [
        { releaseName: '1.6.3', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_IN_REVIEW', activeArtifacts: [{ versionCode: 301 }] },
        { releaseName: '1.6.2', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 299 }] },
      ],
    },
  })
  expect(run.status).toBe(0)
  expect(run.summary).toContain('| production | none | none | none |')
  expect(run.summary).toContain('| alpha | 1.6.3 | 301 | IN_REVIEW |\n| alpha | 1.6.2 | 299 | PUBLISHED |')
})

test('shows the other Google Play tracks when one cannot be read, and fails', () => {
  const internal = [
    { releaseName: '1.6.3', releaseLifecycleState: 'RELEASE_LIFECYCLE_STATE_PUBLISHED', activeArtifacts: [{ versionCode: 300 }] },
  ]
  const run = storeVersions('android', { tracks: { alpha: 'refused', internal } })
  expect(run.summary).toContain('| alpha | not read | not read | not read |')
  expect(run.summary).toContain('| internal | 1.6.3 | 300 | PUBLISHED |')
  expect(run.stderr).toContain('Could not read the alpha track')
  expect(run.stdout).not.toContain('::warning')
  expect(run.status).toBe(1)
})

test('warns about the Google Play tracks a used-up quota left unread, without failing', () => {
  const run = storeVersions('android', { tracks: { internal: 'over quota', alpha: 'over quota' } })
  expect(run.summary).toContain('| alpha | not read | not read | not read |')
  expect(run.stdout).toMatch(/::warning title=Google Play tracks not read::.*: alpha, internal\n/)
  expect(run.status).toBe(0)
})

test('reports a refused Google Play read by its address and status alone', () => {
  const run = storeVersions('android', { status: 403 })
  expect([run.status, run.summary]).toEqual([1, ''])
  expect(run.stderr).toContain('https://oauth2.googleapis.com/token answered HTTP 403')
  expect(run.stderr).not.toContain('quota')
  expect(run.stderr).not.toContain('robot@example.com')
})

type Step = { id?: string; if?: string; run?: string; with?: { kind?: string; pending?: string }; env?: Record<string, string> }
const yaml = (file: string) => parse(readFileSync(path.join(repository, file), 'utf8')) as unknown
const deliverySteps = (yaml('.github/workflows/mobile.yml') as { jobs: { deliver: { steps: Step[] } } }).jobs.deliver.steps

test('a delivery syncs only an editable listing and leaves a pending receipt for a locked one', () => {
  const { steps } = (yaml('.github/actions/record-mobile-delivery/action.yml') as { runs: { steps: Step[] } }).runs
  expect({
    reads: deliverySteps.find(({ id }) => id === 'store')?.run,
    syncs: deliverySteps.find(({ run }) => run?.includes('metadata:push'))?.if,
    pending: deliverySteps.find((step) => step.with?.kind === 'metadata')?.with?.pending,
    passedOn: steps[0]?.env?.MOBILE_PENDING,
  }).toEqual({
    reads: 'pnpm exec tsx scripts/storeVersions.ts ios',
    syncs: "steps.store.outputs.listing == 'editable'",
    pending: "${{ steps.store.outputs.listing == 'locked' }}",
    passedOn: '${{ inputs.pending }}',
  })
})

/** What `eas metadata:push` 23.2.0 printed in delivery runs, with its exit code 0. */
const refused = `✖ Failed updating localized version for en-GB

Store configuration upload encountered an error.

The request cannot be fulfilled because of the state of another resource. - Attribute 'description' cannot be edited at this time`
const synced = `✔ Updated localized version for en-GB

🎉 Store configuration is synced with the app stores.`

test.each([
  ['fails when the store refused a field although EAS exits 0', refused, 1],
  ['passes when EAS confirms the sync', synced, 0],
])('the listing sync %s', (_, output, status) => {
  const sync = deliverySteps.find(({ run }) => run?.includes('metadata:push'))?.run ?? 'exit 25'
  writeFileSync(path.join(root, 'pnpm'), '#!/bin/sh\nprintf "%s\\n" "$EAS_OUTPUT"\n', { mode: 0o755 })
  writeFileSync(path.join(root, 'jq'), '#!/bin/sh\necho "{}"\n', { mode: 0o755 })
  const result = spawnSync('bash', ['-e', '-c', sync], {
    cwd: root,
    env: { ...process.env, PATH: `${root}:${process.env.PATH}`, RUNNER_TEMP: root, EAS_CLI: 'eas-cli', EAS_OUTPUT: output },
  })
  expect(result.status).toBe(status)
})

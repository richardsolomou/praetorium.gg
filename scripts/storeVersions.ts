import { sign } from 'node:crypto'
import { appendFileSync, readFileSync } from 'node:fs'
import { z } from 'zod'
import { isEntryPoint } from './lib/entryPoint.ts'
import { stepOutput } from './lib/stepOutput.ts'

/**
 * Prints which version each store holds and in which state. It only reads: no store version, release or edit is created
 * or changed.
 */

const packageName = 'gg.praetorium'
/** The Google Play tracks this app uses: Fastlane uploads to `internal` and `alpha`, the closed test. */
const playTracks = ['production', 'alpha', 'internal']

/**
 * The states in which EAS finds the version and Apple takes every listing field. While a version waits for review Apple
 * takes only some of them. EAS never looks for one in READY_FOR_REVIEW, and when it finds none it writes to the live
 * version, which Apple refuses.
 */
const editableStates = new Set(['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'])

function token(header: object, claims: object, key: Parameters<typeof sign>[2]) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const content = `${encode({ ...header, typ: 'JWT' })}.${encode(claims)}`
  return `${content}.${sign('sha256', Buffer.from(content), key).toString('base64url')}`
}

class QuotaError extends Error {}

/**
 * Reads one JSON answer, or nothing from an empty one. A failure names only the address, the status and
 * whether a quota refused it, so nothing else from an answer reaches the public log.
 */
async function json(url: URL, init: RequestInit) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
  // Google also answers 403 when a quota is used up, so say which it was.
  if (!response.ok) {
    const refusal = `${url.origin}${url.pathname} answered HTTP ${response.status}`
    if (/quota/i.test(await response.text())) throw new QuotaError(`${refusal} for a used-up quota`)
    throw new Error(refusal)
  }
  const body = (await response.text()).trim()
  return body ? (JSON.parse(body) as unknown) : undefined
}

const appStoreVersions = z.object({
  data: z.array(
    z.object({
      attributes: z.object({ versionString: z.string(), appVersionState: z.string(), createdDate: z.string() }),
      relationships: z.object({ build: z.object({ data: z.object({ id: z.string() }).nullish() }).optional() }).optional(),
    }),
  ),
  included: z.array(z.object({ type: z.string(), id: z.string(), attributes: z.object({ version: z.string() }) })).default([]),
})

/** The iOS versions that still matter, newest first: the live one and any after it. */
async function iosVersions() {
  const env = z
    .object({ APP_STORE_CONNECT_KEY_PATH: z.string(), APP_STORE_CONNECT_KEY_ID: z.string(), APP_STORE_CONNECT_ISSUER_ID: z.string() })
    .parse(process.env)
  const { submit } = z
    .object({ submit: z.object({ production: z.object({ ios: z.object({ ascAppId: z.string() }) }) }) })
    .parse(JSON.parse(readFileSync('mobile/eas.json', 'utf8')))
  const now = Math.floor(Date.now() / 1000)
  const bearer = token(
    { alg: 'ES256', kid: env.APP_STORE_CONNECT_KEY_ID },
    { iss: env.APP_STORE_CONNECT_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' },
    { key: readFileSync(env.APP_STORE_CONNECT_KEY_PATH), dsaEncoding: 'ieee-p1363' },
  )
  const url = new URL(`https://api.appstoreconnect.apple.com/v1/apps/${submit.production.ios.ascAppId}/appStoreVersions`)
  url.search = new URLSearchParams({
    'filter[platform]': 'IOS',
    'fields[appStoreVersions]': 'versionString,appVersionState,createdDate,build',
    include: 'build',
    'fields[builds]': 'version',
    limit: '200',
  }).toString()
  const { data, included } = appStoreVersions.parse(await json(url, { headers: { authorization: `Bearer ${bearer}` } }))
  const builds = new Map(included.filter(({ type }) => type === 'builds').map(({ id, attributes }) => [id, attributes.version]))
  return data
    .filter(({ attributes }) => attributes.appVersionState !== 'REPLACED_WITH_NEW_VERSION')
    .sort((left, right) => Date.parse(right.attributes.createdDate) - Date.parse(left.attributes.createdDate))
    .map(({ attributes, relationships }) => ({
      version: attributes.versionString,
      state: attributes.appVersionState,
      build: builds.get(relationships?.build?.data?.id ?? '') ?? 'none',
    }))
}

const playReleases = z.object({
  releases: z
    .array(
      z.object({
        releaseName: z.string().default(''),
        releaseLifecycleState: z.string().default('unknown'),
        activeArtifacts: z.array(z.object({ versionCode: z.number() })).default([]),
      }),
    )
    .default([]),
})

/**
 * The releases on each track in `playTracks`, read without opening an edit, which would end one that is open. A track
 * that cannot be read says so in its row, so it never hides the others, and fails the step. Only a used-up quota is a
 * mere warning: several deliveries within an hour reach the one Google keeps for this call.
 */
async function androidReleases() {
  const account = z
    .object({ client_email: z.string(), private_key: z.string() })
    .parse(JSON.parse(z.string().parse(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)))
  const now = Math.floor(Date.now() / 1000)
  const audience = 'https://oauth2.googleapis.com/token'
  const assertion = token(
    { alg: 'RS256' },
    { iss: account.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: audience, iat: now, exp: now + 600 },
    account.private_key,
  )
  const { access_token: bearer } = z.object({ access_token: z.string() }).parse(
    await json(new URL(audience), {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    }),
  )
  const overQuota: string[] = []
  const tracks = await Promise.all(
    playTracks.map(async (track) => {
      const url = new URL(
        `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}/tracks/${track}/releases`,
      )
      let releases
      try {
        // Google answers 200 with an empty body for a track that holds no release.
        releases = playReleases.parse((await json(url, { headers: { authorization: `Bearer ${bearer}` } })) ?? {}).releases
      } catch (error) {
        if (error instanceof QuotaError) overQuota.push(track)
        else {
          console.error(`Could not read the ${track} track: ${String(error)}`)
          process.exitCode = 1
        }
        return [[track, 'not read', 'not read', 'not read']]
      }
      return releases.length
        ? releases.map(({ releaseName, releaseLifecycleState, activeArtifacts }) => [
            track,
            releaseName,
            activeArtifacts.map(({ versionCode }) => versionCode).join(', ') || 'none',
            releaseLifecycleState.replace('RELEASE_LIFECYCLE_STATE_', ''),
          ])
        : [[track, 'none', 'none', 'none']]
    }),
  )
  if (overQuota.length)
    console.log(
      `::warning title=Google Play tracks not read::Google's quota for listing releases is used up, so these were not read: ${overQuota.sort().join(', ')}`,
    )
  return tracks.flat()
}

/** Prints a table, on the run's summary page too. */
function report(title: string, columns: string[], rows: string[][]) {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |\n`
  const table = `### ${title}\n\n${line(columns)}${line(columns.map(() => '---'))}${rows.map(line).join('')}\n`
  process.stdout.write(table)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table)
}

if (isEntryPoint(import.meta.url)) {
  const platform = z.enum(['ios', 'android'], { error: 'Usage: storeVersions.ts <ios|android>' }).parse(process.argv[2])
  if (platform === 'android') {
    report('Google Play', ['Track', 'Release', 'Version code', 'State'], await androidReleases())
  } else {
    const versions = await iosVersions()
    report(
      'App Store',
      ['Version', 'State', 'Build'],
      versions.map(({ version, state, build }) => [version, state, build]),
    )
    const editable = versions.some(({ state }) => editableStates.has(state))
    if (!editable) {
      const held = versions.map(({ version, state }) => `iOS ${version} is ${state}`).join(', ') || 'the app has no iOS version'
      console.log(
        `::warning title=App Store listing not synced::Nothing was changed: ${held}, and Apple takes listing changes only on a version ` +
          'being prepared for submission. The next mobile delivery after one exists syncs the listing.',
      )
    }
    stepOutput({ listing: editable ? 'editable' : 'locked' })
  }
}

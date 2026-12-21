import { expect, it, vi } from 'vitest'
import { collectionProfile, me, onboardingProgress, signInOptions, updateOnboardingProgress, uploadCollectionPhoto } from './accounts'

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  impersonatedBy: null as string | null,
  usesApp: vi.fn(async (_userId: string, opening: boolean) => opening),
  userAgent: '',
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('@tanstack/react-start/server', () => ({
  getRequest: () => new Request('https://praetorium.gg', { headers: { 'user-agent': mocks.userAgent } }),
}))
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../playerSession', () => ({
  requireUserId: async () => 'actor',
  currentUserId: async () => 'actor',
  currentUser: async () => ({ id: 'actor', impersonatedBy: mocks.impersonatedBy }),
}))
vi.mock('../rateLimit', () => ({ fixedWindowRateLimit: () => () => undefined }))
vi.mock('../photoScreening', () => ({
  COLLECTION_PHOTO_QUESTIONS: [],
  recordScreening: async (
    _screening: unknown,
    _image: unknown,
    _questions: unknown,
    capture: (properties: Record<string, unknown>) => unknown,
  ) => capture({ outcome: 'scored', model: 'jev', miniature: 0.9 }),
}))
vi.mock('../app', () => ({
  app: () => ({
    collectionPhotos: { upload: async () => 'private-photo-id' },
    // As without the tree: the simulator's shelves hold only what VS Data defines, and the collection files every datasheet.
    collectionUnitsFor: async () => [
      { catalogueId: 'necrons', name: 'Necrons', units: [{ id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' }] },
    ],
    combatUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [{ id: 'vs-only-scarabs', slug: 'canoptek-scarab-swarms', name: 'Canoptek Scarab Swarms', vs: { pick: 'scarabs' } }],
      },
    ],
    repository: {
      collectionProfile: async () => ({ entries: [{ entryId: 'warriors', models: 10 }], wishes: [{ entryId: 'warriors', wanted: 5 }] }),
      onboardingProgress: async () => ({ completedTasks: ['roster'] }),
      updateOnboardingProgress: async () => ({ completedTasks: ['roster'] }),
      usesApp: mocks.usesApp,
    },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          mocks.capture(message.distinctId, message.event, message.properties),
      },
    },
  }),
}))

const APP_AGENT = 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 PraetoriumNative/1.2.3'

it.each([
  ['the app', APP_AGENT, null, true],
  ['a browser', 'Mozilla/5.0 (iPhone) Safari/605.1.15', null, false],
  ['an administrator viewing as the player in the app', APP_AGENT, 'admin', false],
])('tells from a request by %s whether the app was opened: %#', async (_, userAgent, impersonatedBy, opening) => {
  mocks.userAgent = userAgent
  mocks.impersonatedBy = impersonatedBy
  await (me as unknown as () => Promise<unknown>)()
  expect(mocks.usesApp).toHaveBeenLastCalledWith('actor', opening)
})

it('still answers who is signed in when app use cannot be read', async () => {
  mocks.usesApp.mockRejectedValueOnce(new Error('database is locked'))
  expect(await (me as unknown as () => Promise<unknown>)()).toMatchObject({ id: 'actor', usesApp: false })
})

it('records screening probabilities without the photo or image identifier', async () => {
  const invoke = uploadCollectionPhoto as unknown as (input: { data: { entryId: string; image: string } }) => Promise<unknown>
  await invoke({ data: { entryId: 'private-unit-id', image: 'private-image' } })
  expect(mocks.capture.mock.calls).toEqual([
    ['actor', 'collection_photo_uploaded', { delivery: 'direct' }],
    ['actor', 'collection_photo_screened', { outcome: 'scored', model: 'jev', miniature: 0.9 }],
  ])
})

it('files a shared collection and wishlist under their army, as the player’s own collection does', async () => {
  type Groups = { catalogueId: string | null }[]
  const invoke = collectionProfile as unknown as (input: { data: { userId: string } }) => Promise<{ groups: Groups; wishlist: Groups }>
  const { groups, wishlist } = await invoke({ data: { userId: 'owner' } })
  expect([groups, wishlist].map((filed) => filed.map((group) => group.catalogueId))).toEqual([['necrons'], ['necrons']])
})

/** What a build that still offered skipping a task does with the answer. */
function readAsOldBuild(progress: { completedTasks: string[]; skippedTasks: string[] }) {
  return {
    skipped: progress.skippedTasks.includes('roster'),
    saved: [...progress.completedTasks.map((task) => task), ...progress.skippedTasks.map((task) => task)],
    resolved: [...new Set([...progress.completedTasks, ...progress.skippedTasks])],
  }
}

it.each([
  ['read', () => (onboardingProgress as unknown as () => Promise<never>)()],
  [
    'update',
    () =>
      (updateOnboardingProgress as unknown as (input: { data: unknown }) => Promise<never>)({
        data: { operation: 'complete', task: 'reference' },
      }),
  ],
])('keeps an onboarding %s answer readable by an old saved build', async (_name, answer) => {
  expect(readAsOldBuild(await answer())).toEqual({ skipped: false, saved: ['roster'], resolved: ['roster'] })
})

it.each([
  ['the iOS app it is switched off for', 'ios', APP_AGENT, []],
  ['the Android app', 'ios', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 PraetoriumNative/1.2.3', ['google']],
  ['a browser on the same phone', 'ios', 'Mozilla/5.0 (iPhone) Safari/605.1.15', ['google']],
  ['the Android app, when the switch names no known app', 'iphone', 'Mozilla/5.0 (Linux; Android 15) PraetoriumNative/1.2.3', []],
])('offers provider sign-in to %s', async (_, off, userAgent, providers) => {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'google-client')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret')
  vi.stubEnv('NATIVE_SOCIAL_SIGN_IN_OFF', off)
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.userAgent = userAgent
  try {
    expect(await (signInOptions as unknown as () => Promise<{ providers: string[] }>)()).toMatchObject({ providers })
  } finally {
    vi.unstubAllEnvs()
    logged.mockRestore()
  }
})

it.each([
  [
    'the iOS app, with App Attest configured',
    { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' },
    APP_AGENT,
    true,
  ],
  ['the iOS app, with nothing configured', {}, APP_AGENT, false],
  [
    'the iOS app, switched off',
    { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345', NATIVE_SOCIAL_SIGN_IN_OFF: 'ios' },
    APP_AGENT,
    false,
  ],
  [
    'the Android app, with only App Attest configured',
    { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' },
    'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 PraetoriumNative/1.2.3',
    false,
  ],
  [
    'a browser',
    { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' },
    'Mozilla/5.0 (iPhone) Safari/605.1.15',
    false,
  ],
])('tells %s whether it can start a verified sign-in', async (_, environment, userAgent, verifiedNative) => {
  for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value)
  mocks.userAgent = userAgent
  try {
    expect(await (signInOptions as unknown as () => Promise<{ verifiedNative: boolean }>)()).toMatchObject({ verifiedNative })
  } finally {
    vi.unstubAllEnvs()
  }
})

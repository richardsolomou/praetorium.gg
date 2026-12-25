import { expect, it, vi } from 'vitest'
import { nativeSignInCapture } from './nativeSignInProgress'

it('sends each step as its own anonymous event', () => {
  const capture = vi.fn()
  const send = nativeSignInCapture({ capture })
  const refused = { outcome: 'refused', reason: 'not_from_play', platform: 'android', app_version: '1.6.3' } as const
  send(refused)
  send(refused)

  const sent = capture.mock.calls.map(([event]) => event as { distinctId: string })
  expect(sent[0]).toEqual({
    distinctId: expect.stringMatching(/^native_sign_in_[\da-f-]{36}$/),
    event: 'native_sign_in_progressed',
    properties: { ...refused, $process_person_profile: false },
  })
  expect(sent[1]!.distinctId).not.toBe(sent[0]!.distinctId)
})

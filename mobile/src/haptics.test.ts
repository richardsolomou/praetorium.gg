import { beforeEach, expect, it, vi } from 'vitest'
import { HAPTICS } from '../../src/contracts/nativeBridge'

const phone = vi.hoisted(() => ({ OS: 'android', Version: 34 }))
const played = vi.hoisted((): string[] => [])

vi.mock('react-native', () => ({ Platform: phone }))
vi.mock('expo-haptics', () => {
  // The levels are `HapticType.addedInSdk` in expo-haptics' Android module, which refuses a haptic the phone lacks.
  const addedInApi: Record<string, number> = {
    'context-click': 1,
    'long-press': 1,
    'virtual-key': 1,
    confirm: 30,
    reject: 30,
    'segment-tick': 34,
  }
  return {
    AndroidHaptics: {
      Context_Click: 'context-click',
      Long_Press: 'long-press',
      Virtual_Key: 'virtual-key',
      Confirm: 'confirm',
      Reject: 'reject',
      Segment_Tick: 'segment-tick',
    },
    performAndroidHapticsAsync: async (type: string) => {
      if (phone.Version < (addedInApi[type] ?? Infinity)) throw new Error(`This device doesn't support the selected haptic type: ${type}`)
      played.push(type)
    },
  }
})

import { playHaptic } from './haptics'

beforeEach(() => {
  played.length = 0
})

it.each([
  { version: 29, haptics: ['context-click', 'virtual-key', 'virtual-key', 'long-press'] },
  { version: 30, haptics: ['context-click', 'virtual-key', 'confirm', 'reject'] },
  { version: 33, haptics: ['context-click', 'virtual-key', 'confirm', 'reject'] },
  { version: 34, haptics: ['segment-tick', 'virtual-key', 'confirm', 'reject'] },
])('plays every feel on Android API $version', async ({ version, haptics }) => {
  phone.Version = version
  for (const haptic of HAPTICS) await playHaptic(haptic)
  expect(played).toEqual(haptics)
})

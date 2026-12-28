import { beforeEach, expect, it, vi } from 'vitest'
import { playHaptic } from './haptics'

const phone = vi.hoisted(() => ({ api: 0, played: [] as string[] }))

vi.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    get Version() {
      return phone.api
    },
  },
}))

// Expo's Android module rejects a type newer than the phone, from these API levels.
vi.mock('expo-haptics', () => {
  const addedIn: Record<string, number> = {
    'segment-tick': 34,
    confirm: 30,
    reject: 30,
    'context-click': 1,
    'long-press': 1,
    'virtual-key': 1,
  }
  return {
    AndroidHaptics: {
      Confirm: 'confirm',
      Context_Click: 'context-click',
      Long_Press: 'long-press',
      Reject: 'reject',
      Segment_Tick: 'segment-tick',
      Virtual_Key: 'virtual-key',
    },
    ImpactFeedbackStyle: {},
    NotificationFeedbackType: {},
    performAndroidHapticsAsync: async (type: string) => {
      if (!(phone.api >= addedIn[type]!)) throw new Error(`This device doesn't support the selected haptic type: ${type}`)
      phone.played.push(type)
    },
  }
})

beforeEach(() => {
  phone.played = []
})

it.each([
  { api: 34, feels: ['segment-tick', 'virtual-key', 'confirm', 'reject'] },
  { api: 33, feels: ['context-click', 'virtual-key', 'confirm', 'reject'] },
  { api: 30, feels: ['context-click', 'virtual-key', 'confirm', 'reject'] },
  { api: 29, feels: ['context-click', 'virtual-key', 'virtual-key', 'long-press'] },
])('plays every feel on Android API $api', async ({ api, feels }) => {
  phone.api = api
  for (const haptic of ['selection', 'light', 'success', 'warning'] as const) await playHaptic(haptic)
  expect(phone.played).toEqual(feels)
})

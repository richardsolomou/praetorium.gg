import * as Haptics from 'expo-haptics'
import { Platform } from 'react-native'
import type { Haptic } from '../../src/contracts/nativeBridge'

const IOS: Record<Haptic, () => Promise<void>> = {
  selection: () => Haptics.selectionAsync(),
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  warning: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
}

/**
 * Expo rejects a type newer than the phone instead of playing it. The stand-ins are the ones Android's own
 * HapticFeedbackConstantsCompat picks: SEGMENT_TICK came with Android 14 (API 34), CONFIRM and REJECT with Android 11 (API 30).
 */
const android = (api: number): Record<Haptic, Haptics.AndroidHaptics> => ({
  selection: api >= 34 ? Haptics.AndroidHaptics.Segment_Tick : Haptics.AndroidHaptics.Context_Click,
  light: Haptics.AndroidHaptics.Virtual_Key,
  success: api >= 30 ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Virtual_Key,
  warning: api >= 30 ? Haptics.AndroidHaptics.Reject : Haptics.AndroidHaptics.Long_Press,
})

export function playHaptic(haptic: Haptic) {
  return Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(android(Platform.Version)[haptic]) : IOS[haptic]()
}

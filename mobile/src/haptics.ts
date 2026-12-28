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
 * Expo throws for a haptic newer than the phone, so each names the Android API level that added it and what older phones play,
 * the same stand-ins as Android's own `HapticFeedbackConstantsCompat`.
 */
const ANDROID: Record<Haptic, { type: Haptics.AndroidHaptics; api: number; older: Haptics.AndroidHaptics }> = {
  selection: { type: Haptics.AndroidHaptics.Segment_Tick, api: 34, older: Haptics.AndroidHaptics.Context_Click },
  light: { type: Haptics.AndroidHaptics.Virtual_Key, api: 1, older: Haptics.AndroidHaptics.Virtual_Key },
  success: { type: Haptics.AndroidHaptics.Confirm, api: 30, older: Haptics.AndroidHaptics.Virtual_Key },
  warning: { type: Haptics.AndroidHaptics.Reject, api: 30, older: Haptics.AndroidHaptics.Long_Press },
}

export function playHaptic(haptic: Haptic) {
  if (Platform.OS !== 'android') return IOS[haptic]()
  const { type, api, older } = ANDROID[haptic]
  return Haptics.performAndroidHapticsAsync(Platform.Version < api ? older : type)
}

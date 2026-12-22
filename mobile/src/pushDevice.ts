import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import appConfig from '../app.json'
import type { NativePushAnswer } from '../../src/contracts/nativeBridge'

/** Android 13 only shows the permission prompt once the application has a channel to post in. */
const ANDROID_CHANNEL = 'default'
// A simulator's push service that has lost its APNs connection queues token requests forever, so native-auth test builds register a fixed token; Expo inlines this literal access at build time.
const testBuild = Boolean(process.env.EXPO_PUBLIC_NATIVE_AUTH_TEST_APP_URL)
const TEST_TOKEN = 'ExponentPushToken[native-auth-simulator]'

/**
 * This device's permission and, once granted, its push token.
 *
 * The system prompt appears only when `prompt` is true and the player has never
 * answered it; a refusal is theirs to change in the system settings.
 */
export async function pushAnswer(prompt: boolean): Promise<NativePushAnswer> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
      name: 'Battles, friends, groups and tournaments',
      importance: Notifications.AndroidImportance.DEFAULT,
    })
  }
  let permission = await Notifications.getPermissionsAsync()
  if (prompt && permission.status === Notifications.PermissionStatus.UNDETERMINED)
    permission = await Notifications.requestPermissionsAsync()
  if (permission.status === Notifications.PermissionStatus.DENIED) return { status: 'denied' }
  if (permission.status !== Notifications.PermissionStatus.GRANTED) return { status: 'undetermined' }
  const token = testBuild ? TEST_TOKEN : (await Notifications.getExpoPushTokenAsync({ projectId: appConfig.expo.extra.eas.projectId })).data
  return { status: 'granted', token, platform: Platform.OS === 'android' ? 'android' : 'ios' }
}

import * as Updates from 'expo-updates'
import type { AppUpdate } from '../../src/contracts/nativeBridge'

/** The JavaScript this launch runs, bundled in the store build or downloaded since. Development has none. */
export const RUNNING_UPDATE: AppUpdate | null =
  Updates.updateId && Updates.createdAt ? { app_update: Updates.updateId, app_update_at: Updates.createdAt.toISOString() } : null

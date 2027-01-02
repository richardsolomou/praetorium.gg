import { requireOptionalNativeModule, type NativeModule } from 'expo'

declare class WebSwipe extends NativeModule {
  setBackSwipe(enabled: boolean): Promise<boolean>
  setCover(covered: boolean): Promise<void>
  warmUp(): Promise<void>
}

const webSwipe = requireOptionalNativeModule<WebSwipe>('PraetoriumWebSwipe')

export const canGateBackSwipe = webSwipe !== null

/** Resolves false when the gate cannot find WebKit's back-swipe recognizer. */
export async function setBackSwipe(enabled: boolean) {
  try {
    return (await webSwipe?.setBackSwipe(enabled)) ?? false
  } catch {
    return false
  }
}

export async function setScreenCover(covered: boolean) {
  await webSwipe?.setCover(covered).catch(() => undefined)
}

/** The next web view's process starts while the caller prepares what it will show. */
export function warmUpWebView() {
  void webSwipe?.warmUp().catch(() => undefined)
}

import { requireOptionalNativeModule, type NativeModule } from 'expo'

declare class WebSwipe extends NativeModule {
  setBackSwipe(enabled: boolean): Promise<void>
  warmUp(): Promise<void>
}

/** Only in iOS builds. */
const webSwipe = requireOptionalNativeModule<WebSwipe>('PraetoriumWebSwipe')

export function setBackSwipe(enabled: boolean) {
  void webSwipe?.setBackSwipe(enabled).catch(() => undefined)
}

/** The next web view's process starts while the caller prepares what it will show. */
export function warmUpWebView() {
  void webSwipe?.warmUp().catch(() => undefined)
}

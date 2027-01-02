import ExpoModulesCore
import WebKit

/// Starts the page's process while the shell's JavaScript still loads, rather than once it asks for a web view.
public class WebWarmup: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    warmUpWebView()
    return true
  }
}

/// The patched react-native-webview takes this web view only if the shell asks for exactly this configuration.
func warmUpWebView() {
  let configuration = WKWebViewConfiguration()
  let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
  configuration.applicationNameForUserAgent = "\(configuration.applicationNameForUserAgent ?? "") PraetoriumNative/\(version)"
  // The shell leaves inline playback off, which an iPad would otherwise turn on.
  configuration.allowsInlineMediaPlayback = false
  configuration.allowsAirPlayForMediaPlayback = false
  configuration.mediaTypesRequiringUserActionForPlayback = .all
  (NSClassFromString("RNCWebViewImpl") as? NSObject.Type)?.perform(NSSelectorFromString("warmUp:"), with: configuration)
}

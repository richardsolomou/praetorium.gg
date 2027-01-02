import ExpoModulesCore
import WebKit

public class PraetoriumWebSwipeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PraetoriumWebSwipe")
    AsyncFunction("setBackSwipe") { (enabled: Bool) in
      for webView in shownWebViews() { BackSwipe.attach(to: webView).enabled = enabled }
    }.runOnQueue(.main)
    AsyncFunction("warmUp") {
      warmUpWebView()
    }.runOnQueue(.main)
  }
}

private func shownWebViews() -> [WKWebView] {
  UIApplication.shared.connectedScenes
    .compactMap { $0 as? UIWindowScene }
    .flatMap(\.windows)
    .flatMap { webViews(in: $0) }
}

private func webViews(in view: UIView) -> [WKWebView] {
  if let webView = view as? WKWebView { return [webView] }
  return view.subviews.flatMap { webViews(in: $0) }
}

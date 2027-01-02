import UIKit
import UIKit.UIGestureRecognizerSubclass
import WebKit

/// The page's back swipe. WebKit's own keeps only its last 50 MB of previews, about four screens, slides in plain white
/// without one, and drops a preview before the page beneath it has drawn. This one keeps its own pictures and holds the
/// picture up until the page says it has drawn. The live page never moves, so it can draw unseen from the moment of the lift.
final class BackSwipe: NSObject, UIGestureRecognizerDelegate, WKScriptMessageHandler {
  /// Named in `src/client/nativeBridge.ts`.
  private static let channel = "praetoriumScreens"
  private static let attached = NSMapTable<WKWebView, BackSwipe>.weakToStrongObjects()
  private static let keptPictures = 30
  /// A page that never says it has drawn must not stay covered.
  private static let longestHold: TimeInterval = 1.5
  /// How far the screen behind trails the finger, and how dark it starts, as in the system's own back swipe.
  private static let parallax: CGFloat = 0.3
  private static let shade: CGFloat = 0.2

  var enabled = false {
    didSet { edge.isEnabled = enabled }
  }

  private weak var webView: WKWebView?
  private let edge = EdgeSwipe()
  /// The page's history entry on screen, and pictures of the entries beneath it by their index.
  private var index = 0
  private var entryPictures: [Int: UIImage] = [:]
  /// Pictures by address, for an entry added beneath a reopened tab without being drawn.
  private let addressPictures = NSCache<NSString, UIImage>()
  /// The screen swiped to, kept over the page until it has drawn the entry awaited.
  private var hold: UIView?
  private var awaited: Int?
  private var holds = 0
  private var drag: (front: UIView, behind: UIView, shade: UIView, target: Int)?

  static func attach(to webView: WKWebView) -> BackSwipe {
    if let swipe = attached.object(forKey: webView) { return swipe }
    let swipe = BackSwipe(webView)
    attached.setObject(swipe, forKey: webView)
    return swipe
  }

  private init(_ webView: WKWebView) {
    self.webView = webView
    super.init()
    addressPictures.countLimit = Self.keptPictures
    edge.isEnabled = false
    edge.delegate = self
    edge.addTarget(self, action: #selector(swiped))
    webView.addGestureRecognizer(edge)
    webView.configuration.userContentController.add(self, name: Self.channel)
  }

  // Delivered in order with the page's drawing, so a page that says it is leaving a screen is still showing it here.
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let screen = message.body as? [String: Any], let at = screen["index"] as? Int else { return }
    switch screen["type"] as? String {
    case "leaving": keepPicture(of: at, address: screen["address"] as? String)
    case "moved":
      // A push drops what was ahead of it, and replacing an entry changes what it shows.
      if screen["back"] as? Bool != true { entryPictures = entryPictures.filter { $0.key < at } }
      index = at
    case "drawn":
      // Until a swipe's page has drawn, this can still be word of an earlier one.
      guard awaited == nil || at == awaited else { return }
      index = at
      drawn(at)
    default: break
    }
  }

  private func drawn(_ entry: Int) {
    guard awaited == entry else { return }
    whenOnScreen { [weak self] in
      guard let self, self.awaited == entry else { return }
      self.awaited = nil
      if self.drag == nil { self.liftHold() }
    }
  }

  /// The page's word outruns its drawing by a frame, which would show the screen swiped away. A snapshot waits for it.
  private func whenOnScreen(_ done: @escaping () -> Void) {
    let pixel = WKSnapshotConfiguration()
    pixel.rect = CGRect(x: 0, y: 0, width: 1, height: 1)
    pixel.afterScreenUpdates = true
    webView?.takeSnapshot(with: pixel) { _, _ in done() }
  }

  private func keepPicture(of entry: Int, address: String?) {
    guard let webView, drag == nil, webView.window != nil, !webView.bounds.isEmpty else { return }
    let picture = UIGraphicsImageRenderer(bounds: webView.bounds).image { _ in
      webView.drawHierarchy(in: webView.bounds, afterScreenUpdates: false)
    }
    store(picture, entry: entry, address: address)
    // A drawn screen takes about 10 MB and its JPEG a few hundred kilobytes.
    DispatchQueue.global(qos: .utility).async { [weak self] in
      guard let data = picture.jpegData(compressionQuality: 0.95), let small = UIImage(data: data, scale: picture.scale) else { return }
      DispatchQueue.main.async {
        guard let self, self.entryPictures[entry] === picture else { return }
        self.store(small, entry: entry, address: address)
      }
    }
  }

  private func store(_ picture: UIImage, entry: Int, address: String?) {
    entryPictures[entry] = picture
    if entryPictures.count > Self.keptPictures, let oldest = entryPictures.keys.min() { entryPictures[oldest] = nil }
    if let address { addressPictures.setObject(picture, forKey: address as NSString) }
  }

  private func pictureBehind() -> UIImage? {
    guard let webView else { return nil }
    let address = webView.backForwardList.backItem?.url.absoluteString
    let picture = entryPictures[index - 1] ?? address.flatMap { addressPictures.object(forKey: $0 as NSString) }
    // One from before the phone was turned would be stretched.
    return picture.flatMap { abs($0.size.width - webView.bounds.width) < 1 && abs($0.size.height - webView.bounds.height) < 1 ? $0 : nil }
  }

  func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
    index > 0 && drag == nil
  }

  // A scroll area at the edge waits to hear this isn't a swipe back.
  func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    other is UIPanGestureRecognizer
  }

  @objc private func swiped() {
    guard let webView else { return }
    let width = max(webView.bounds.width, 1)
    let progress = min(max(edge.distance / width, 0), 1)
    switch edge.state {
    case .began:
      // WebKit goes on handing the touch to the page, where a menu would be dragged along with the swipe.
      webView.evaluateJavaScript("window.dispatchEvent(new Event('praetorium:back-swipe'))")
      begin(webView)
      move(to: progress)
    case .changed: move(to: progress)
    case .ended:
      let speed = edge.speed
      finish(back: speed > 300 || (progress > 0.5 && speed > -300), progress: progress, speed: speed / width)
    case .cancelled, .failed: finish(back: false, progress: progress, speed: 0)
    default: break
    }
  }

  private func begin(_ webView: WKWebView) {
    // A second swipe before the first one's page has drawn carries away the picture standing in for it.
    let front = hold ?? webView.snapshotView(afterScreenUpdates: false) ?? UIView()
    let behind = UIImageView(image: pictureBehind())
    behind.backgroundColor = webView.superview?.backgroundColor ?? .black
    let shade = UIView()
    shade.backgroundColor = .black
    behind.addSubview(shade)
    for view in [behind, front] {
      view.transform = .identity
      view.frame = webView.bounds
      view.accessibilityElementsHidden = true
      // Stops taps on a page that isn't the one shown.
      view.isUserInteractionEnabled = true
      webView.addSubview(view)
    }
    shade.frame = behind.bounds
    hold = nil
    drag = (front, behind, shade, index - 1)
  }

  private func move(to progress: CGFloat) {
    guard let drag else { return }
    let width = drag.front.bounds.width
    drag.front.transform = CGAffineTransform(translationX: width * progress, y: 0)
    drag.behind.transform = CGAffineTransform(translationX: -width * Self.parallax * (1 - progress), y: 0)
    drag.shade.alpha = Self.shade * (1 - progress)
  }

  private func finish(back: Bool, progress: CGFloat, speed: CGFloat) {
    guard let drag, let webView else { return }
    if back {
      index = drag.target
      awaited = drag.target
      // To the screen pictured rather than one step: a menu the touch closed has already stepped back over its own entry.
      // The page takes the step, as the web view's own `goBack` passes over entries the page added without a tap of their own.
      let steps = "const steps = history.state.__TSR_index - target; if (steps > 0) history.go(-steps); return steps > 0"
      webView.callAsyncJavaScript(steps, arguments: ["target": drag.target], in: nil, in: .page) { [weak self] stepped in
        if case .success(let value) = stepped, value as? Bool == true { return }
        self?.drawn(drag.target)
      }
    }
    let left = back ? 1 - progress : progress
    UIView.animate(
      withDuration: 0.35, delay: 0, usingSpringWithDamping: 1, initialSpringVelocity: left > 0 ? abs(speed) / left : 0,
      options: [.curveEaseOut]
    ) {
      self.move(to: back ? 1 : 0)
    } completion: { _ in
      self.drag = nil
      if back {
        drag.front.removeFromSuperview()
        self.hold = drag.behind
      } else {
        drag.behind.removeFromSuperview()
        self.hold = drag.front
      }
      if self.awaited == nil { self.liftHold() } else { self.limitHold() }
    }
  }

  private func limitHold() {
    holds += 1
    let limited = holds
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.longestHold) { [weak self] in
      guard let self, self.holds == limited, self.drag == nil else { return }
      self.awaited = nil
      self.liftHold()
    }
  }

  private func liftHold() {
    hold?.removeFromSuperview()
    hold = nil
  }
}

/// A swipe from the left edge. WebKit lets a page that refuses a touch's moves, as an open menu does to follow a drag of
/// its own, stop any pan recognizer on the web view, the system's edge one included. This isn't one, so only a page that
/// refuses the touch from its start, as a zoomed board does, stops it.
private final class EdgeSwipe: UIGestureRecognizer {
  private static let edgeWidth: CGFloat = 20
  private static let slop: CGFloat = 10

  private(set) var distance: CGFloat = 0
  /// Points a second, over the last few moves.
  private(set) var speed: CGFloat = 0
  private var start: CGPoint?
  private var last: (x: CGFloat, time: TimeInterval) = (0, 0)

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard start == nil, touches.count == 1, let touch = touches.first, let view else { return giveUp() }
    let point = touch.location(in: view.window)
    guard view.convert(point, from: view.window).x <= Self.edgeWidth else { return giveUp() }
    start = point
    last = (point.x, touch.timestamp)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let start, let touch = touches.first, let view else { return }
    let point = touch.location(in: view.window)
    distance = point.x - start.x
    let elapsed = touch.timestamp - last.time
    if elapsed > 0 { speed = speed * 0.4 + (point.x - last.x) / elapsed * 0.6 }
    last = (point.x, touch.timestamp)
    if state == .began || state == .changed {
      state = .changed
    } else if max(abs(distance), abs(point.y - start.y)) > Self.slop {
      state = distance > abs(point.y - start.y) ? .began : .failed
    }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    // A finger that stopped before lifting sends no moves to slow it down.
    if let touch = touches.first, touch.timestamp - last.time > 0.1 { speed = 0 }
    state = state == .began || state == .changed ? .ended : .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = state == .began || state == .changed ? .cancelled : .failed
  }

  override func reset() {
    start = nil
    distance = 0
    speed = 0
  }

  private func giveUp() {
    if state == .possible { state = .failed }
  }
}

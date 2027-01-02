import ExpoModulesCore
import WebKit

/// Opens the system's own menu over the web view for rows the page sends.
public class PraetoriumMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PraetoriumMenu")
    Constant("available") { () -> Bool in
      if #available(iOS 17.4, *) { return true }
      return false
    }
    // Resolves with the chosen row's id, -1 when the menu closed without a choice, or null when it could not open.
    AsyncFunction("open") { (menu: String, promise: Promise) in
      guard #available(iOS 17.4, *), let menu = try? JSONDecoder().decode(PageMenu.self, from: Data(menu.utf8)),
        let webView = visibleWebView()
      else { return promise.resolve(nil) }
      MenuAnchor.open(menu, over: webView) { promise.resolve($0) }
    }.runOnQueue(.main)
  }
}

private struct PageMenu: Decodable {
  struct Anchor: Decodable { let x, y, width, height: Double }
  struct Section: Decodable {
    let title: String?
    let rows: [Row]
  }
  struct Row: Decodable {
    let id: Int?
    let label: String
    let detail: String?
    let icon: String?
    let checked, disabled, destructive: Bool?
    let sections: [Section]?
  }
  let title: String?
  let anchor: Anchor
  let sections: [Section]
}

/// An unseen button over what was pressed on the page: a button is the only view UIKit opens a menu from on request.
@available(iOS 17.4, *)
private final class MenuAnchor: UIButton {
  private static weak var current: MenuAnchor?
  private var answer: ((Int?) -> Void)?
  private var shown = false

  static func open(_ menu: PageMenu, over webView: WKWebView, answer: @escaping (Int?) -> Void) {
    current?.close(-1)
    let inset = webView.scrollView.adjustedContentInset
    let anchor = MenuAnchor(
      frame: CGRect(
        x: menu.anchor.x + inset.left, y: menu.anchor.y + inset.top, width: max(menu.anchor.width, 1), height: max(menu.anchor.height, 1)))
    anchor.answer = answer
    anchor.isAccessibilityElement = false
    anchor.showsMenuAsPrimaryAction = true
    anchor.preferredMenuElementOrder = .fixed
    anchor.menu = UIMenu(title: menu.title ?? "", children: anchor.elements(menu.sections))
    webView.addSubview(anchor)
    current = anchor
    anchor.performPrimaryAction()
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak anchor] in
      if let anchor, !anchor.shown { anchor.close(nil) }
    }
  }

  private func elements(_ sections: [PageMenu.Section]) -> [UIMenuElement] {
    sections.map { UIMenu(title: $0.title ?? "", options: .displayInline, children: $0.rows.map(element)) }
  }

  private func element(_ row: PageMenu.Row) -> UIMenuElement {
    let image = row.icon.flatMap { Data(base64Encoded: $0) }.flatMap { UIImage(data: $0, scale: 3) }?.withRenderingMode(.alwaysTemplate)
    if let sections = row.sections {
      let menu = UIMenu(title: row.label, image: image, children: elements(sections))
      menu.subtitle = row.detail
      return menu
    }
    var attributes: UIMenuElement.Attributes = []
    if row.disabled == true { attributes.insert(.disabled) }
    if row.destructive == true { attributes.insert(.destructive) }
    return UIAction(
      title: row.label, subtitle: row.detail, image: image, attributes: attributes, state: row.checked == true ? .on : .off
    ) { [weak self] _ in self?.reply(row.id) }
  }

  private func reply(_ id: Int?) {
    answer?(id)
    answer = nil
  }

  private func close(_ id: Int?) {
    reply(id)
    removeFromSuperview()
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: UIContextMenuInteractionAnimating?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    shown = true
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration,
    animator: UIContextMenuInteractionAnimating?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    // A choice is reported on its own, and may come after this starts.
    guard let animator else { return close(-1) }
    animator.addCompletion { self.close(-1) }
  }
}

private func visibleWebView() -> WKWebView? {
  UIApplication.shared.connectedScenes
    .compactMap { ($0 as? UIWindowScene)?.keyWindow }
    .lazy.compactMap(webView).first
}

private func webView(in view: UIView) -> WKWebView? {
  if let webView = view as? WKWebView { return webView.isHidden ? nil : webView }
  return view.subviews.reversed().lazy.compactMap(webView).first
}

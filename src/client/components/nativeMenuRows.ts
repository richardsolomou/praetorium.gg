import type { NativeMenuItem, NativeMenuSection, NativeSubmenu } from '../../contracts/nativeMenu'

const ROW = '[role^="menuitem"]'
/** The phone's menu closes on every choice, so ticking several is left to the page's own menu. */
const TICKED = '[role="menuitemcheckbox"]'

/** What the phone's menu needs to know of the rows drawn in `root`, or null where it could not show all they say. */
export async function readNativeMenu(root: HTMLElement): Promise<{ sections: NativeMenuSection[]; elements: HTMLElement[] } | null> {
  if (root.querySelectorAll(TICKED).length > 1) return null
  const elements: HTMLElement[] = []
  const icons: Promise<void>[] = []

  const draw = (row: NativeMenuItem | NativeSubmenu, from: Element) => {
    const svg = from.querySelector('svg')
    if (!svg) return
    const drawn = iconPicture(svg).then((icon) => {
      if (icon) row.icon = icon
    })
    icons.push(drawn)
  }

  const describe = (element: HTMLElement) => {
    const [label = '', ...rest] = lines(element)
    // Its points lead, where rows are compared by them.
    const points = element.querySelector<HTMLElement>('[data-points]')
    const figure = points ? lines(points).join(' ') : ''
    if (rest.includes(figure)) rest.unshift(...rest.splice(rest.indexOf(figure), 1))
    return { label: label || (element.getAttribute('aria-label') ?? ''), ...(rest.length ? { detail: rest.join(' · ') } : {}) }
  }

  const item = (element: HTMLElement): NativeMenuItem => {
    const row: NativeMenuItem = { id: elements.push(element) - 1, ...describe(element) }
    if (element.getAttribute('aria-checked') === 'true') row.checked = true
    if (element.getAttribute('aria-disabled') === 'true') row.disabled = true
    if (element.dataset.variant === 'destructive') row.destructive = true
    draw(row, element)
    return row
  }

  /** False where there is something in it that is neither a row nor about one. */
  const read = (nodes: Iterable<Node>, sections: NativeMenuSection[]): boolean => {
    const last = () => sections.at(-1)!
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) {
        if (node.textContent?.trim()) return false
        continue
      }
      if (node.matches(ROW)) last().rows.push(item(node))
      else if (node.matches('hr')) sections.push({ rows: [] })
      else if (node.matches('[data-menu-label]')) sections.push({ title: lines(node).join(' '), rows: [] })
      else if (node.matches('[data-submenu]')) {
        const [label, ...rows] = node.children
        const inside: NativeMenuSection[] = [{ rows: [] }]
        if (!(label instanceof HTMLElement) || !read(rows, inside)) return false
        const submenu: NativeSubmenu = { ...describe(label), sections: filled(inside) }
        draw(submenu, label)
        last().rows.push(submenu)
      } else if (node.matches('p')) {
        const note = lines(node).join(' ')
        const above = last().rows.at(-1)
        // A note under a row is about it; one before any row is about them all.
        if (above) above.detail = [above.detail, note].filter(Boolean).join(' · ')
        else last().title = [last().title, note].filter(Boolean).join(': ')
      } else {
        const group = node.matches('fieldset')
        if (group) sections.push({ rows: [] })
        if (!read(node.childNodes, sections)) return false
        if (group) sections.push({ rows: [] })
      }
    }
    return true
  }

  const sections: NativeMenuSection[] = [{ rows: [] }]
  if (!read(root.childNodes, sections) || !elements.length) return null
  await Promise.all(icons)
  return { sections: filled(sections), elements }
}

const filled = (sections: NativeMenuSection[]) => sections.filter(({ rows }) => rows.length)

/** Each part of a row laid out as a box of its own, as the browser breaks them. */
const lines = (element: HTMLElement) =>
  element.innerText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

const ICON_POINTS = 20
const PIXELS_PER_POINT = 3
const pictures = new Map<string, Promise<string | null>>()

/** The icon's shape as a PNG, which the phone colours to match its row. */
function iconPicture(svg: SVGElement) {
  const drawn = svg.cloneNode(true) as SVGElement
  const size = String(ICON_POINTS * PIXELS_PER_POINT)
  drawn.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  drawn.setAttribute('width', size)
  drawn.setAttribute('height', size)
  drawn.removeAttribute('class')
  drawn.style.color = 'white'
  const markup = new XMLSerializer().serializeToString(drawn)
  const picture = pictures.get(markup) ?? drawPicture(markup, Number(size))
  pictures.set(markup, picture)
  return picture
}

async function drawPicture(markup: string, size: number) {
  const image = new Image(size, size)
  image.src = `data:image/svg+xml,${encodeURIComponent(markup)}`
  try {
    await image.decode()
  } catch {
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  canvas.getContext('2d')?.drawImage(image, 0, 0, size, size)
  return canvas.toDataURL('image/png').split(',')[1] ?? null
}

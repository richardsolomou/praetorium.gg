import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { ScreenNode } from './device'

const run = promisify(execFile)
const PORT = '9339'

/** Runs in the page, so it holds nothing from this module. */
function pageNodes(): ScreenNode[] {
  const scale = window.devicePixelRatio
  return [...document.querySelectorAll<HTMLElement>('a, button, input, h1, h2, h3, p, span, th, output, summary, [role]')].flatMap(
    (element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      if (!height || element.closest('[inert]')) return []
      const field = element instanceof HTMLInputElement ? element : null
      return [
        {
          label: element.getAttribute('aria-label') ?? (field?.labels?.[0] ?? element).innerText.trim(),
          placeholder: field?.placeholder,
          editable: field !== null,
          hittable: element.matches('a, button, input, summary, [role^="menuitem"], [role="option"], [role="tab"], [role="combobox"]'),
          rect: { x: x * scale, y: y * scale, width: width * scale, height: height * scale },
        },
      ]
    },
  )
}

/**
 * Android's accessibility tree leaves out what a page opens over itself, such as a menu, so on an emulator the page itself is asked
 * what it shows. `top` is where the page starts on the screen.
 */
export async function androidPageNodes(serial: string, top: number): Promise<ScreenNode[]> {
  const adb = (...args: string[]) => run('adb', ['-s', serial, ...args])
  const pid = (await adb('shell', 'pidof', 'gg.praetorium')).stdout.trim()
  await adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`)
  const pages = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]
  const page = pages.find(({ type }) => type === 'page')
  if (!page) throw new Error('The application has no page open')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  try {
    const nodes = await new Promise<ScreenNode[]>((resolve, reject) => {
      socket.onerror = () => reject(new Error('The application’s page could not be read'))
      socket.onmessage = ({ data }) => {
        const { result } = JSON.parse(String(data)) as { result?: { result?: { value?: ScreenNode[] } } }
        if (result?.result?.value) resolve(result.result.value)
        else reject(new Error(`The application’s page could not be read: ${String(data)}`))
      }
      socket.onopen = () =>
        socket.send(
          JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(${pageNodes.toString()})()`, returnByValue: true } }),
        )
    })
    return nodes.map((node) => ({ ...node, rect: { ...node.rect!, y: node.rect!.y + top } }))
  } finally {
    socket.close()
  }
}

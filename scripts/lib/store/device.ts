import { execFile } from 'node:child_process'
import { rename } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { androidPageNodes } from './androidPage'

export type ScreenNode = {
  label?: string
  value?: string
  placeholder?: string
  editable?: boolean
  hittable?: boolean
  type?: string
  rect?: { x: number; y: number; width: number; height: number }
}
const run = promisify(execFile)
const area = ({ rect }: ScreenNode) => (rect ? rect.width * rect.height : 0)

/** The application on one simulator or emulator, found and pressed by the names a screen reader hears. An emulator gives its `serial`. */
export function storeDevice(command: string, serial?: string) {
  const [program, ...bound] = command.split(' ')
  const agent = async (...args: string[]) => (await run(program!, [...bound, ...args], { maxBuffer: 32 * 1024 * 1024 })).stdout
  const accessible = async () => (JSON.parse(await agent('snapshot', '--raw', '--json')) as { data: { nodes: ScreenNode[] } }).data.nodes
  let page: ScreenNode['rect'] | undefined
  const nodes = async () => {
    if (!serial) {
      const screen = await accessible()
      page ??= screen.find(({ type }) => type?.endsWith('Application'))?.rect
      return screen
    }
    page ??= (await accessible()).find(({ type }) => type?.endsWith('WebView'))?.rect
    return androidPageNodes(serial, page?.y ?? 0)
  }
  const named = (name: string | RegExp) => (node: ScreenNode) =>
    typeof name === 'string' ? node.label === name : name.test(node.label?.replace(/\s+/g, ' ') ?? '')

  /** A control can sit in groups that repeat its name, so the smallest match on the screen is the control. */
  const pick = (screen: readonly ScreenNode[], wanted: (node: ScreenNode) => boolean) => {
    const matches = screen.filter((node) => node.rect && node.rect.height > 1 && node.rect.y >= 0 && wanted(node))
    const pressable = matches.filter(({ hittable }) => hittable)
    return (pressable.length ? pressable : matches).toSorted((left, right) => area(left) - area(right))[0]?.rect
  }
  async function find(wanted: (node: ScreenNode) => boolean, what: string, timeout = 20_000) {
    const deadline = Date.now() + timeout
    for (;;) {
      const rect = pick(await nodes(), wanted)
      if (rect) return rect
      if (Date.now() > deadline) throw new Error(`Nothing named ${what} on the screen`)
      await sleep(400)
    }
  }
  /** iOS stretches an option in a list to several rows' height, so a press lands near its top unless asked for the middle. */
  const pressY = ({ y, height }: NonNullable<ScreenNode['rect']>, middle = Boolean(serial)) =>
    y + (middle ? height / 2 : Math.min(height / 2, 18))
  async function pressAt(rect: NonNullable<ScreenNode['rect']>, settle: number, middle?: boolean) {
    await agent('press', String(Math.round(rect.x + rect.width / 2)), String(Math.round(pressY(rect, middle))))
    await sleep(settle)
  }

  /** Presses a control and says what share of the screen the page had to scroll to reach it. */
  async function tap(name: string | RegExp, settle = 1_200) {
    for (let pass = 0; ; pass += 1) {
      const rect = await find(named(name), String(name))
      // A page also names what is below the screen.
      if (!page || pressY(rect) < page.y + page.height - 40 || pass === 8) {
        await pressAt(rect, settle)
        return pass * 0.25
      }
      await agent('scroll', 'down', '0.25')
      await sleep(1_000)
    }
  }

  /** Records what happens on the screen to an absolute path. The recorder saves beside where it is stopped, under a name of its own. */
  async function record(file: string, play: () => Promise<void>) {
    await agent('record', 'start', file, '--hide-touches')
    try {
      await play()
      await sleep(1_500)
    } finally {
      const { stdout } = await run(program!, [...bound, 'record', 'stop'], { cwd: path.dirname(file) })
      const saved = stdout.split('\n').find((line) => line.endsWith('.mp4'))
      if (saved && saved !== file) await rename(saved, file)
    }
  }

  return {
    agent,
    record,
    open: async () => {
      await agent('open', 'gg.praetorium', '--relaunch', '--no-snapshot')
      await sleep(5_000)
    },
    /** A tablet's tabs start at the top of its side. */
    isTablet: async () => (await find(named('Home'), 'Home')).y < 500,
    shows: async (name: string | RegExp) => (await nodes()).some(named(name)),
    waitFor: (name: string | RegExp, timeout?: number) => find(named(name), String(name), timeout),
    tap,
    tapMiddle: async (name: RegExp, settle: number) => pressAt(await find(named(name), String(name)), settle, true),
    /** Presses the first row of that name, scrolled clear of the tab bar. */
    tapRow: async (name: RegExp, settle: number) => {
      for (let pass = 0; ; pass += 1) {
        const screen = await nodes()
        const [row] = screen
          .flatMap((node) => (node.rect && node.rect.y >= 0 && named(name)(node) ? [node.rect] : []))
          .toSorted((a, b) => a.y - b.y)
        const tabs = pick(screen, named('Home'))
        // A tablet's tabs start at the top of its side, where they cover no row.
        const end = tabs && tabs.y > 500 ? tabs.y : Infinity
        if (row && row.y + row.height < end) return pressAt(row, settle)
        if (pass === 8) throw new Error(`No row named ${String(name)}`)
        await agent('scroll', 'down', '0.25')
        await sleep(1_000)
      }
    },
    fill: async (placeholder: string, text: string) => {
      const { x, y, width, height } = await find(
        (node) => Boolean(node.editable) && [node.placeholder, node.label, node.value].includes(placeholder),
        placeholder,
      )
      await agent('fill', String(Math.round(x + width / 2)), String(Math.round(y + height / 2)), text)
    },
    /** Drags the page up by a share of the screen's height, or down by a negative one. */
    scroll: async (share: number) => {
      await agent('scroll', share < 0 ? 'up' : 'down', String(Math.abs(share)))
      await sleep(1_000)
    },
    /** Drags a table sideways until one of its headings sits beside the heading that stays in place. */
    dragBeside: async (fixed: string, heading: RegExp) => {
      let start = await find(named(fixed), fixed)
      const end = page ? page.y + page.height - 40 : Infinity
      for (let pass = 0; start.y + start.height * 1.5 > end && pass < 4; pass += 1) {
        await agent('scroll', 'down', '0.25')
        await sleep(1_000)
        start = await find(named(fixed), fixed)
      }
      const { x, y, width, height } = start
      for (let pass = 0; pass < 6; pass += 1) {
        const gap = (await find(named(heading), String(heading))).x - x - width * 1.2
        if (gap < width * 0.1) return
        const from = Math.round(x + width * 2)
        // A drag has to end on the screen, so a long one takes several.
        const by = Math.round(Math.min(gap, from - 20))
        await agent('gesture', 'pan', String(from), String(Math.round(y + height * 1.5)), String(-by), '0', '900')
        await sleep(1_200)
      }
    },
  }
}

export type StoreDevice = ReturnType<typeof storeDevice>

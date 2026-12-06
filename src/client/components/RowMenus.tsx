import { Menu } from '@base-ui/react/menu'
import {
  cloneElement,
  createContext,
  use,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type RefCallback,
} from 'react'
import { flushSync } from 'react-dom'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ContextMenuItem, ContextMenuSubTrigger, DropdownMenuItem, DropdownMenuSubTrigger } from './Menu'

/** What a row's actions are drawn with, and which of its menus asked for them. */
export type RowMenuParts = {
  menu: 'context' | 'overflow'
  Item: typeof DropdownMenuItem | typeof ContextMenuItem
  Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator
  Sub: typeof DropdownMenuSub | typeof ContextMenuSub
  SubTrigger: typeof DropdownMenuSubTrigger | typeof ContextMenuSubTrigger
  SubContent: typeof DropdownMenuSubContent | typeof ContextMenuSubContent
}

const CONTEXT_PARTS = {
  menu: 'context',
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
} satisfies RowMenuParts

const OVERFLOW_PARTS = {
  menu: 'overflow',
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
} satisfies RowMenuParts

// The handle carries a row's payload untyped, as the menu parts it is passed to expect; `Trigger` only hands it a `Payload`.
type Rows<Payload> = { handle: Menu.Handle<unknown>; rows: WeakMap<Element, Payload> }

/**
 * A list's right-click menu and overflow menu, each mounted once for the whole list and showing the actions of the row
 * it opened on. A menu per row costs every visit to the page a pair of menu roots per row, though at most one menu is
 * ever open, and a phone feels that on each tab switch.
 *
 * `List` is the element the right-click menu listens on, `Row` registers what a row's menus show, and `Trigger` is a
 * row's overflow button.
 */
export function createRowMenus<Payload>(Actions: ComponentType<{ row: Payload } & RowMenuParts>, contentClassName?: string) {
  const RowsContext = createContext<Rows<Payload> | null>(null)
  const useRows = () => {
    const rows = use(RowsContext)
    if (!rows) throw new Error('A row menu is outside its list')
    return rows
  }

  function List({ render, children }: { render: ReactElement; children: ReactNode }) {
    const [list] = useState<Rows<Payload>>(() => ({ handle: Menu.createHandle(), rows: new WeakMap() }))
    const [row, setRow] = useState<Payload | null>(null)
    // Picked on the press, before the trigger opens on it: a long press opens from its own timer, with no event to read.
    // A press outside every row disables the menu, so the browser's own menu shows there as it did before.
    const pick = (target: EventTarget) => {
      let element = target instanceof Element ? target : null
      while (element && !list.rows.has(element)) element = element.parentElement
      const picked = element ? (list.rows.get(element) ?? null) : null
      if (picked !== row) flushSync(() => setRow(picked))
    }
    return (
      <RowsContext value={list}>
        <ContextMenu disabled={row === null}>
          <ContextMenuTrigger
            render={render}
            onPointerDownCapture={(event) => pick(event.target)}
            onContextMenuCapture={(event) => pick(event.target)}
          >
            {children}
          </ContextMenuTrigger>
          {row === null ? null : (
            <ContextMenuContent className={contentClassName}>
              <Actions row={row} {...CONTEXT_PARTS} />
            </ContextMenuContent>
          )}
        </ContextMenu>
        <DropdownMenu handle={list.handle}>
          {({ payload }) =>
            payload === undefined ? null : (
              <DropdownMenuContent align="end" className={contentClassName}>
                <Actions row={payload as Payload} {...OVERFLOW_PARTS} />
              </DropdownMenuContent>
            )
          }
        </DropdownMenu>
      </RowsContext>
    )
  }

  /** The row's element, `render`, carrying what its menus show. */
  function Row({ row, render, children }: { row: Payload; render: ReactElement<{ ref?: RefCallback<Element> }>; children: ReactNode }) {
    const { rows } = useRows()
    const ref: RefCallback<Element> = (element) => {
      if (!element) return
      rows.set(element, row)
      return () => void rows.delete(element)
    }
    return cloneElement(render, { ref }, children)
  }

  /** A row's overflow button, opening the list's dropdown on this row's actions. */
  function Trigger({ row, ...props }: { row: Payload } & Omit<ComponentProps<typeof DropdownMenuTrigger>, 'handle' | 'payload'>) {
    const { handle } = useRows()
    return <DropdownMenuTrigger handle={handle} payload={row} {...props} />
  }

  return { List, Row, Trigger }
}

import { requireOptionalNativeModule } from 'expo'
import type { HomeWidget } from '../../src/contracts/homeWidget'
import { APP_URL } from './navigation'

const store = requireOptionalNativeModule<{ set(widget: string | null): void }>('PraetoriumHomeWidget')

export const homeWidgetAvailable = store !== null

/** Null empties the widget; its links must be full addresses. */
export function saveHomeWidget(widget: HomeWidget | null) {
  store?.set(
    widget
      ? JSON.stringify({
          updatedAt: widget.updatedAt,
          items: widget.items.map(({ path, ...item }) => ({ ...item, url: new URL(path, APP_URL).href })),
        })
      : null,
  )
}

let active = false

/** Whether realtime signals, or their fallback refresh, are keeping product queries current on this page. */
export const liveProductRefresh = () => active

let connected = false

/** Whether the realtime connection itself is up, so a write's own signal reaches this page. */
export const liveProductConnected = () => connected

export function setLiveProductConnected(next: boolean) {
  connected = next
}

export function setLiveProductRefresh(next: boolean) {
  active = next
}

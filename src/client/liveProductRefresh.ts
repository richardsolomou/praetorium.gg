let active = false

export const liveProductRefresh = () => active

export function setLiveProductRefresh(next: boolean) {
  active = next
}

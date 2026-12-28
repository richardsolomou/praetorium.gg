export const battlePath = (token: string) => `/battles/${encodeURIComponent(token)}`
export const groupPath = (token: string) => `/groups/${encodeURIComponent(token)}`
export const hiddenListGamePath = (groupToken: string, token: string) => `${groupPath(groupToken)}/games/${encodeURIComponent(token)}`

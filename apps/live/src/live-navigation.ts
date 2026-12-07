const depthKey = 'oculyrLiveDepth'
const scopeKey = 'oculyrLiveHistoryScope'
const scope = crypto.randomUUID()
let currentDepth = 0

/** Tag only app-owned metadata; preserve all router/browser history state. */
export function recordNavigation(type: 'POP' | 'PUSH' | 'REPLACE') {
  const state: Record<string, unknown> = window.history.state && typeof window.history.state === 'object'
    ? window.history.state as Record<string, unknown> : {}
  const retained = state[depthKey]
  if (type === 'POP' && state[scopeKey] === scope && Number.isSafeInteger(retained) && Number(retained) >= 0 && Number(retained) < 5) {
    currentDepth = Number(retained)
  } else if (type === 'PUSH') currentDepth = Math.min(4, currentDepth + 1)
  else if (type === 'POP') currentDepth = 0
  window.history.replaceState({ ...state, [depthKey]: currentDepth, [scopeKey]: scope }, '')
  return currentDepth
}

export function navigationDepth() { return currentDepth }

/** Count the current app position, not forward entries or earlier documents. */
export function boundedNavigation(replace = false) {
  return { replace: replace || currentDepth >= 4 }
}

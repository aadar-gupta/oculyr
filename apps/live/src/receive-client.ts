import { HandoffClient } from '@oculyr/api-client'
import type { ConnectOptions } from '@oculyr/api-client'

/** Loaded by explicit Start only. HandoffClient rechecks abort before creating proof. */
export function startHandoff(options: ConnectOptions, signal?: AbortSignal) {
  return new HandoffClient(options).start(signal)
}

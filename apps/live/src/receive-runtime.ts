import { ConnectError } from '@oculyr/api-client'
import { receiveConfig } from './receive-config'
import { ReceiverStore } from './receiver-store'

export function createReceiveRuntime(prepareSessionScreens: () => Promise<void>) {
  const config = receiveConfig({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  })
  const receiver = new ReceiverStore(() => config.kind === 'configured'
    ? { start: async signal => {
      const { startHandoff } = await import('./receive-client')
      return startHandoff(config.options, signal)
    } }
    : { start: async () => { throw new ConnectError('invalid') } }, undefined, prepareSessionScreens)
  return { config, receiver }
}

export type ReceiveRuntime = ReturnType<typeof createReceiveRuntime>

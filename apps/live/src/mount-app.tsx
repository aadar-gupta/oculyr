import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import type { ReceiveRuntime } from './receive-runtime'

export { prepareSessionScreens } from './screen-loaders'

export function mountApp(root: HTMLElement, runtime: ReceiveRuntime, onMounted: () => void) {
  createRoot(root).render(<StrictMode><App runtime={runtime} onMounted={onMounted} /></StrictMode>)
}

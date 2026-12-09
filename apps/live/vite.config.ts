import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { offlineShellPlugin } from './offline-build.js'
import { startupShellPlugin } from './startup-build.js'

// https://vite.dev/config/
export default defineConfig({
  build: {
    manifest: true,
    minify: 'terser',
    terserOptions: {
      compress: { passes: 3, unsafe: false },
      mangle: { properties: false },
      maxWorkers: 2,
    },
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), startupShellPlugin(), offlineShellPlugin()],
})

import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  site: 'https://oculyr.app',
  redirects: { '/guides': '/support' },
  output: 'static',
  trailingSlash: 'never',
  integrations: [sitemap({ filter: (url) => !/\/(guides|privacy|terms|data-deletion)\/?$/.test(new URL(url).pathname) })],
  vite: { plugins: [tailwind()] },
})

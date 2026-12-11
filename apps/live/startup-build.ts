import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HtmlTagDescriptor, Plugin } from 'vite'

/** Only the owned entry stylesheet is inlined; Toolkit App still owns its CSS. */
export function startupShellPlugin(): Plugin {
  let root = ''
  let base = '/'
  return {
    name: 'oculyr-startup-shell',
    configResolved(config) { root = config.root; base = config.base },
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const tags: HtmlTagDescriptor[] = [{
          tag: 'style', attrs: { 'data-oculyr-startup': '' },
          children: readFileSync(resolve(root, 'src/index.css'), 'utf8'), injectTo: 'head',
        }]
        // The mount graph is mandatory for the real receive controls. Start its
        // download from HTML, not one RTT later after the tiny entry executes.
        const mount = Object.values(context.bundle ?? {}).find(item => item.type === 'chunk'
          && item.facadeModuleId?.replaceAll('\\', '/').endsWith('/src/mount-app.tsx'))
        if (mount?.type === 'chunk') {
          tags.push({
            tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: base + mount.fileName }, injectTo: 'head',
          })
          for (const css of mount.viteMetadata?.importedCss ?? []) {
            tags.push({
              tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: '', href: base + css }, injectTo: 'head',
            })
          }
        }
        return tags
      },
    },
  }
}

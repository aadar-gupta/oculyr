import { type Page, home, pages } from './content.ts'
import { legalPages } from './legal.ts'
import { footer, header, metadata, link } from './components/fragments.ts'

export const routes: Record<string, Page> = { '': home, ...pages, ...legalPages }
export const notFound: Page = { title: 'Page not found', description: 'Find your way back to Oculyr.', body: link('/', 'Back to Oculyr') }

export function renderPage(key: string) {
  const page = routes[key] ?? notFound
  const path = key ? '/' + key : '/'
  const headings: Array<[string, string]> = []
  const body = page.body.replace(/<h2>([^<]+)<\/h2>/g, (match, label: string) => {
    if (!page.toc) return match
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    headings.push([id, label])
    return `<h2 id="${id}">${label}</h2>`
  })
  const html = key ? `<div class="wrap subpage">
    <header class="page-heading"><p class="eyebrow">${page.category ?? 'Oculyr'}</p><h1>${page.title}</h1><p class="lead">${page.description}</p></header>
    <div class="${page.toc ? 'with-toc' : 'without-toc'}">
      ${headings.length ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2>${headings.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('')}</nav>` : ''}
      <article class="prose">${body}</article>
    </div></div>` : body
  return {
    ...metadata(path, page.title, page.description, page.draft ?? !routes[key]),
    html: `${header()}<main id="main">${html}</main>${footer()}`,
  }
}
